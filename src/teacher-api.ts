export type TeacherRequest = <T>(url: string, init?: RequestInit) => Promise<T>

export function teacherRequest(pin: string): TeacherRequest {
  return async <T>(url: string, init?: RequestInit) => {
    const response = await fetch(url, {
      ...init,
      headers: { Authorization: `PIN ${pin}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 401) throw new Error('PIN ไม่ถูกต้อง')
    if (response.status === 429) throw new Error('ลองหลายครั้งเกินไป กรุณารอ 1 นาทีแล้วลองใหม่')
    if (response.status === 400) throw new Error('กรุณาตรวจสอบข้อมูลที่กรอก')
    if (!response.ok) throw new Error('ทำรายการไม่สำเร็จ กรุณาลองใหม่')
    return await response.json() as T
  }
}
