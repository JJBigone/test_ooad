import { expect, test } from '@playwright/test'
import { createClient } from '@libsql/client'
import ExcelJS from 'exceljs'
import { randomUUID } from 'node:crypto'

const api = '/api/features?action='
const auth = { Authorization: 'PIN 8426' }
const keys = ['0312213011', '0321332031', '0300103213', '0221312303', '0123021302']

test('saves immediately, reopens offline, and syncs when connected again', async ({ page, context, browserName }, testInfo) => {
  await page.goto('/')
  await page.getByLabel('ชื่อ–นามสกุล').fill('ทดสอบ ร่างคำตอบ')
  await page.getByLabel('รหัสนักเรียน/นักศึกษา').fill(randomUUID())
  await page.getByLabel('ระดับชั้น').fill('ปวช. 2')
  await page.getByLabel('กลุ่ม').fill('02')
  await page.getByLabel('เลขที่').fill('05')
  await page.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }).click()
  await page.getByRole('group').first().getByRole('radio').nth(0).check()
  await expect(page.getByRole('status')).toContainText('บันทึกแล้ว')
  await page.reload()
  await expect(page.getByRole('group').first().getByRole('radio').nth(0)).toBeChecked()

  if (browserName === 'chromium') {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
    await context.setOffline(true)
    await page.getByRole('group').first().getByRole('radio').nth(2).check()
    await expect(page.getByRole('status')).toContainText('รอการเชื่อมต่อ')
    const url = page.url()
    await page.close()
    const reopened = await context.newPage()
    await reopened.goto(url)
    await expect(reopened.getByRole('group').first().getByRole('radio').nth(2)).toBeChecked()
    await context.setOffline(false)
    await expect(reopened.getByRole('status')).toContainText('บันทึกแล้ว')
    const draft = await reopened.evaluate(() => JSON.parse(localStorage.getItem('ooad.active-draft.v1') ?? '{}'))
    const db = createClient({ url: testInfo.config.metadata.databaseUrl })
    try {
      const { rows } = await db.execute({ sql: 'SELECT payload, revision FROM quiz_drafts WHERE id=?', args: [draft.id] })
      expect(JSON.parse(String(rows[0].payload)).answers).toEqual({ '0-0': 2 })
      expect(rows[0].revision).toBe(draft.revision)
    } finally { db.close() }
  }
})

test('teacher manages questions, preserves exam versions and exports real workbook data', async ({ page, request }) => {
  expect((await request.get(api + 'bank')).status()).toBe(401)
  expect((await request.put(api + 'settings', { data: { passPercent: 0 } })).status()).toBe(401)
  const legacy = await (await request.get(api + 'exam')).json()
  expect(legacy.units[0].questions[0]).not.toHaveProperty('correct')
  expect(legacy.units[0].questions[0]).not.toHaveProperty('explanation')
  const seedResponse = await request.get('/question-seed.mjs')
  expect(await seedResponse.text()).not.toContain('0312213011')

  const id = randomUUID()
  const student = { fullName: 'ทดสอบ ส่งออกรายงาน', studentId: id, level: 'ปวช. 2', group: 'กลุ่มรายงาน', rollNumber: '03' }
  const answers = Object.fromEntries(keys.flatMap((key, unit) => [...key].map((choice, q) => [`${unit}-${q}`, Number(choice)])))
  answers['0-0'] = 1
  const original = await request.post('/api/quiz-attempts', { data: { id, version: legacy.version, student, answers } })
  expect(original.status()).toBe(201)
  expect((await original.json()).score).toBe(49)

  await page.goto('/teacher')
  await page.getByLabel('PIN').fill('8426')
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click()
  await expect(page.getByRole('heading', { name: 'คะแนนเฉลี่ยรายหน่วย (%)' })).toBeVisible()
  await page.getByRole('button', { name: 'คลังข้อสอบ' }).click()
  await page.getByRole('button', { name: 'เพิ่มข้อสอบ' }).click()
  const prompt = 'ข้อสอบจากการทดสอบ ' + id
  await page.getByLabel('คำถาม', { exact: true }).fill(prompt)
  for (const letter of 'กขคง') await page.getByLabel('ตัวเลือก ' + letter).fill('ตัวเลือก ' + letter)
  await page.getByLabel('เผยแพร่ให้นักศึกษา').check()
  await page.getByRole('button', { name: 'ดูตัวอย่าง' }).click()
  await expect(page.getByRole('heading', { name: 'ตัวอย่างข้อสอบ' })).toBeVisible()
  await page.getByRole('button', { name: 'บันทึกข้อสอบ' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'บันทึกข้อสอบแล้ว' })).toBeVisible()
  await page.getByLabel('ค้นหาข้อสอบ').fill(prompt)
  const row = page.getByRole('row').filter({ hasText: prompt })
  await expect(row).toBeVisible()
  const next = await (await request.get(api + 'exam')).json()
  expect(next.version).not.toBe(legacy.version)
  expect(next.units[0].questions).toHaveLength(11)
  const originalSeed = (await (await request.get(api + 'bank', { headers: auth })).json()).questions.find((q: { id: string }) => q.id === 'legacy-1-1')
  const changed = await request.put(api + 'bank&id=legacy-1-1', { headers: auth, data: { ...originalSeed, correct: 1, points: 3, published: true } })
  expect(changed.status()).toBe(200)
  try {
    const detail = await (await request.get('/api/teacher/results?id=' + id, { headers: auth })).json()
    expect(detail.attempt.total_score).toBe(49)
    expect(detail.answers[0].correct_choice).toBe('ก')
    expect(detail.answers[0].is_correct).toBe(0)
    const updated = await (await request.get(api + 'exam')).json()
    const updatedAnswers = { ...answers, '0-10': 0 }
    const weighted = await request.post('/api/quiz-attempts', {
      data: { id: randomUUID(), version: updated.version, student: { ...student, studentId: randomUUID() }, answers: updatedAnswers },
    })
    expect(weighted.status()).toBe(201)
    expect(await weighted.json()).toEqual({ score: 53, scores: [13, 10, 10, 10, 10] })
  } finally {
    expect((await request.put(api + 'bank&id=legacy-1-1', { headers: auth, data: { ...originalSeed, published: true } })).status()).toBe(200)
  }
  await row.getByRole('button', { name: 'แก้ไข', exact: true }).click()
  await page.getByLabel('คะแนน', { exact: true }).fill('3')
  await page.getByRole('button', { name: 'บันทึกข้อสอบ' }).click()
  await expect(row).toContainText('3')
  await row.getByRole('button', { name: 'เก็บเข้าคลัง' }).click()
  await page.getByRole('button', { name: 'ยืนยันการเก็บข้อสอบ' }).click()
  await expect(row.getByRole('cell', { name: 'เก็บเข้าคลัง' })).toBeVisible()
  expect((await (await request.get(api + 'exam')).json()).units[0].questions).toHaveLength(10)

  await page.getByRole('button', { name: 'ตั้งค่า' }).click()
  await page.getByLabel('เกณฑ์สอบผ่าน (%)').fill('100')
  await page.getByRole('button', { name: 'บันทึกการตั้งค่า' }).click()
  await expect(page.getByText('บันทึกเกณฑ์ผ่านแล้ว')).toBeVisible()
  try {
    await page.getByRole('button', { name: 'ผลสอบนักศึกษา' }).click()
    await page.getByLabel('ค้นหาชื่อหรือรหัส').fill(id)
    await expect(page.getByRole('row').filter({ hasText: id })).toContainText('ไม่ผ่าน')
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export Excel' }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/^OOAD_Exam_Results_\d{4}-\d{2}-\d{2}\.xlsx$/)
    const workbook = new ExcelJS.Workbook()
    const path = await download.path()
    if (!path) throw new Error('Missing download')
    await workbook.xlsx.readFile(path)
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['Student Results', 'Summary', 'Question Analysis'])
    expect(workbook.getWorksheet(1)?.getRow(2).getCell(2).value).toBe(id)
    expect(workbook.getWorksheet(1)?.getRow(2).getCell(12).value).toBe(49)
    expect(workbook.getWorksheet(1)?.rowCount).toBe(2)
    expect(workbook.getWorksheet(3)?.rowCount).toBe(51)
    expect(workbook.getWorksheet(1)?.views[0].state).toBe('frozen')
  } finally {
    expect((await request.put(api + 'settings', { headers: auth, data: { passPercent: 60 } })).status()).toBe(200)
  }
})
