import { lazy, Suspense } from 'react'
import App from './App'

const Teacher = lazy(() => import('./Teacher'))

export default function Root({ teacherPage }: { teacherPage: boolean }) {
  return teacherPage
    ? <Suspense fallback={<main className="shell" role="status">กำลังโหลดหน้าอาจารย์…</main>}><Teacher /></Suspense>
    : <App />
}
