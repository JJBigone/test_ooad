import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test('teacher PIN protects results and unlocks scores and individual answers', async ({ page, request }) => {
  const id = randomUUID()
  const student = { fullName: 'ผู้เรียน หน้าอาจารย์', studentId: id, level: 'ปวช. 2', group: '01', rollNumber: '12' }
  const answers = Object.fromEntries(['0312213011', '0321332031', '0300103213', '0221312303', '0123021302']
    .flatMap((key, unit) => [...key].map((choice, q) => [`${unit}-${q}`, Number(choice)])))
  answers['0-0'] = 1
  const { version } = await (await request.get('/api/features?action=exam')).json()
  expect((await request.post('/api/quiz-attempts', { data: { id, version, student, answers } })).status()).toBe(201)
  const endpoint = '/api/teacher/results'
  expect((await request.get(endpoint)).status()).toBe(401)
  expect((await request.get(`${endpoint}?id=${id}`)).status()).toBe(401)

  await page.goto('/teacher')
  await page.getByLabel('PIN').fill('0000')
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click()
  await expect(page.getByRole('alert')).toHaveText('PIN ไม่ถูกต้อง')
  await page.getByLabel('PIN').fill('8426')
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click()
  await page.getByRole('button', { name: 'ผลสอบนักศึกษา' }).click()
  const row = page.getByRole('row').filter({ hasText: id })
  await expect(row).toContainText('49 / 50')
  await row.getByRole('button').click()
  await expect(page.getByRole('heading', { name: 'รายละเอียดผลสอบ' })).toBeVisible()
  const summaries = page.locator('summary')
  await expect(summaries).toHaveCount(5)
  for (const [index, summary] of (await summaries.all()).entries()) {
    await expect(summary).toContainText(index === 0 ? '9 / 10 คะแนน' : '10 / 10 คะแนน')
    await summary.click()
  }
  await expect(page.locator('.teacher-unit li:visible')).toHaveCount(50)
  const first = page.locator('.teacher-unit li').first()
  await expect(first.locator('.answer-status.incorrect')).toHaveText('ผิด')
  await expect(first.locator('.answer-choice').first()).toHaveText('ข')
  await expect(first.locator('.answer-key .answer-choice')).toHaveText('ก')
  await expect(page.locator('.answer-key')).toHaveCount(1)
  await expect(page.locator('.answer-status.correct')).toHaveCount(49)
  await page.getByRole('button', { name: 'กลับไปรายชื่อ' }).click()
  await expect(row).toBeVisible()
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click()
  await expect(page.getByLabel('PIN')).toHaveValue('')
  await expect(row).toHaveCount(0)
})
