import { createHash, randomUUID } from 'node:crypto'
import { units } from './question-seed.mjs'

export const migration = [
  `CREATE TABLE IF NOT EXISTS question_bank (
    id TEXT PRIMARY KEY, unit INTEGER NOT NULL, position INTEGER NOT NULL,
    prompt TEXT NOT NULL, options TEXT NOT NULL, correct INTEGER NOT NULL,
    explanation TEXT NOT NULL, points INTEGER NOT NULL, difficulty TEXT NOT NULL,
    published INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS question_bank_order ON question_bank(unit, position)',
  'CREATE TABLE IF NOT EXISTS quiz_versions (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  `CREATE TABLE IF NOT EXISTS quiz_drafts (
    id TEXT PRIMARY KEY, version TEXT NOT NULL, student_id TEXT NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS quiz_drafts_student ON quiz_drafts(student_id)',
  'CREATE TABLE IF NOT EXISTS quiz_attempt_versions (attempt_id TEXT PRIMARY KEY REFERENCES quiz_attempts(id), version TEXT NOT NULL REFERENCES quiz_versions(id))',
  "CREATE TABLE IF NOT EXISTS quiz_settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL)",
]

const seeds = units.flatMap((unit, u) => unit.questions.map((q, i) => ({
  sql: 'INSERT INTO question_bank (id, unit, position, prompt, options, correct, explanation, points, difficulty, published) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 1) ON CONFLICT DO NOTHING',
  args: [`legacy-${u + 1}-${i + 1}`, u + 1, i + 1, q.prompt, JSON.stringify(q.options), q.correct, '', 'Medium'],
})))

const letters = 'กขคง'
const digits = /^[0-9๐-๙]+$/
export const validId = (id) => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)

export class InputError extends Error {}
export class ConflictError extends Error {}

export function profileOf(value) {
  const result = Object.fromEntries(['fullName', 'studentId', 'level', 'group', 'rollNumber'].map((key) => {
    const field = value?.[key]
    if (typeof field !== 'string' || !field.trim() || field.length > 120) throw new InputError()
    return [key, field.trim()]
  }))
  if (!digits.test(result.rollNumber)) throw new InputError()
  return result
}

function readQuestion(row) {
  return { ...row, options: JSON.parse(row.options) }
}

function legacyUnits() {
  return units.map((unit, u) => ({
    title: unit.title,
    questions: unit.questions.map((q, i) => ({
      ...q, id: `legacy-${u + 1}-${i + 1}`, points: 1, explanation: '',
      symbols: u === 2 && (i === 3 || i === 4),
    })),
  }))
}

function publicExam(exam) {
  return {
    version: exam.version,
    units: exam.units.map((unit) => ({
      title: unit.title,
      questions: unit.questions.map(({ id, prompt, options, points, symbols }) => ({ id, prompt, options, points, symbols })),
    })),
  }
}

export function createExamData(db) {
  let ready
  const run = (sql, args = []) => db.execute({ sql, args })
  function initialize() {
    ready ??= db.batch([...migration, ...seeds], 'write').catch((error) => { ready = undefined; throw error })
    return ready
  }

  async function resolveExam(version) {
    await initialize()
    if (version === undefined) return { version: null, units: legacyUnits() }
    if (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version)) throw new InputError()
    const { rows } = await run('SELECT snapshot FROM quiz_versions WHERE id = ?', [version])
    if (!rows.length) throw new InputError()
    return { version, units: JSON.parse(rows[0].snapshot) }
  }

  async function published() {
    await initialize()
    const { rows } = await run('SELECT * FROM question_bank WHERE published = 1 AND archived = 0 ORDER BY unit, position, id')
    const active = rows.map(readQuestion)
    const snapshot = units.map((unit, u) => ({
      title: unit.title,
      questions: active.filter((q) => q.unit === u + 1).map(({ id, prompt, options, correct, explanation, points }) => ({
        id, prompt, options, correct, explanation, points, symbols: id === 'legacy-3-4' || id === 'legacy-3-5',
      })),
    }))
    if (!active.length) return { version: '', units: [] }
    const json = JSON.stringify(snapshot)
    const version = createHash('sha256').update(json).digest('hex')
    await run('INSERT INTO quiz_versions (id, snapshot) VALUES (?, ?) ON CONFLICT DO NOTHING', [version, json])
    return publicExam({ version, units: snapshot })
  }

  function validateAnswers(exam, answers, required) {
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new InputError()
    const valid = new Map(exam.units.flatMap((unit, u) => unit.questions.map((q, i) => [`${u}-${i}`, q.options.length])))
    const entries = Object.entries(answers)
    if (required && entries.length !== valid.size) throw new InputError()
    for (const [key, choice] of entries) {
      if (!valid.has(key) || !Number.isInteger(choice) || choice < 0 || choice >= valid.get(key)) throw new InputError()
    }
  }

  async function storeDraft(data) {
    if (!validId(data?.id) || !Number.isSafeInteger(data?.revision) || data.revision < 1 || typeof data.version !== 'string') throw new InputError()
    const student = profileOf(data.student)
    const exam = await resolveExam(data.version)
    validateAnswers(exam, data.answers, false)
    if (!Number.isInteger(data.step) || data.step < -1 || data.step >= exam.units.length) throw new InputError()
    await run(`INSERT INTO quiz_drafts (id, version, student_id, payload, revision)
      SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM quiz_attempts WHERE id = ?)
      ON CONFLICT(id) DO UPDATE SET version=excluded.version, student_id=excluded.student_id,
        payload=excluded.payload, revision=excluded.revision, updated_at=CURRENT_TIMESTAMP
      WHERE quiz_drafts.revision < excluded.revision AND quiz_drafts.version = excluded.version`,
    [data.id, data.version, student.studentId, JSON.stringify({ student, answers: data.answers, step: data.step }), data.revision, data.id])
    return { revision: data.revision }
  }

  async function bank(method, params, data) {
    await initialize()
    const id = params.get('id')
    if (method === 'GET') {
      const { rows } = await run('SELECT * FROM question_bank ORDER BY unit, position, id')
      return { questions: rows.map(readQuestion) }
    }
    if (method === 'DELETE') {
      const result = await run('UPDATE question_bank SET archived=1, published=0, updated_at=CURRENT_TIMESTAMP WHERE id=?', [id])
      if (!result.rowsAffected) throw new InputError()
      return { id }
    }
    if (!data || !Number.isInteger(data.unit) || data.unit < 1 || data.unit > units.length ||
        typeof data.prompt !== 'string' || !data.prompt.trim() || data.prompt.length > 2000 ||
        !Array.isArray(data.options) || data.options.length !== 4 ||
        data.options.some((option) => typeof option !== 'string' || !option.trim() || option.length > 1000) ||
        !Number.isInteger(data.correct) || data.correct < 0 || data.correct > 3 ||
        typeof data.explanation !== 'string' || data.explanation.length > 2000 ||
        !Number.isInteger(data.points) || data.points < 1 || data.points > 100 ||
        !['Easy', 'Medium', 'Hard'].includes(data.difficulty) || typeof data.published !== 'boolean') throw new InputError()
    const values = [data.unit, data.prompt.trim(), JSON.stringify(data.options.map((option) => option.trim())),
      data.correct, data.explanation.trim(), data.points, data.difficulty, Number(data.published)]
    if (method === 'PUT') {
      const result = await run(`UPDATE question_bank SET position=CASE WHEN unit=? THEN position ELSE
        (SELECT COALESCE(MAX(position),0)+1 FROM question_bank WHERE unit=?) END, unit=?, prompt=?, options=?, correct=?,
        explanation=?, points=?, difficulty=?, published=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND archived=0`,
      [data.unit, data.unit, ...values, id])
      if (!result.rowsAffected) throw new InputError()
      return { id }
    }
    if (method !== 'POST') throw new InputError()
    const newId = randomUUID()
    await run(`INSERT INTO question_bank (id, position, unit, prompt, options, correct, explanation, points, difficulty, published)
      VALUES (?, (SELECT COALESCE(MAX(position),0)+1 FROM question_bank WHERE unit=?), ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId, data.unit, ...values])
    return { id: newId }
  }

  async function questionDetail(version, answers) {
    const exam = await resolveExam(version ?? undefined)
    return answers.map((answer) => {
      const q = exam.units[answer.unit_number - 1]?.questions[answer.question_number - 1]
      return { ...answer, prompt: q?.prompt, correct_choice: q ? letters[q.correct] : '', correct_text: q?.options[q.correct], explanation: q?.explanation }
    })
  }

  function analyze(questionRows, snapshotRows) {
    const versions = new Map(snapshotRows.map(({ id, snapshot }) => [id, JSON.parse(snapshot)]))
    const legacy = legacyUnits()
    const analysis = new Map()
    for (const row of questionRows) {
      const question = (row.version ? versions.get(row.version) : legacy)?.[row.unit_number - 1]?.questions[row.question_number - 1]
      const key = JSON.stringify([row.unit_number, question?.id, question?.prompt, question?.options, question?.correct])
      const item = analysis.get(key) || { key, unit: row.unit_number, number: row.question_number, prompt: question?.prompt ?? '', correct: 0, total: 0 }
      item.correct += Number(row.correct)
      item.total += Number(row.total)
      analysis.set(key, item)
    }
    return [...analysis.values()]
  }

  async function dashboard() {
    await initialize()
    const [attempts, scores, questions, drafts, settings, snapshots, participants] = await db.batch([
      'SELECT a.*, sum(s.max_score) AS maximum FROM quiz_attempts a JOIN quiz_unit_scores s ON s.attempt_id=a.id GROUP BY a.id ORDER BY a.submitted_at DESC,a.id DESC',
      'SELECT * FROM quiz_unit_scores',
      `SELECT v.version, q.unit_number, q.question_number, SUM(q.is_correct) AS correct, COUNT(*) AS total
       FROM quiz_answers q LEFT JOIN quiz_attempt_versions v ON v.attempt_id=q.attempt_id
       GROUP BY v.version,q.unit_number,q.question_number`,
      'SELECT COUNT(DISTINCT student_id) AS count FROM quiz_drafts',
      "SELECT value FROM quiz_settings WHERE name='pass_percent'",
      'SELECT id,snapshot FROM quiz_versions WHERE id IN (SELECT DISTINCT version FROM quiz_attempt_versions)',
      'SELECT COUNT(*) AS count FROM (SELECT student_id FROM quiz_attempts UNION SELECT student_id FROM quiz_drafts)',
    ], 'read')
    return { attempts: attempts.rows, scores: scores.rows, analysis: analyze(questions.rows, snapshots.rows),
      inProgress: Number(drafts.rows[0].count), participants: Number(participants.rows[0].count), passPercent: Number(settings.rows[0]?.value ?? 60) }
  }

  async function analyzeAttempts(ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 150 || ids.some((id) => !validId(id))) throw new InputError()
    const placeholders = ids.map(() => '?').join(',')
    const [questions, snapshots] = await db.batch([
      { sql: 'SELECT v.version, q.unit_number, q.question_number, SUM(q.is_correct) AS correct, COUNT(*) AS total FROM quiz_answers q LEFT JOIN quiz_attempt_versions v ON v.attempt_id=q.attempt_id WHERE q.attempt_id IN (' + placeholders + ') GROUP BY v.version,q.unit_number,q.question_number', args: ids },
      { sql: 'SELECT id,snapshot FROM quiz_versions WHERE id IN (SELECT DISTINCT version FROM quiz_attempt_versions WHERE attempt_id IN (' + placeholders + '))', args: ids },
    ], 'read')
    return { analysis: analyze(questions.rows, snapshots.rows) }
  }

  async function setPass(value) {
    if (!Number.isInteger(value) || value < 0 || value > 100) throw new InputError()
    await initialize()
    await run("INSERT INTO quiz_settings (name, value) VALUES ('pass_percent', ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", [value])
    return { passPercent: value }
  }

  return { initialize, resolveExam, published, validateAnswers, storeDraft, bank, questionDetail, dashboard, analyzeAttempts, setPass }
}
