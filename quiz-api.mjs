import { timingSafeEqual } from 'node:crypto'
import { createExamData, InputError, profileOf, validId } from './exam-data.mjs'

const schema = [
  `CREATE TABLE IF NOT EXISTS quiz_attempts (
    id TEXT PRIMARY KEY, full_name TEXT NOT NULL, student_id TEXT NOT NULL, class_level TEXT NOT NULL,
    student_group TEXT NOT NULL, roll_number TEXT NOT NULL, total_score INTEGER NOT NULL,
    submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS quiz_unit_scores (
    attempt_id TEXT NOT NULL REFERENCES quiz_attempts(id), unit_number INTEGER NOT NULL,
    score INTEGER NOT NULL, max_score INTEGER NOT NULL, PRIMARY KEY (attempt_id, unit_number)
  )`,
  `CREATE TABLE IF NOT EXISTS quiz_answers (
    attempt_id TEXT NOT NULL REFERENCES quiz_attempts(id), unit_number INTEGER NOT NULL,
    question_number INTEGER NOT NULL, choice TEXT NOT NULL, answer_text TEXT NOT NULL,
    is_correct INTEGER NOT NULL, PRIMARY KEY (attempt_id, unit_number, question_number)
  )`,
  'CREATE INDEX IF NOT EXISTS quiz_attempts_student ON quiz_attempts(student_id)',
]

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const statement = (sql, ...args) => ({ sql, args })

async function readBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'JSON required')
  req.setEncoding('utf8')
  let body = ''
  for await (const part of req) {
    body += part
    if (body.length > 16384) throw new HttpError(413, 'Request too large')
  }
  return JSON.parse(body)
}

export function createQuizHandlers(db, databaseConfigured, teacherPin) {
  const examData = createExamData(db)
  const failures = new Map()
  let initialized
  function initialize() {
    if (!databaseConfigured) throw new HttpError(503, 'Database token missing')
    initialized ??= db.batch(schema, 'write').then(examData.initialize).catch((error) => {
      initialized = undefined
      throw error
    })
    return initialized
  }

  function protect(req) {
    const forwarded = process.env.VERCEL ? req.headers['x-vercel-forwarded-for'] : undefined
    const ip = forwarded ?? req.socket.remoteAddress ?? 'unknown'
    const now = Date.now()
    for (const [address, item] of failures) if (item.expires <= now) failures.delete(address)
    const failed = failures.get(ip)
    if (failed?.count >= 5) throw new HttpError(429, 'Too many attempts')
    const provided = Buffer.from(req.headers.authorization ?? '')
    const expected = Buffer.from(`PIN ${teacherPin}`)
    if (!teacherPin || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      failures.set(ip, { count: (failed?.count ?? 0) + 1, expires: failed?.expires ?? now + 60000 })
      throw new HttpError(401, 'Invalid PIN')
    }
    failures.delete(ip)
  }

  function handle(action) {
    return async (req, res) => {
      function send(status, body) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(body))
      }
      try {
        const params = new URL(req.url ?? '/', 'http://localhost').searchParams
        const [status, body] = await action(req, params, res)
        send(status, body)
      } catch (error) {
        if (error instanceof HttpError) return send(error.status, { error: error.message })
        if (error instanceof InputError || error instanceof SyntaxError) return send(400, { error: 'Invalid input' })
        console.error('Quiz database operation failed:', error?.code ?? error?.name)
        send(503, { error: 'Database unavailable' })
      }
    }
  }

  const submit = handle(async (req, _params, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      throw new HttpError(405, 'Method not allowed')
    }
    const payload = await readBody(req)
    if (!validId(payload?.id) || typeof payload.version !== 'string') throw new InputError()
    const { id, version, answers } = payload
    const student = profileOf(payload.student)
    await initialize()
    const exam = await examData.resolveExam(version)
    examData.validateAnswers(exam, answers, true)
    const entries = []
    const scores = exam.units.map((unit, u) => {
      let score = 0
      let maximum = 0
      unit.questions.forEach((question, q) => {
        const choice = answers[`${u}-${q}`]
        const correct = Number(choice === question.correct)
        score += correct * question.points
        maximum += question.points
        entries.push(statement(`INSERT INTO quiz_answers (attempt_id, unit_number, question_number, choice, answer_text, is_correct)
          SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM quiz_attempt_versions WHERE attempt_id=? AND version=?) ON CONFLICT DO NOTHING`,
        id, u + 1, q + 1, 'กขคง'[choice], question.options[choice], correct, id, version))
      })
      entries.push(statement(`INSERT INTO quiz_unit_scores (attempt_id, unit_number, score, max_score)
        SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM quiz_attempt_versions WHERE attempt_id=? AND version=?) ON CONFLICT DO NOTHING`,
      id, u + 1, score, maximum, id, version))
      return score
    })
    const score = scores.reduce((sum, value) => sum + value, 0)
    const saved = await db.batch([
      statement(`INSERT INTO quiz_attempts (id, full_name, student_id, class_level, student_group, roll_number, total_score)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`, id, ...Object.values(student), score),
      statement('INSERT INTO quiz_attempt_versions (attempt_id, version) SELECT ?, ? WHERE changes()=1 ON CONFLICT DO NOTHING', id, version),
      ...entries,
      statement('DELETE FROM quiz_drafts WHERE id=? AND student_id=? AND version=?', id, student.studentId, version),
      statement('SELECT a.total_score,a.student_id,v.version FROM quiz_attempts a LEFT JOIN quiz_attempt_versions v ON v.attempt_id=a.id WHERE a.id=?', id),
      statement('SELECT score FROM quiz_unit_scores WHERE attempt_id=? ORDER BY unit_number', id),
    ], 'write')
    const attempt = saved.at(-2).rows[0]
    if (attempt.student_id !== student.studentId || attempt.version !== version) throw new HttpError(409, 'Attempt does not match this draft')
    return [201, { score: Number(attempt.total_score), scores: saved.at(-1).rows.map((row) => Number(row.score)) }]
  })

  const teacher = handle(async (req, params) => {
    protect(req)
    if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed')
    await initialize()
    const id = params.get('id')
    if (id) {
      const [attempt, scores, answers] = await db.batch([
        statement('SELECT a.*, v.version FROM quiz_attempts a LEFT JOIN quiz_attempt_versions v ON v.attempt_id=a.id WHERE a.id=?', id),
        statement('SELECT * FROM quiz_unit_scores WHERE attempt_id=? ORDER BY unit_number', id),
        statement('SELECT * FROM quiz_answers WHERE attempt_id=? ORDER BY unit_number, question_number', id),
      ], 'read')
      if (!attempt.rows.length) throw new HttpError(404, 'Attempt not found')
      return [200, { attempt: attempt.rows[0], scores: scores.rows,
        answers: await examData.questionDetail(attempt.rows[0].version, answers.rows) }]
    }
    return [200, await examData.dashboard()]
  })

  const features = handle(async (req, params) => {
    const action = params.get('action')
    if (action === 'exam' && req.method === 'GET') {
      await initialize()
      return [200, await examData.published()]
    }
    if (action === 'draft' && req.method === 'PUT') {
      const data = await readBody(req)
      await initialize()
      return [200, await examData.storeDraft(data)]
    }
    if (action === 'bank' || action === 'settings' || action === 'analysis') {
      protect(req)
      await initialize()
      if (action === 'bank' && ['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
        const data = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : null
        return [req.method === 'POST' ? 201 : 200, await examData.bank(req.method, params, data)]
      }
      if (action === 'settings' && req.method === 'PUT') return [200, await examData.setPass((await readBody(req))?.passPercent)]
      if (action === 'analysis' && req.method === 'POST') return [200, await examData.analyzeAttempts((await readBody(req))?.ids)]
    }
    throw new HttpError(404, 'Endpoint not found')
  })

  return { teacher, submit, features }
}
