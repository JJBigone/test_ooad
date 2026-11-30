import { lazy, Suspense, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { BarChart3, BookOpen, ClipboardList, Download, LayoutDashboard, LogOut, Settings } from 'lucide-react'
import QuestionBank from './QuestionBank'
import { results, formatTime, round } from './report'
import type { Analysis, Attempt, Dashboard, Result, UnitScore } from './report'
import { teacherRequest } from './teacher-api'
import './App.css'
import './dashboard.css'

const Analytics = lazy(() => import('./Analytics'))
const QuestionAnalysis = lazy(() => import('./Analytics').then((module) => ({ default: module.QuestionAnalysis })))
const links = [
  ['overview', 'ภาพรวม', LayoutDashboard], ['results', 'ผลสอบนักศึกษา', ClipboardList],
  ['bank', 'คลังข้อสอบ', BookOpen], ['analysis', 'วิเคราะห์ข้อสอบ', BarChart3],
  ['export', 'ส่งออกรายงาน', Download], ['settings', 'ตั้งค่า', Settings],
] as const
type Tab = typeof links[number][0]
type Detail = {
  attempt: Attempt; scores: UnitScore[]
  answers: { unit_number: number; question_number: number; choice: string; answer_text: string; is_correct: number
    prompt?: string; correct_choice?: string; correct_text?: string; explanation?: string }[]
}
const endpoint = '/api/teacher/results'
const size = 15

export default function Teacher() {
  const [pin, setPin] = useState('')
  const request = useMemo(() => teacherRequest(pin), [pin])
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('')
  const [unit, setUnit] = useState(0)
  const [status, setStatus] = useState('')
  const [order, setOrder] = useState('date')
  const [threshold, setThreshold] = useState(60)
  const rows = useMemo(() => dashboard ? results(dashboard) : [], [dashboard])
  const groups = [...new Set(rows.map((row) => row.student_group))].sort((a, b) => a.localeCompare(b, 'th'))
  const query = search.trim().toLocaleLowerCase('th')
  const filtered = rows.filter((row) =>
    (!query || [row.full_name, row.student_id].some((value) => value.toLocaleLowerCase('th').includes(query))) &&
    (!group || row.student_group === group) &&
    (!unit || row.units.some((score) => score.unit_number === unit && score.max_score > 0)) &&
    (!status || (row.passed ? 'passed' : 'failed') === status),
  ).sort((a, b) => order === 'score' ? b.percent - a.percent : order === 'name' ? a.full_name.localeCompare(b.full_name, 'th') : b.submitted_at.localeCompare(a.submitted_at))
  const viewPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1))

  async function perform(action: () => Promise<void>) {
    setLoading(true)
    setError('')
    setNotice('')
    try { await action() } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'ทำรายการไม่สำเร็จ กรุณาลองใหม่')
    } finally { setLoading(false) }
  }

  function load(id?: string) {
    return perform(async () => {
      if (id) setDetail(await request<Detail>(endpoint + '?id=' + encodeURIComponent(id)))
      else {
        const data = await request<Dashboard>(endpoint)
        setThreshold(data.passPercent)
        setDashboard(data)
      }
    })
  }

  function exportRows(selection: Result[]) {
    return perform(async () => {
      const { downloadReport } = await import('./export-report')
      let analysis = dashboard?.analysis ?? []
      if (selection.length !== rows.length) {
        const byKey = new Map<string, Analysis>()
        for (let i = 0; i < selection.length; i += 150) {
          const report = await request<{ analysis: Analysis[] }>('/api/features?action=analysis', {
            method: 'POST', body: JSON.stringify({ ids: selection.slice(i, i + 150).map((row) => row.id) }),
          })
          for (const item of report.analysis) {
            const current = byKey.get(item.key)
            byKey.set(item.key, current ? { ...item, correct: current.correct + item.correct, total: current.total + item.total } : item)
          }
        }
        analysis = [...byKey.values()]
      }
      await downloadReport(selection, analysis)
      setNotice('ดาวน์โหลดรายงาน Excel แล้ว')
    })
  }

  function saveSettings(event: FormEvent) {
    event.preventDefault()
    void perform(async () => {
      const data = await request<{ passPercent: number }>('/api/features?action=settings', {
        method: 'PUT', body: JSON.stringify({ passPercent: threshold }),
      })
      setDashboard((current) => current && { ...current, passPercent: data.passPercent })
      setNotice('บันทึกเกณฑ์ผ่านแล้ว')
    })
  }

  return <>
    <header className="top"><div className="shell brand teacher-bar"><span>หน้าอาจารย์</span><a href="/">กลับหน้าแบบทดสอบ</a></div></header>
    {!dashboard ? <main className="shell"><section className="card registration teacher-login">
      <h1>เข้าสู่หน้าอาจารย์</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {loading && <div className="skeleton" role="status" aria-label="กำลังโหลดข้อมูล" />}
      <form onSubmit={(event) => { event.preventDefault(); void load() }}>
        <div className="fields"><label>PIN<input type="password" autoComplete="off" inputMode="numeric" value={pin}
          onChange={(event) => setPin(event.target.value)} maxLength={128} required disabled={loading} /></label></div>
        <button className="primary" disabled={loading}>เข้าสู่ระบบ</button>
      </form>
    </section></main> : <main className="dashboard-shell">
      <aside className="card dashboard-nav" aria-label="เมนูอาจารย์">
        {links.map(([id, label, Icon]) => <button key={id} className={id === tab ? 'nav-active' : ''} aria-current={id === tab ? 'page' : undefined}
          disabled={loading} onClick={() => { setTab(id); setDetail(null); setError(''); setNotice('') }}><Icon size={17} aria-hidden="true" />{label}</button>)}
        <button disabled={loading} onClick={() => {
          setPin(''); setDashboard(null); setDetail(null); setTab('overview'); setError(''); setNotice('')
        }}><LogOut size={17} aria-hidden="true" />ออกจากระบบ</button>
      </aside>
      <div className="dashboard-content">
        <div className="dashboard-heading"><h1>{detail ? 'รายละเอียดผลสอบ' : links.find(([id]) => id === tab)?.[1]}</h1>
          {tab !== 'bank' && !detail && <button className="secondary" disabled={loading} onClick={() => void load()}>รีเฟรช</button>}</div>
        {error && <p className="error" role="alert">{error} <button className="secondary" onClick={() => void load(detail?.attempt.id)}>ลองโหลดใหม่</button></p>}
        {notice && <p className="toast" role="status">{notice}</p>}
        {loading && <div className="skeleton" role="status" aria-label="กำลังประมวลผล" />}
        <Suspense fallback={<div className="skeleton" role="status" aria-label="กำลังโหลดกราฟ" />}>
        {detail ? <section className="card dashboard-panel results">
          <p className="muted">{detail.attempt.full_name} · รหัส {detail.attempt.student_id} · {detail.attempt.class_level} · กลุ่ม {detail.attempt.student_group} · เลขที่ {detail.attempt.roll_number}</p>
          <div className="score"><strong>{detail.attempt.total_score}</strong> / {detail.scores.reduce((sum, score) => sum + score.max_score, 0)} คะแนน</div>
          <div className="actions teacher-pages"><button className="secondary" disabled={loading} onClick={() => { setDetail(null); setError('') }}>กลับไปรายชื่อ</button>
            <button className="primary" disabled={loading} onClick={() => void exportRows(rows.filter((row) => row.id === detail.attempt.id))}>ส่งออกรายบุคคล</button></div>
          {detail.scores.map(({ unit_number, score, max_score }) => <details className="teacher-unit" key={unit_number}>
            <summary>หน่วยที่ {unit_number} · {score} / {max_score} คะแนน</summary>
            <ol>{detail.answers.filter((answer) => answer.unit_number === unit_number).map((answer) => <li key={answer.question_number} value={answer.question_number}>
              <strong>{answer.prompt}</strong><div className="answer-line"><span>ผู้เรียนตอบ</span><b className="answer-choice">{answer.choice}</b>
                <span>{answer.answer_text}</span><span className={`answer-status ${answer.is_correct ? 'correct' : 'incorrect'}`}>{answer.is_correct ? 'ถูก' : 'ผิด'}</span></div>
              {!answer.is_correct && answer.correct_choice && <div className="answer-line answer-key"><span>เฉลย</span>
                <b className="answer-choice">{answer.correct_choice}</b><span>{answer.correct_text}</span></div>}
              {!answer.is_correct && answer.explanation && <p className="muted">{answer.explanation}</p>}
            </li>)}</ol>
          </details>)}
        </section> : tab === 'overview' ? <Analytics rows={rows} inProgress={dashboard.inProgress} participants={dashboard.participants} analysis={dashboard.analysis} />
          : tab === 'bank' ? <QuestionBank request={request} />
          : tab === 'analysis' ? <section className="card dashboard-panel"><QuestionAnalysis items={dashboard.analysis} /></section>
          : tab === 'settings' ? <form className="card dashboard-panel bank-editor" onSubmit={saveSettings}>
            <label>เกณฑ์สอบผ่าน (%)<input type="number" min={0} max={100} required value={threshold} onChange={(event) => setThreshold(event.target.valueAsNumber)} /></label>
            <button className="primary" disabled={loading}>บันทึกการตั้งค่า</button>
          </form>
          : <section className="card dashboard-panel">
            <div className="dashboard-filters">
              <label>ค้นหาชื่อหรือรหัส<input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} /></label>
              <label>กลุ่มเรียน<select value={group} onChange={(e) => { setGroup(e.target.value); setPage(0) }}><option value="">ทุกกลุ่ม</option>{groups.map((g) => <option key={g}>{g}</option>)}</select></label>
              <label>หน่วยการเรียนรู้<select value={unit} onChange={(e) => { setUnit(Number(e.target.value)); setPage(0) }}><option value={0}>ทุกหน่วย</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>หน่วย {n}</option>)}</select></label>
              <label>ผลสอบ<select value={status} onChange={(e) => { setStatus(e.target.value); setPage(0) }}><option value="">ทุกสถานะ</option><option value="passed">ผ่าน</option><option value="failed">ไม่ผ่าน</option></select></label>
              <label>เรียงตาม<select value={order} onChange={(e) => { setOrder(e.target.value); setPage(0) }}><option value="date">วันที่ล่าสุด</option><option value="score">คะแนนสูงสุด</option><option value="name">ชื่อ</option></select></label>
            </div>
            {tab === 'export' ? <><p>ตรงกับตัวกรอง {filtered.length} รายการ</p><div className="actions teacher-pages">
              <button className="primary" disabled={loading || !filtered.length} onClick={() => void exportRows(filtered)}>ดาวน์โหลดตามตัวกรอง</button>
              <button className="secondary" disabled={loading || !rows.length} onClick={() => void exportRows(rows)}>ดาวน์โหลดทั้งหมด</button>
            </div></> : <>
              {filtered.length === 0 ? <p className="muted">ไม่พบผลสอบ</p> : <div className="teacher-table"><table>
                <thead><tr>{['ชื่อ–นามสกุล', 'รหัส', 'ระดับชั้น', 'กลุ่ม', 'เลขที่', 'คะแนนรวม', ...Array.from({ length: 5 }, (_, i) => i + 1).filter((n) => !unit || unit === n).map((n) => `หน่วย ${n}`), '%', 'ผลสอบ', 'เวลาส่ง', 'รายละเอียด'].map((head) => <th scope="col" key={head}>{head}</th>)}</tr></thead>
                <tbody>{filtered.slice(viewPage * size, (viewPage + 1) * size).map((row) => <tr key={row.id}>
                  <td>{row.full_name}</td><td>{row.student_id}</td><td>{row.class_level}</td><td>{row.student_group}</td><td>{row.roll_number}</td><td>{row.total_score} / {row.maximum}</td>
                  {[1, 2, 3, 4, 5].filter((n) => !unit || unit === n).map((n) => {
                    const score = row.units.find((value) => value.unit_number === n)
                    return <td key={n}>{score?.max_score ? `${score.score} / ${score.max_score}` : '–'}</td>
                  })}
                  <td>{round(row.percent)}%</td><td><span className={`answer-status ${row.passed ? 'correct' : 'incorrect'}`}>{row.passed ? 'ผ่าน' : 'ไม่ผ่าน'}</span></td>
                  <td>{formatTime(row.submitted_at)}</td><td><button className="secondary" disabled={loading} aria-label={`ดูผล ${row.full_name} ${row.student_id}`} onClick={() => void load(row.id)}>ดูผล</button></td>
                </tr>)}</tbody>
              </table></div>}
              <div className="actions teacher-pages">
                <button className="secondary" disabled={viewPage === 0} onClick={() => setPage(viewPage - 1)}>หน้าก่อนหน้า</button>
                <button className="secondary" disabled={(viewPage + 1) * size >= filtered.length} onClick={() => setPage(viewPage + 1)}>หน้าถัดไป</button>
                <button className="primary" disabled={loading || !filtered.length} onClick={() => void exportRows(filtered)}>Export Excel</button>
              </div>
            </>}
          </section>}
        </Suspense>
      </div>
    </main>}
  </>
}
