import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const directory = await mkdtemp(join(tmpdir(), 'ooad-playwright-'))
const databaseUrl = pathToFileURL(join(directory, 'quiz.db')).href
const cli = fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url))
const args = process.argv.slice(2)
if (!args.some((arg) => arg === '--project' || arg.startsWith('--project='))) args.unshift('--project=chrome')

try {
  const child = spawn(process.execPath, [cli, 'test', ...args], {
    stdio: 'inherit',
    env: { ...process.env, OOAD_TEST_DATABASE_URL: databaseUrl },
  })
  process.exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => resolve(code ?? 1))
  })
} finally {
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

