import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Root from './Root'
const teacherPage = /^\/teacher\/?$/.test(window.location.pathname)

if (import.meta.env.PROD && !teacherPage && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root teacherPage={teacherPage} />
  </StrictMode>,
)
