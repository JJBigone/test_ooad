import { createClient } from '@libsql/client'
import type { InStatement } from '@libsql/client'
import { timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, ViteDevServer } from 'vite'
import { units } from './src/questions.ts'

const schema = [
  `CREATE TABLE IF NOT EXISTS quiz_attempts (
    id TEXT PRIMARY KEY, full_name TEXT NOT NULL, student_id TEXT NOT NULL,
    class_level TEXT NOT NULL, student_group TEXT NOT NULL, roll_number TEXT NOT NULL,
    total_score INTEGER NOT NULL, submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
]

class InvalidSubmission extends Error {}

export function createQuizHandlers(url: string, authToken: string | undefined, teacherPin: string) {
  const db = createClient({ url, authToken })
  let initialized: Promise<unknown> | undefined
  const failures = new Map<string, { count: number; expires: number }>()

  function initialize() {
    initialized ??= db.batch(schema, 'write').catch((error: unknown) => {
      initialized = undefined
      throw error
    })
    return initialized
  }

  async function save(payload: unknown) {
    if (!payload || typeof payload !== 'object') throw new InvalidSubmission()
    const { id, student, answers } = payload as Record<string, unknown>
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id) ||
        !student || typeof student !== 'object' || !answers || typeof answers !== 'object') {
      throw new InvalidSubmission()
    }
    const profile = ['fullName', 'studentId', 'level', 'group', 'rollNumber'].map((key) => {
      const value = (student as Record<string, unknown>)[key]
      if (typeof value !== 'string' || !value.trim() || value.length > 120) throw new InvalidSubmission()
      return value.trim()
    })
    if (!/^[0-9๐-๙]+$/.test(profile[4])) throw new InvalidSubmission()

    const entries: InStatement[] = []
    const scores = units.map((unit, u) => {
      let score = 0
      unit.questions.forEach((question, q) => {
        const choice = (answers as Record<string, unknown>)[`${u}-${q}`]
        if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice >= question.options.length) {
          throw new InvalidSubmission()
        }
        const correct = Number(choice === question.correct)
        score += correct
        entries.push({
          sql: 'INSERT INTO quiz_answers (attempt_id, unit_number, question_number, choice, answer_text, is_correct) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
          args: [id, u + 1, q + 1, 'กขคง'[choice], question.options[choice], correct],
        })
      })
      entries.push({
        sql: 'INSERT INTO quiz_unit_scores (attempt_id, unit_number, score, max_score) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
        args: [id, u + 1, score, unit.questions.length],
      })
      return score
    })
    const score = scores.reduce((sum, value) => sum + value, 0)

    await initialize()
    await db.batch([{
      sql: 'INSERT INTO quiz_attempts (id, full_name, student_id, class_level, student_group, roll_number, total_score) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
      args: [id, ...profile, score],
    }, ...entries], 'write')
    return { score, scores }
  }

  async function teacher(req: IncomingMessage, res: ServerResponse) {
    function send(status: number, body: object) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'GET') return send(405, { error: 'Method not allowed' })
    const ip = req.socket.remoteAddress ?? 'unknown'
    const now = Date.now()
    for (const [address, entry] of failures) if (entry.expires <= now) failures.delete(address)
    const failed = failures.get(ip)
    if (failed && failed.count >= 5) return send(429, { error: 'Too many attempts' })
    const provided = Buffer.from(req.headers.authorization ?? '')
    const expected = Buffer.from(`PIN ${teacherPin}`)
    if (!teacherPin || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      failures.set(ip, { count: (failed?.count ?? 0) + 1, expires: failed?.expires ?? now + 60_000 })
      return send(401, { error: 'Invalid PIN' })
    }
    failures.delete(ip)
    if (url.startsWith('libsql:') && !authToken) return send(503, { error: 'Database token missing' })
    try {
      const params = new URL(req.url ?? '/', 'http://localhost').searchParams
      const id = params.get('id')
      const page = Number(params.get('page') ?? '0')
      if (!Number.isSafeInteger(page) || page < 0 || page > 1000000) return send(400, { error: 'Invalid page' })
      await initialize()
      if (id) {
        const [attempt, scores, answers] = await db.batch([
          { sql: 'SELECT * FROM quiz_attempts WHERE id = ?', args: [id] },
          { sql: 'SELECT * FROM quiz_unit_scores WHERE attempt_id = ? ORDER BY unit_number', args: [id] },
          { sql: 'SELECT * FROM quiz_answers WHERE attempt_id = ? ORDER BY unit_number, question_number', args: [id] },
        ], 'read')
        if (!attempt.rows.length) return send(404, { error: 'Attempt not found' })
        return send(200, { attempt: attempt.rows[0], scores: scores.rows, answers: answers.rows })
      }
      const { rows } = await db.execute({
        sql: 'SELECT * FROM quiz_attempts ORDER BY submitted_at DESC, id DESC LIMIT 26 OFFSET ?',
        args: [page * 25],
      })
      send(200, { attempts: rows.slice(0, 25), hasMore: rows.length > 25 })
    } catch {
      console.error('Teacher results could not be loaded. Check the database connection.')
      send(503, { error: 'Database unavailable' })
    }
  }

  async function submit(req: IncomingMessage, res: ServerResponse) {
    function send(status: number, body: object) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return send(405, { error: 'Method not allowed' })
    }
    if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'JSON required' })
    if (url.startsWith('libsql:') && !authToken) return send(503, { error: 'Database token missing' })
    try {
      req.setEncoding('utf8')
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 16384) {
          send(413, { error: 'Request too large' })
          return
        }
      }
      send(201, await save(JSON.parse(body)))
    } catch (error) {
      if (error instanceof InvalidSubmission || error instanceof SyntaxError) return send(400, { error: 'Invalid submission' })
      console.error('Quiz submission could not be saved. Check database connectivity and write permissions.')
      send(503, { error: 'Database unavailable' })
    }
  }

  return { teacher, submit }
}

export function quizApi(url: string, authToken: string | undefined, teacherPin: string): Plugin {
  const handlers = createQuizHandlers(url, authToken, teacherPin)

  function install(server: Pick<ViteDevServer, 'middlewares'>) {
    server.middlewares.use('/api/teacher/results', handlers.teacher)
    server.middlewares.use('/api/quiz-attempts', handlers.submit)
  }

  return { name: 'quiz-api', configureServer: install, configurePreviewServer: install }
}

