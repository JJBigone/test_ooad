import { useState } from 'react'
import type { FormEvent } from 'react'
import { total, units } from './questions.mjs'
import './App.css'

type Attempt = {
  id: string; full_name: string; student_id: string; class_level: string;
  student_group: string; roll_number: string; total_score: number; submitted_at: string
}
type Listing = { attempts: Attempt[]; hasMore: boolean }
type Detail = {
  attempt: Attempt
  scores: { unit_number: number; score: number; max_score: number }[]
  answers: { unit_number: number; question_number: number; choice: string; answer_text: string; is_correct: number }[]
}

const timestamp = new Intl.DateTimeFormat('th-TH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok',
})

function formatTime(value: string) {
  const date = new Date(value.replace(' ', 'T') + 'Z')
  return Number.isNaN(date.getTime()) ? value : timestamp.format(date)
}

async function getResults<T>(pin: string, params: URLSearchParams) {
  const response = await fetch(`/api/teacher/results?${params}`, {
    headers: { Authorization: `PIN ${pin}` },
    signal: AbortSignal.timeout(15000),
  })
  if (response.status === 401) throw new Error('PIN ไม่ถูกต้อง')
  if (response.status === 429) throw new Error('ลองหลายครั้งเกินไป กรุณารอ 1 นาทีแล้วลองใหม่')
  if (!response.ok) throw new Error('โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่')
  return await response.json() as T
}

export default function Teacher() {
  const [pin, setPin] = useState('')
  const [listing, setListing] = useState<Listing | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function load(next: number, id?: string) {
    setLoading(true)
    setError('')
    try {
      if (id) {
        setDetail(await getResults<Detail>(pin, new URLSearchParams({ id })))
      } else {
        setListing(await getResults<Listing>(pin, new URLSearchParams({ page: String(next) })))
        setDetail(null)
        setPage(next)
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void load(0)
  }

  return <>
    <header className="top"><div className="shell brand teacher-bar">
      <span>หน้าอาจารย์</span>
      <a href="/">กลับหน้าแบบทดสอบ</a>
      {listing && <button type="button" className="secondary" disabled={loading} onClick={() => {
        setListing(null)
        setDetail(null)
        setPin('')
        setError('')
      }}>ออกจากระบบ</button>}
    </div></header>
    <main className="shell">
      <section className={`card registration ${listing ? '' : 'teacher-login'}`}>
        <h1>{detail ? 'รายละเอียดผลสอบ' : listing ? 'ผลแบบทดสอบของผู้เรียน' : 'เข้าสู่หน้าอาจารย์'}</h1>
        {error && <p className="error" role="alert">{error}</p>}
        {loading && <p role="status">กำลังโหลดข้อมูล…</p>}
        {!listing ? <form onSubmit={login}>
          <div className="fields"><label>PIN
            <input type="password" autoComplete="off" inputMode="numeric" value={pin}
              onChange={(event) => setPin(event.target.value)} maxLength={128} required disabled={loading} />
          </label></div>
          <button className="primary" disabled={loading}>เข้าสู่ระบบ</button>
        </form> : detail ? <>
          <p className="muted">{detail.attempt.full_name} · รหัส {detail.attempt.student_id} · {detail.attempt.class_level} · กลุ่ม {detail.attempt.student_group} · เลขที่ {detail.attempt.roll_number}</p>
          <div className="score"><strong>{detail.attempt.total_score}</strong> / {total} คะแนน</div>
          <button className="secondary" onClick={() => { setDetail(null); setError('') }}>กลับไปรายชื่อ</button>
          {detail.scores.map(({ unit_number, score, max_score }) => <details className="teacher-unit" key={unit_number}>
            <summary>หน่วยที่ {unit_number} {units[unit_number - 1]?.title} · {score} / {max_score} คะแนน</summary>
            <ol>{detail.answers.filter((answer) => answer.unit_number === unit_number).map((answer) => {
              const question = units[unit_number - 1]?.questions[answer.question_number - 1]
              return <li key={answer.question_number} value={answer.question_number}>
                <strong>{question?.prompt}</strong>
                <div className="answer-line">
                  <span>ผู้เรียนตอบ</span>
                  <b className="answer-choice">{answer.choice}</b>
                  <span>{answer.answer_text}</span>
                  <span className={`answer-status ${answer.is_correct ? 'correct' : 'incorrect'}`}>{answer.is_correct ? 'ถูก' : 'ผิด'}</span>
                </div>
                {question && !answer.is_correct && <div className="answer-line answer-key">
                  <span>เฉลย</span>
                  <b className="answer-choice">{'กขคง'[question.correct]}</b>
                  <span>{question.options[question.correct]}</span>
                </div>}
              </li>
            })}</ol>
          </details>)}
        </> : <>
          {listing.attempts.length === 0 ? <p className="muted">ยังไม่มีผลแบบทดสอบ</p> :
            <div className="teacher-table"><table>
              <thead><tr>{['ชื่อ–นามสกุล', 'รหัส', 'ระดับชั้น', 'กลุ่ม', 'เลขที่', 'คะแนนรวม', 'เวลาส่ง', 'รายละเอียด'].map((head) => <th scope="col" key={head}>{head}</th>)}</tr></thead>
              <tbody>{listing.attempts.map((entry) => <tr key={entry.id}>
                <td>{entry.full_name}</td><td>{entry.student_id}</td><td>{entry.class_level}</td>
                <td>{entry.student_group}</td><td>{entry.roll_number}</td><td>{entry.total_score} / {total}</td>
                <td>{formatTime(entry.submitted_at)}</td>
                <td><button className="secondary" disabled={loading} aria-label={`ดูผล ${entry.full_name} ${entry.student_id}`} onClick={() => void load(page, entry.id)}>ดูผล</button></td>
              </tr>)}</tbody>
            </table></div>}
          <div className="actions teacher-pages">
            <button className="secondary" disabled={loading} onClick={() => void load(page)}>รีเฟรช</button>
            {page > 0 && <button className="secondary" disabled={loading} onClick={() => void load(page - 1)}>หน้าก่อนหน้า</button>}
            {listing.hasMore && <button className="secondary" disabled={loading} onClick={() => void load(page + 1)}>หน้าถัดไป</button>}
          </div>
        </>}
      </section>
    </main>
  </>
}

