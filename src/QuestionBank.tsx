import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { TeacherRequest } from './teacher-api'

type QuestionForm = { unit: number; prompt: string; options: string[]; correct: number; explanation: string; points: number; difficulty: string; published: boolean }
type Question = Omit<QuestionForm, 'published'> & { id: string; published: number; archived: number; created_at: string; updated_at: string }
const empty: QuestionForm = { unit: 1, prompt: '', options: ['', '', '', ''], correct: 0, explanation: '', points: 1, difficulty: 'Medium', published: false }
const url = '/api/features?action=bank'
const letters = 'กขคง'
const units = [1, 2, 3, 4, 5]
const toForm = (q: Question): QuestionForm => ({ ...q, published: Boolean(q.published) })

export default function QuestionBank({ request }: { request: TeacherRequest }) {
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [editing, setEditing] = useState<{ id?: string; value: QuestionForm } | null>(null)
  const [search, setSearch] = useState('')
  const [unit, setUnit] = useState(0)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [archive, setArchive] = useState<Question | null>(null)
  const [page, setPage] = useState(0)

  useEffect(() => {
    let current = true
    request<{ questions: Question[] }>(url).then((data) => { if (current) setQuestions(data.questions) })
      .catch((error: Error) => { if (current) setError(error.message) })
    return () => { current = false }
  }, [request, revision])

  async function change(method: string, id?: string, value?: QuestionForm) {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await request(url + (id ? '&id=' + encodeURIComponent(id) : ''), { method, body: value ? JSON.stringify(value) : undefined })
      setEditing(null)
      setArchive(null)
      setNotice(method === 'DELETE' ? 'เก็บข้อสอบเข้าคลังแล้ว' : 'บันทึกข้อสอบแล้ว')
      setRevision((count) => count + 1)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'บันทึกไม่สำเร็จ')
    } finally { setBusy(false) }
  }
  function open(value: QuestionForm, id?: string) {
    setEditing({ value, id })
    setPreview(false)
    setError('')
    setNotice('')
  }
  function save(event: FormEvent) {
    event.preventDefault()
    if (editing) void change(editing.id ? 'PUT' : 'POST', editing.id, editing.value)
  }
  function setValue(value: Partial<QuestionForm>) {
    setEditing((current) => current && { ...current, value: { ...current.value, ...value } })
  }
  const query = search.trim().toLocaleLowerCase('th')
  const filtered = questions?.filter((q) => (!unit || q.unit === unit) &&
    (!query || [q.prompt, q.id].some((value) => value.toLocaleLowerCase('th').includes(query)))) ?? []
  const value = editing?.value

  return <section className="card dashboard-panel">
    <div className="dashboard-heading"><h2>คลังข้อสอบ</h2><button className="primary" disabled={busy} onClick={() => open(empty)}>เพิ่มข้อสอบ</button></div>
    {error && <div className="error" role="alert">{error} <button className="secondary" onClick={() => { setError(''); setRevision((n) => n + 1) }}>ลองใหม่</button></div>}
    {notice && <p className="toast" role="status">{notice}</p>}
    {editing && value && <form className="bank-editor" onSubmit={save}>
      <h3>{editing.id ? 'แก้ไขข้อสอบ' : 'เพิ่มข้อสอบ'}</h3>
      {editing.id && <p className="muted">รหัส {editing.id}</p>}
      <div className="dashboard-filters">
        <label>หน่วย<select value={value.unit} onChange={(e) => setValue({ unit: Number(e.target.value) })}>{units.map((n) => <option key={n} value={n}>หน่วย {n}</option>)}</select></label>
        <label>ระดับความยาก<select value={value.difficulty} onChange={(e) => setValue({ difficulty: e.target.value })}>{['Easy', 'Medium', 'Hard'].map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>คะแนน<input type="number" min={1} max={100} required value={value.points} onChange={(e) => setValue({ points: Number(e.target.value) })} /></label>
      </div>
      <label>คำถาม<textarea value={value.prompt} required maxLength={2000} onChange={(e) => setValue({ prompt: e.target.value })} /></label>
      {value.options.map((option, i) => <label key={i}>ตัวเลือก {letters[i]}<input value={option} required maxLength={1000} onChange={(e) => setValue({ options: value.options.map((text, n) => n === i ? e.target.value : text) })} /></label>)}
      <label>คำตอบที่ถูกต้อง<select value={value.correct} onChange={(e) => setValue({ correct: Number(e.target.value) })}>{[...letters].map((letter, i) => <option value={i} key={letter}>{letter}</option>)}</select></label>
      <label>คำอธิบายเฉลย<textarea value={value.explanation} maxLength={2000} onChange={(e) => setValue({ explanation: e.target.value })} /></label>
      <label className="inline-check"><input type="checkbox" checked={value.published} onChange={(e) => setValue({ published: e.target.checked })} /> เผยแพร่ให้นักศึกษา</label>
      <div className="actions teacher-pages"><button className="primary" disabled={busy}>บันทึกข้อสอบ</button><button type="button" className="secondary" onClick={() => setPreview(!preview)}>ดูตัวอย่าง</button><button type="button" className="secondary" disabled={busy} onClick={() => setEditing(null)}>ยกเลิก</button></div>
      {preview && <section className="question-preview"><h4>ตัวอย่างข้อสอบ</h4><p>{value.prompt || 'คำถาม'}</p>{value.options.map((entry, i) => <p key={i}>{letters[i]}. {entry}</p>)}</section>}
    </form>}
    {archive && <div className="confirmation" role="alertdialog" aria-label="ยืนยันการเก็บข้อสอบ">
      <p>เก็บข้อสอบนี้เข้าคลังและปิดการใช้งานสำหรับผู้เริ่มสอบใหม่หรือไม่</p>
      <div className="actions teacher-pages"><button className="primary" disabled={busy} onClick={() => void change('DELETE', archive.id)}>ยืนยันการเก็บข้อสอบ</button><button className="secondary" disabled={busy} onClick={() => setArchive(null)}>ยกเลิก</button></div>
    </div>}
    <div className="dashboard-filters">
      <label>ค้นหาข้อสอบ<input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} /></label>
      <label>กรองตามหน่วย<select value={unit} onChange={(e) => { setUnit(Number(e.target.value)); setPage(0) }}><option value={0}>ทุกหน่วย</option>{units.map((n) => <option value={n} key={n}>หน่วย {n}</option>)}</select></label>
    </div>
    {questions === null && !error ? <div className="skeleton" role="status" aria-label="กำลังโหลดข้อสอบ" /> :
      questions !== null && !filtered.length ? <p className="muted">ไม่พบข้อสอบ</p> :
      <div className="teacher-table"><table><thead><tr>{['คำถาม', 'หน่วย', 'คะแนน', 'ความยาก', 'สถานะ', 'แก้ไขล่าสุด', 'จัดการ'].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{filtered.slice(page * 15, (page + 1) * 15).map((q) => <tr key={q.id}>
          <td className="wrap-cell"><strong>{q.prompt}</strong><div className="muted">{q.id} · สร้าง {q.created_at}</div></td><td>{q.unit}</td><td>{q.points}</td><td>{q.difficulty}</td><td>{q.archived ? 'เก็บเข้าคลัง' : q.published ? 'เผยแพร่' : 'ปิดใช้งาน'}</td><td>{q.updated_at}</td>
          <td><div className="table-actions">
            {!q.archived && <><button className="secondary" disabled={busy} onClick={() => open(toForm(q), q.id)}>แก้ไข</button>
            <button className="secondary" disabled={busy} onClick={() => void change('PUT', q.id, { ...toForm(q), published: !q.published })}>{q.published ? 'ปิดใช้งาน' : 'เผยแพร่'}</button></>}
            <button className="secondary" disabled={busy} onClick={() => open({ ...toForm(q), published: false })}>คัดลอก</button>
            {!q.archived && <button className="secondary" disabled={busy} onClick={() => setArchive(q)}>เก็บเข้าคลัง</button>}
          </div></td>
        </tr>)}</tbody></table></div>}
    {filtered.length > 15 && <div className="actions teacher-pages"><button className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>หน้าก่อนหน้า</button><button className="secondary" disabled={(page + 1) * 15 >= filtered.length} onClick={() => setPage(page + 1)}>หน้าถัดไป</button></div>}
  </section>
}
