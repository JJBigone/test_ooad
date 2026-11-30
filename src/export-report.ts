import ExcelJS from 'exceljs'
import { formatTime, percent, round, summarize } from './report'
import type { Analysis, Result } from './report'

export async function makeWorkbook(rows: Result[], analysis: Analysis[]) {
  const workbook = new ExcelJS.Workbook()
  const add = (name: string, headers: string[], values: (string | number)[][]) => {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.addRow(headers)
    sheet.addRows(values)
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }
    sheet.getRow(1).height = 26
    sheet.getRow(1).eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF18674B' } }
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.alignment = { vertical: 'middle' }
    })
    headers.forEach((header, i) => {
      const longest = values.reduce((max, row) => Math.max(max, String(row[i] ?? '').length), header.length)
      const column = sheet.getColumn(i + 1)
      column.width = Math.min(65, Math.max(12, longest + 4))
      column.alignment = { wrapText: true, vertical: 'middle' }
    })
  }
  add('Student Results', ['ลำดับ', 'รหัสนักศึกษา', 'ชื่อ–นามสกุล', 'ระดับชั้น', 'กลุ่ม', 'เลขที่',
    ...Array.from({ length: 5 }, (_, i) => `หน่วย ${i + 1}`), 'คะแนนรวม', 'คะแนนเต็ม', 'เปอร์เซ็นต์', 'ผลการสอบ', 'เวลาส่ง'], rows.map((row, i) => [
    i + 1, row.student_id, row.full_name, row.class_level, row.student_group, row.roll_number,
    ...Array.from({ length: 5 }, (_, u) => {
      const item = row.units.find((score) => score.unit_number === u + 1)
      return item ? `${item.score}/${item.max_score}` : '–'
    }), row.total_score, row.maximum, round(row.percent), row.passed ? 'ผ่าน' : 'ไม่ผ่าน', formatTime(row.submitted_at),
  ]))
  const summary = summarize(rows)
  add('Summary', ['รายการ', 'ค่า'], [
    ['จำนวนผู้เข้าสอบ', new Set(rows.map((row) => row.student_id)).size], ['จำนวนครั้งที่ส่ง', rows.length],
    ['คะแนนเฉลี่ย', round(summary.mean)], ['คะแนนสูงสุด', summary.high], ['คะแนนต่ำสุด', summary.low],
    ['จำนวนผลสอบผ่าน', summary.passed], ['จำนวนผลสอบไม่ผ่าน', summary.failed],
    ['อัตราผ่าน (%)', round(summary.rate)],
    ...summary.units.map((unit): [string, number | string] => [`${unit.name} เฉลี่ย (%)`, unit.percent ?? '–']),
  ])
  add('Question Analysis', ['ข้อ', 'คำถาม', 'หน่วย', 'ตอบถูก', 'ตอบผิด', 'ถูก (%)', 'ผิด (%)'], analysis.map((q) => [
    q.number, q.prompt, q.unit, q.correct, q.total - q.correct, round(percent(q.correct, q.total)), round(percent(q.total - q.correct, q.total)),
  ]))
  return workbook
}

export async function downloadReport(rows: Result[], analysis: Analysis[]) {
  const workbook = await makeWorkbook(rows, analysis)
  const bytes = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date())
  link.href = url
  link.download = `OOAD_Exam_Results_${date}.xlsx`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
