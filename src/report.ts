export type Attempt = {
  id: string; full_name: string; student_id: string; class_level: string; student_group: string
  roll_number: string; total_score: number; submitted_at: string; maximum: number
}
export type UnitScore = { attempt_id: string; unit_number: number; score: number; max_score: number }
export type Analysis = { key: string; unit: number; number: number; prompt: string; correct: number; total: number }
export type Dashboard = {
  attempts: Attempt[]; scores: UnitScore[]; analysis: Analysis[]
  inProgress: number; participants: number; passPercent: number
}
export type Result = Attempt & { units: UnitScore[]; percent: number; passed: boolean }

export const percent = (score: number, max: number) => max ? score / max * 100 : 0
export const round = (value: number) => Number(value.toFixed(2))
export const average = (values: number[]) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0
const timestamp = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' })
export function formatTime(value: string) {
  const date = new Date(value.replace(' ', 'T') + 'Z')
  return Number.isNaN(date.getTime()) ? value : timestamp.format(date)
}

export function results(data: Dashboard): Result[] {
  const units = new Map<string, UnitScore[]>()
  for (const score of data.scores) {
    const entries = units.get(score.attempt_id) ?? []
    entries.push(score)
    units.set(score.attempt_id, entries)
  }
  return data.attempts.map((attempt) => {
    const rate = percent(attempt.total_score, attempt.maximum)
    return { ...attempt, units: units.get(attempt.id) ?? [], percent: rate, passed: rate >= data.passPercent }
  })
}

export function summarize(rows: Result[]) {
  const passed = rows.filter((row) => row.passed).length
  const scores = rows.map((row) => row.total_score)
  return {
    passed, failed: rows.length - passed, rate: percent(passed, rows.length),
    mean: average(scores), high: scores.length ? scores.reduce((a, b) => Math.max(a, b)) : 0,
    low: scores.length ? scores.reduce((a, b) => Math.min(a, b)) : 0,
    units: Array.from({ length: 5 }, (_, i) => {
      const unit = rows.flatMap((row) => row.units.filter((score) => score.unit_number === i + 1 && score.max_score))
      return { name: `หน่วย ${i + 1}`, percent: unit.length ? round(average(unit.map((row) => percent(row.score, row.max_score)))) : null }
    }),
  }
}
