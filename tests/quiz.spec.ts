import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createClient } from '@libsql/client'
import { randomUUID } from 'node:crypto'

const labels = ['ชื่อ–นามสกุล', 'รหัสนักเรียน/นักศึกษา', 'ระดับชั้น', 'กลุ่ม', 'เลขที่']
const student = { fullName: 'ผู้เรียน ทดสอบ', studentId: '000123', level: 'ปวช. 2', group: '01', rollNumber: '๐๓' }
const keys = ['0312213011', '0321332031', '0300103213', '0221312303', '0123021302']
const endpoint = '/api/quiz-attempts'

async function fillStudent(page: Page) {
  for (const [i, value] of Object.values(student).entries()) {
    await page.getByLabel(labels[i], { exact: false }).fill(value)
  }
}

async function startQuiz(page: Page) {
  await page.goto('/')
  await fillStudent(page)
  await page.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }).click()
}

async function finishQuestions(page: Page, wrongFirst = false) {
  for (const [unit, key] of keys.entries()) {
    await expect(page.getByText(`หน่วยการเรียนรู้ที่ ${unit + 1} / 5`, { exact: true })).toBeVisible()
    const questions = page.getByRole('group')
    await expect(questions).toHaveCount(10)
    for (const [question, answer] of [...key].entries()) {
      const radios = questions.nth(question).getByRole('radio')
      await expect(radios).toHaveCount(4)
      await radios.nth(wrongFirst && unit === 0 && question === 0 ? 1 : Number(answer)).check()
    }
    if (unit < keys.length - 1) await page.getByRole('button', { name: 'ไปหน่วยถัดไป' }).click()
  }
}

test('registration blocks missing, blank and invalid entries', async ({ page }) => {
  await page.goto('/')
  const start = page.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' })
  await start.click()
  await expect(page.getByLabel(labels[0])).toBeFocused()
  await fillStudent(page)
  await page.getByLabel(labels[4]).fill('abc')
  await start.click()
  await expect(page.getByLabel(labels[4])).toBeFocused()
  await page.getByLabel(labels[4]).fill(student.rollNumber)
  await page.getByLabel(labels[0]).fill('   ')
  await start.click()
  await expect(page.getByRole('alert')).toContainText('กรุณากรอกข้อมูลผู้เรียน')
  await page.getByLabel(labels[0]).fill(student.fullName)
  await start.click()
  await expect(page.getByRole('heading', { name: 'การพัฒนาระบบสารสนเทศ' })).toBeVisible()
})

test('validates each unit, keeps selections, allows editing, and shows UML figures', async ({ page }) => {
  await startQuiz(page)
  await page.getByRole('button', { name: 'ไปหน่วยถัดไป' }).click()
  await expect(page.getByRole('alert')).toContainText('กรุณาตอบข้อ 1')
  const first = page.getByRole('group').first().getByRole('radio')
  await first.nth(0).check()
  await first.nth(1).check()
  await expect(first.nth(0)).not.toBeChecked()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  await page.getByRole('button', { name: 'แก้ไขข้อมูลผู้เรียน' }).click()
  await expect(page.getByLabel(labels[4])).toHaveValue(student.rollNumber)
  await page.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }).click()
  await expect(first.nth(1)).toBeChecked()
  for (let unit = 0; unit < 2; unit++) {
    for (const [q, answer] of [...keys[unit]].entries()) {
      await page.getByRole('group').nth(q).getByRole('radio').nth(Number(answer)).check()
    }
    await page.getByRole('button', { name: 'ไปหน่วยถัดไป' }).click()
  }
  await expect(page.locator('.uml-symbol')).toHaveCount(8)
  for (const index of [3, 4]) {
    const question = page.getByRole('group').nth(index)
    for (const shape of ['actor', 'ellipse', 'rectangle', 'arrow']) {
      await expect(question.locator(`.uml-symbol.${shape}`)).toBeVisible()
    }
  }
  await page.getByRole('button', { name: 'หน่วยก่อนหน้า' }).click()
  await expect(page.getByRole('group').first().getByRole('radio').first()).toBeChecked()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '20')
})

test('submits scored answers and persists the student, five scores and all answers', async ({ page, request }, testInfo) => {
  await startQuiz(page)
  await finishQuestions(page, true)
  const responsePromise = page.waitForResponse((response) => response.url().endsWith(endpoint) && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'ส่งแบบทดสอบ' }).click()
  const response = await responsePromise
  expect(response.status()).toBe(201)
  expect(await response.json()).toEqual({ score: 49, scores: [9, 10, 10, 10, 10] })
  await expect(page.getByRole('heading', { name: 'ผลแบบทดสอบ' })).toBeVisible()
  await expect(page.locator('.score')).toContainText('49 / 50')
  await expect(page.locator('.results .muted')).toContainText('เลขที่ ๐๓')
  await expect(page.locator('.results li b')).toHaveText(['9 / 10', '10 / 10', '10 / 10', '10 / 10', '10 / 10'])

  const payload = response.request().postDataJSON()
  expect((await request.post(endpoint, { data: payload })).status()).toBe(201)
  const db = createClient({ url: testInfo.config.metadata.databaseUrl })
  try {
    const attempt = await db.execute({ sql: 'SELECT * FROM quiz_attempts WHERE id = ?', args: [payload.id] })
    expect(attempt.rows).toHaveLength(1)
    expect(attempt.rows[0]).toMatchObject({
      full_name: student.fullName, student_id: student.studentId, class_level: student.level,
      student_group: student.group, roll_number: student.rollNumber, total_score: 49,
      submitted_at: expect.any(String),
    })
    const scores = await db.execute({ sql: 'SELECT unit_number, score, max_score FROM quiz_unit_scores WHERE attempt_id = ? ORDER BY unit_number', args: [payload.id] })
    expect(scores.rows.map(({ unit_number, score, max_score }) => [unit_number, score, max_score])).toEqual(
      [[1, 9, 10], [2, 10, 10], [3, 10, 10], [4, 10, 10], [5, 10, 10]],
    )
    const answers = await db.execute({ sql: 'SELECT unit_number, question_number, choice, answer_text, is_correct FROM quiz_answers WHERE attempt_id = ? ORDER BY unit_number, question_number', args: [payload.id] })
    const expected = keys.flatMap((key, unit) => [...key].map((answer, q) => {
      const wrong = unit === 0 && q === 0
      return [unit + 1, q + 1, 'กขคง'[wrong ? 1 : Number(answer)], wrong ? 0 : 1]
    }))
    expect(answers.rows.map(({ unit_number, question_number, choice, is_correct }) => [unit_number, question_number, choice, is_correct])).toEqual(expected)
    expect(answers.rows.every(({ answer_text }) => typeof answer_text === 'string' && answer_text.length > 0)).toBe(true)
  } finally { db.close() }
  await page.getByRole('button', { name: 'กลับหน้าแรก' }).click()
  for (const label of labels) await expect(page.getByLabel(label)).toHaveValue('')
  await fillStudent(page)
  await page.getByRole('button', { name: 'เริ่มทำแบบทดสอบ' }).click()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '0')
})

test('a failed submission preserves answers and can be retried with the same attempt ID', async ({ page }) => {
  await startQuiz(page)
  await finishQuestions(page)
  let firstId: string | undefined
  await page.route(`**${endpoint}`, async (route) => {
    const upstream = await route.fetch()
    expect(upstream.status()).toBe(201)
    firstId = route.request().postDataJSON().id
    await route.fulfill({ status: 503, json: { error: 'Temporary failure' } })
  }, { times: 1 })
  const submit = page.getByRole('button', { name: 'ส่งแบบทดสอบ' })
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('บันทึกคำตอบไม่สำเร็จ')
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '50')
  await expect(page.getByRole('group').last().getByRole('radio').nth(2)).toBeChecked()
  const retry = page.waitForRequest((request) => request.url().endsWith(endpoint) && request.method() === 'POST')
  await submit.click()
  expect((await retry).postDataJSON().id).toBe(firstId)
  await expect(page.locator('.score')).toContainText('50 / 50')
})

test('API rejects unsupported methods, malformed bodies and invalid answers', async ({ request }) => {
  const id = randomUUID()
  const method = await request.get(endpoint)
  expect(method.status()).toBe(405)
  expect(method.headers().allow).toBe('POST')
  expect((await request.post(endpoint, { data: 'text' })).status()).toBe(415)
  expect((await request.post(endpoint, { data: '{', headers: { 'Content-Type': 'application/json' } })).status()).toBe(400)
  expect((await request.post(endpoint, { data: { id, student, answers: {} } })).status()).toBe(400)
  expect((await request.post(endpoint, { data: { id, student: { ...student, rollNumber: 'abc' }, answers: {} } })).status()).toBe(400)
  expect((await request.post(endpoint, { data: { id, student, answers: { '0-0': 4 } } })).status()).toBe(400)
  expect((await request.post(endpoint, { data: { content: 'a'.repeat(17000) } })).status()).toBe(413)
})

