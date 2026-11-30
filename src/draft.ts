import { useEffect, useState } from 'react'

export type Student = { fullName: string; studentId: string; level: string; group: string; rollNumber: string }
export type Exam = {
  version: string
  units: { title: string; questions: { id: string; prompt: string; options: string[]; points: number; symbols: boolean }[] }[]
}
export type Draft = {
  id: string; exam: Exam; student: Student; answers: Record<string, number>; step: number; revision: number; savedAt: number
}
const storageKey = 'ooad.active-draft.v1'
export const draftTimestamp = () => Date.now()

export function readDraft(): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    return draft?.id && draft.exam?.version && draft.student && draft.answers ? draft : null
  } catch { return null }
}

export function writeDraft(draft: Draft) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(draft))
    return true
  } catch { return false }
}

export function clearDraft(id: string) {
  try {
    if (readDraft()?.id === id) localStorage.removeItem(storageKey)
  } catch { /* the successful submission remains available on the server */ }
}

export function useDraftSync(draft: Draft | null, localSaved: boolean) {
  const [connection, setConnection] = useState(navigator.onLine)
  const [synced, setSynced] = useState('')
  const [failed, setFailed] = useState('')
  const key = draft ? `${draft.id}:${draft.revision}` : ''
  useEffect(() => {
    const update = () => setConnection(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  useEffect(() => {
    if (!draft || !connection || key === synced || Object.values(draft.student).some((value) => !value.trim()) ||
      !/^[0-9๐-๙]+$/.test(draft.student.rollNumber.trim())) return
    const controller = new AbortController()
    async function sync(current: Draft) {
      try {
        const response = await fetch('/api/features?action=draft', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: current.id, version: current.exam.version, student: current.student,
            answers: current.answers, step: current.step, revision: current.revision }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        })
        if (!response.ok) throw new Error('Draft not saved')
        if (!controller.signal.aborted) { setSynced(key); setFailed('') }
      } catch {
        if (controller.signal.aborted) return
        setFailed(key)
        retry = window.setTimeout(() => void sync(current), 5000)
      }
    }
    let retry = window.setTimeout(() => void sync(draft), 300)
    return () => { controller.abort(); window.clearTimeout(retry) }
  }, [connection, draft, key, synced])

  if (!draft) return ''
  if (!connection || failed === key) return localSaved ? 'บันทึกบนเครื่องแล้ว · รอการเชื่อมต่อ' : 'รอการเชื่อมต่อ · บันทึกบนเครื่องไม่ได้'
  if (synced === key) return 'บันทึกแล้ว'
  return localSaved ? 'บันทึกบนเครื่องแล้ว · กำลังซิงก์' : 'กำลังซิงก์ · บันทึกบนเครื่องไม่ได้'
}
