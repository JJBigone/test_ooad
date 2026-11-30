import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { percent, round, summarize } from './report'
import type { Analysis, Result } from './report'

export function QuestionAnalysis({ items }: { items: Analysis[] }) {
  if (!items.length) return <p className="muted">ยังไม่มีคำตอบให้วิเคราะห์</p>
  return <div className="teacher-table"><table><thead><tr><th>หน่วย / ข้อ</th><th>คำถาม</th><th>ถูก</th><th>ผิด</th><th>ผิด (%)</th></tr></thead>
    <tbody>{items.map((q) => <tr key={q.key}><td>{q.unit} / {q.number}</td><td className="wrap-cell">{q.prompt}</td>
      <td>{q.correct}</td><td>{q.total - q.correct}</td><td>{round(percent(q.total - q.correct, q.total))}%</td></tr>)}</tbody>
  </table></div>
}

export default function Analytics({ rows, inProgress, participants, analysis }: { rows: Result[]; inProgress: number; participants: number; analysis: Analysis[] }) {
  const summary = summarize(rows)
  const topWrong = [...analysis].filter((q) => q.total > q.correct).sort((a, b) => (b.total - b.correct) - (a.total - a.correct)).slice(0, 5)
  const unique = new Set(rows.map((row) => row.student_id)).size
  const stats = [['ผู้เข้าสอบ', participants], ['ผู้ส่งแล้ว', unique], ['กำลังทำ', inProgress],
    ['คะแนนเฉลี่ย', round(summary.mean)], ['คะแนนสูงสุด', summary.high], ['คะแนนต่ำสุด', summary.low],
    ['ผลสอบผ่าน', summary.passed], ['ผลสอบไม่ผ่าน', summary.failed], ['อัตราผ่าน', `${round(summary.rate)}%`]]
  const distribution = Array.from({ length: 10 }, (_, i) => ({
    name: `${i * 10}–${i === 9 ? '100' : i * 10 + 9}%`,
    count: rows.filter(({ percent: value }) => Math.min(9, Math.floor(value / 10)) === i).length,
  }))
  const review = [...summary.units].filter((unit) => unit.percent !== null).sort((a, b) => Number(a.percent) - Number(b.percent)).slice(0, 2)
  return <>
    <div className="dashboard-stat-grid">{stats.map(([name, value]) => <div className="card dashboard-stat" key={name}><p>{name}</p><strong>{value}</strong></div>)}</div>
    {rows.length ? <div className="dashboard-chart-grid">
      <section className="card dashboard-panel"><h2>คะแนนเฉลี่ยรายหน่วย (%)</h2><div className="dashboard-chart"><ResponsiveContainer>
        <BarChart data={summary.units}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis domain={[0, 100]} /><Tooltip /><Bar name="คะแนนเฉลี่ย (%)" dataKey="percent" fill="#18674b" isAnimationActive={false} /></BarChart>
      </ResponsiveContainer></div></section>
      <section className="card dashboard-panel"><h2>สัดส่วนการผ่าน</h2><div className="dashboard-chart"><ResponsiveContainer>
        <PieChart><Pie data={[{ name: 'ผ่าน', value: summary.passed }, { name: 'ไม่ผ่าน', value: summary.failed }]} dataKey="value" innerRadius={50} outerRadius={80} isAnimationActive={false}>
          <Cell fill="#18674b" /><Cell fill="#b24139" /></Pie><Tooltip /></PieChart>
      </ResponsiveContainer></div><p>ผ่าน {summary.passed} · ไม่ผ่าน {summary.failed}</p></section>
      <section className="card dashboard-panel chart-wide"><h2>การกระจายคะแนน (%)</h2><div className="dashboard-chart"><ResponsiveContainer>
        <BarChart data={distribution}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" interval="preserveStartEnd" /><YAxis allowDecimals={false} /><Tooltip /><Bar name="จำนวนครั้งที่ส่ง" dataKey="count" fill="#38846a" isAnimationActive={false} /></BarChart>
      </ResponsiveContainer></div></section>
    </div> : <p className="card dashboard-panel muted">ยังไม่มีผลสอบสำหรับแสดงกราฟ</p>}
    <section className="card dashboard-panel"><h2>ข้อที่ตอบผิดมากที่สุด</h2><QuestionAnalysis items={topWrong} /></section>
    <section className="card dashboard-panel"><h2>หน่วยที่ควรทบทวน</h2>{review.length ? <ul>{review.map((unit) => <li key={unit.name}>{unit.name} · คะแนนเฉลี่ย {unit.percent}%</li>)}</ul> : <p className="muted">ยังไม่มีข้อมูล</p>}</section>
    <section className="card dashboard-panel"><h2>อันดับคะแนน</h2>{rows.length ? <ol>{[...rows].sort((a, b) => b.percent - a.percent).slice(0, 10).map((row) => <li key={row.id}>{row.full_name} · {round(row.percent)}%</li>)}</ol> : <p className="muted">ยังไม่มีข้อมูล</p>}</section>
  </>
}
