import { createQuizHandlers } from '../quiz-api.ts'

const { submit } = createQuizHandlers(
  process.env.TURSO_DATABASE_URL || 'libsql://testooad-jjbigone.aws-ap-southeast-1.turso.io',
  process.env.TURSO_AUTH_TOKEN,
  '',
)

export default submit
