import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { total, units } from './questions.mjs'
import './App.css'

const fields = [
  { name: 'fullName', label: 'ชื่อ–นามสกุล', placeholder: 'กรอกชื่อและนามสกุล' },
  { name: 'studentId', label: 'รหัสนักเรียน/นักศึกษา', placeholder: 'กรอกรหัสประจำตัว' },
  { name: 'level', label: 'ระดับชั้น', placeholder: 'เช่น ปวช. 2' },
  { name: 'group', label: 'กลุ่ม', placeholder: 'เช่น 1' },
  { name: 'rollNumber', label: 'เลขที่', placeholder: 'เช่น 12' },
] as const

const emptyStudent = { fullName: '', studentId: '', level: '', group: '', rollNumber: '' }
const letters = ['ก', 'ข', 'ค', 'ง']
const symbolClasses = ['actor', 'ellipse', 'rectangle', 'arrow']

export default function App() {
  const [student, setStudent] = useState(emptyStudent)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [step, setStep] = useState(-1)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<{ score: number; scores: number[] } | null>(null)
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const attempt = useRef<{ snapshot: string; id: string } | null>(null)
  const content = useRef<HTMLElement>(null)
  const answered = Object.keys(answers).length
  const unit = step >= 0 && step < units.length ? units[step] : undefined

  function go(next: number) {
    setMessage('')
    setStep(next)
    window.scrollTo(0, 0)
    content.current?.focus({ preventScroll: true })
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const empty = fields.find(({ name }) => !student[name].trim())
    if (empty) {
      setMessage('กรุณากรอกข้อมูลผู้เรียนให้ครบทุกช่อง')
      event.currentTarget.querySelector<HTMLInputElement>(`[name="${empty.name}"]`)?.focus()
      return
    }
    go(0)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!unit || pending.current) return
    const firstBlank = unit.questions.findIndex((_, q) => answers[`${step}-${q}`] === undefined)
    if (firstBlank >= 0) {
      setMessage(`กรุณาตอบข้อ ${firstBlank + 1} และข้อที่เหลือให้ครบก่อนดำเนินการต่อ`)
      event.currentTarget.querySelector<HTMLInputElement>(`[name="q-${step}-${firstBlank}"]`)?.focus()
      return
    }
    if (step < units.length - 1) {
      go(step + 1)
      return
    }
    pending.current = true
    setSaving(true)
    setMessage('')
    try {
      const snapshot = JSON.stringify({ student, answers })
      if (attempt.current?.snapshot !== snapshot) attempt.current = { snapshot, id: crypto.randomUUID() }
      const response = await fetch('/api/quiz-attempts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: attempt.current.id, student, answers }),
        signal: AbortSignal.timeout(20000),
      })
      if (!response.ok) throw new Error('Submission failed')
      setResult(await response.json())
      go(units.length)
    } catch {
      setMessage('บันทึกคำตอบไม่สำเร็จ คำตอบยังอยู่ในหน้านี้ กรุณาลองส่งอีกครั้ง')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return (
    <>
      <header className="top"><div className="shell brand"><span className="mark" aria-hidden="true">▤</span><span>แบบทดสอบออนไลน์</span></div></header>
      <main className="shell" ref={content} tabIndex={-1}>
        {step < 0 ? (
          <div className="intro">
            <section className="hero">
              <div className="eyebrow"><span /> บทเรียนที่ 1–5</div>
              <h1>แบบทดสอบออนไลน์</h1>
              <p>การวิเคราะห์และออกแบบระบบเชิงวัตถุ</p>
              <div className="stats"><span><b>{units.length}</b> หน่วยการเรียนรู้</span><span><b>{total}</b> ข้อ</span></div>
              <div className="art" aria-hidden="true"><i /><i /><i /></div>
            </section>
            <section className="card registration">
              <div className="form-icon" aria-hidden="true">▣</div>
              <h2>ข้อมูลผู้เรียน</h2>
              <p className="muted">กรอกข้อมูลให้ครบเพื่อเริ่มทำแบบทดสอบ</p>
              <form onSubmit={start}>
                <div className="fields">
                  {fields.map(({ name, label, placeholder }) => (
                    <label key={name}>{label}<span className="required" aria-hidden="true"> *</span>
                      <input name={name} placeholder={placeholder} required maxLength={120} value={student[name]}
                        inputMode={name === 'rollNumber' ? 'numeric' : undefined}
                        pattern={name === 'rollNumber' ? '[0-9๐-๙]+' : undefined}
                        title={name === 'rollNumber' ? 'กรอกเลขที่เป็นตัวเลข' : undefined}
                        onChange={(event) => { setStudent({ ...student, [name]: event.target.value }); setMessage('') }} />
                    </label>
                  ))}
                </div>
                {message && <p className="error" role="alert">{message}</p>}
                <button className="primary full">เริ่มทำแบบทดสอบ</button>
              </form>
            </section>
            <aside className="card outline">
              <h2>หน่วยการเรียนรู้</h2>
              <ol>{units.map((entry, i) => <li key={entry.title}><span>{String(i + 1).padStart(2, '0')}</span>{entry.title}</li>)}</ol>
            </aside>
          </div>
        ) : result ? (
          <section className="card results">
            <div className="eyebrow"><span /> ส่งคำตอบเรียบร้อย</div>
            <h1>ผลแบบทดสอบ</h1>
            <p className="muted">{student.fullName} · รหัส {student.studentId} · {student.level} · กลุ่ม {student.group} · เลขที่ {student.rollNumber}</p>
            <div className="score"><strong>{result.score}</strong> / {total} คะแนน</div>
            <h2>คะแนนรายหน่วย</h2>
            <ol>{units.map((entry, i) => <li key={entry.title}><span>{i + 1}. {entry.title}</span><b>{result.scores[i]} / {entry.questions.length}</b></li>)}</ol>
            <button className="primary" onClick={() => {
              setStudent(emptyStudent)
              setAnswers({})
              setResult(null)
              attempt.current = null
              go(-1)
            }}>กลับหน้าแรก</button>
          </section>
        ) : unit && (
          <div className="quiz">
            <section className="card unit-head">
              <div className="eyebrow"><span /> หน่วยการเรียนรู้ที่ {step + 1} / {units.length}</div>
              <h1>{unit.title}</h1>
              <p className="muted">จงเลือกข้อที่ถูกต้องเพียงข้อเดียว</p>
              <label className="progress-label">ตอบแล้ว {answered} / {total} ข้อ <progress value={answered} max={total} /></label>
            </section>
            <form onSubmit={submit}>
              {unit.questions.map((question, q) => {
                const key = `${step}-${q}`
                const showSymbols = step === 2 && (q === 3 || q === 4)
                return <fieldset className="card question" key={key} disabled={saving}>
                  <legend><span>{q + 1}</span> {question.prompt}</legend>
                  {question.options.map((option, i) => (
                    <label className="option" key={i}>
                      <input type="radio" name={`q-${key}`} checked={answers[key] === i}
                        onChange={() => { setAnswers({ ...answers, [key]: i }); setMessage('') }} />
                      <span>{letters[i]}. {option}</span>
                      {showSymbols && <span className={`uml-symbol ${symbolClasses[i]}`} aria-hidden="true"><i /></span>}
                    </label>
                  ))}
                </fieldset>
              })}
              {message && <p className="error" role="alert">{message}</p>}
              <div className="actions">
                <button type="button" className="secondary" disabled={saving} onClick={() => go(step - 1)}>{step ? 'หน่วยก่อนหน้า' : 'แก้ไขข้อมูลผู้เรียน'}</button>
                <button className="primary" disabled={saving}>{saving ? 'กำลังบันทึก…' : step === units.length - 1 ? 'ส่งแบบทดสอบ' : 'ไปหน่วยถัดไป'}</button>
              </div>
            </form>
          </div>
        )}
      </main>
      <footer className="shell teacher-bar">แบบทดสอบหลังเรียน · การวิเคราะห์และออกแบบระบบเชิงวัตถุ · <a href="/teacher">หน้าอาจารย์</a></footer>
    </>
  )
}

