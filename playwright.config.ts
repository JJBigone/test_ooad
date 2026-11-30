import { defineConfig, devices } from '@playwright/test'
const databaseUrl = process.env.OOAD_TEST_DATABASE_URL
if (!databaseUrl?.startsWith('file:')) throw new Error('Start the tests with npm run test:e2e.')
const baseURL = 'http://127.0.0.1:5193'

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  workers: 2,
  metadata: { databaseUrl },
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chrome',
      workers: 1,
      use: { ...devices['Desktop Chrome'], channel: 'chrome', headless: false, launchOptions: { slowMo: 80 } },
    },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5193 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
    stdout: 'pipe',
    env: { TURSO_DATABASE_URL: databaseUrl, TURSO_AUTH_TOKEN: '', TEACHER_PIN: '8426' },
  },
})
