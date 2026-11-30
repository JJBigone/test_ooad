import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import Teacher from './Teacher.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/^\/teacher\/?$/.test(window.location.pathname) ? <Teacher /> : <App />}
  </StrictMode>,
)
