import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { quizApi } from './quiz-api.ts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'TURSO_')
  const { TEACHER_PIN = '' } = loadEnv(mode, process.cwd(), 'TEACHER_')
  const databaseUrl = env.TURSO_DATABASE_URL || 'libsql://testooad-jjbigone.aws-ap-southeast-1.turso.io'
  return {
    devtools: {
      enabled: true,
      apply: 'serve',
      embeddedVisibility: 'passive',
    },
    plugins: [react(), quizApi(databaseUrl, env.TURSO_AUTH_TOKEN, TEACHER_PIN)],
  }
})

