import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import type { Plugin, ViteDevServer } from 'vite'
import { createClient } from '@libsql/client'
import { createQuizHandlers } from './quiz-api.mjs'
import { offlineShell } from './offline-shell.mjs'

function quizApi(url: string, authToken: string | undefined, teacherPin: string): Plugin {
  const handlers = createQuizHandlers(createClient({ url, authToken }), !url.startsWith('libsql:') || Boolean(authToken), teacherPin)

  function install(server: Pick<ViteDevServer, 'middlewares'>) {
    server.middlewares.use('/api/teacher/results', handlers.teacher)
    server.middlewares.use('/api/quiz-attempts', handlers.submit)
    server.middlewares.use('/api/features', handlers.features)
  }

  return { name: 'quiz-api', configureServer: install, configurePreviewServer: install }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'TURSO_')
  const { TEACHER_PIN = '' } = loadEnv(mode, process.cwd(), 'TEACHER_')
  const databaseUrl = env.TURSO_DATABASE_URL || 'libsql://testooad-jjbigone.aws-ap-southeast-1.turso.io'
  return {
    server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/question-seed.mjs', '**/exam-data.mjs', '**/quiz-api.mjs', '**/vite.config.ts', '**/api/**'] } },
    devtools: {
      enabled: true,
      apply: 'serve',
      embeddedVisibility: 'passive',
    },
    plugins: [react(), offlineShell() as Plugin, quizApi(databaseUrl, env.TURSO_AUTH_TOKEN, TEACHER_PIN)],
  }
})
