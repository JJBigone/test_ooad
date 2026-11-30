import { createClient } from '@libsql/client/web';
import { createQuizHandlers } from '../../quiz-api.mjs';
const url = process.env.TURSO_DATABASE_URL || 'libsql://testooad-jjbigone.aws-ap-southeast-1.turso.io';
const authToken = process.env.TURSO_AUTH_TOKEN;
const { teacher } = createQuizHandlers(createClient({ url, authToken }), Boolean(authToken), process.env.TEACHER_PIN ?? '');
export default teacher;
