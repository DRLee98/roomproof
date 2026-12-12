// REST 호출. 같은 출처의 /api로 부르고, Next가 백엔드로 넘긴다(next.config.ts rewrites).
// 쓰기 요청은 바뀐 객실 이벤트를 돌려준다. 화면은 그것을 웹소켓 이벤트와 같은 길로 적용한다.

import type { BoardEvent, CaptureVia, RedoReason, ScanSource } from './types.ts'

/** 응답이 이보다 늦으면 포기한다. 멈춘 요청이 "보내는 중"과 사진 올리기 줄을 붙잡지 않게 */
export const REQUEST_TIMEOUT_MS = 15_000
export const UPLOAD_TIMEOUT_MS = 60_000 // 느린 모바일 망에서 사진 한 장

/** 서버가 거절했거나(코드 있음) 연결이 안 됐거나(code='network') 너무 늦었다(code='timeout') */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function request<T>(path: string, init?: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs), ...init })
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
    throw new ApiError(0, timedOut ? 'timeout' : 'network', error instanceof Error ? error.message : String(error))
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { code?: string; detail?: string }
    throw new ApiError(res.status, body.code ?? `http-${res.status}`, body.detail ?? res.statusText)
  }
  return (await res.json()) as T
}

function post<T>(path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

export const api = {
  /** 문 앞 QR·NFC: 객실의 현재 작업을 시작한다 */
  scan: (roomId: string, workerId: string, source: ScanSource) => post<BoardEvent>(`/api/rooms/${encodeURIComponent(roomId)}/scan`, { workerId, source }),

  addPhoto: (taskId: string, workerId: string, itemId: string, capturedVia: CaptureVia, photo: Blob) => {
    const form = new FormData()
    form.set('workerId', workerId)
    form.set('itemId', itemId)
    form.set('capturedVia', capturedVia)
    form.set('photo', photo)
    return request<BoardEvent>(`/api/tasks/${encodeURIComponent(taskId)}/evidence`, { method: 'POST', body: form }, UPLOAD_TIMEOUT_MS)
  },

  submit: (taskId: string, workerId: string) => post<BoardEvent>(`/api/tasks/${encodeURIComponent(taskId)}/submit`, { workerId }),

  approve: (taskId: string) => post<BoardEvent>(`/api/tasks/${encodeURIComponent(taskId)}/approve`),

  /** 출입 안내를 앱 밖(문자·메신저)으로 보냈다고 남긴다. 이미 남아 있으면 처음 시각을 지킨다 */
  markGuideSent: (reservationId: string) => post<BoardEvent>(`/api/reservations/${encodeURIComponent(reservationId)}/guide-sent`),

  redo: (taskId: string, reason: RedoReason, itemIds: string[], note?: string) =>
    post<BoardEvent>(`/api/tasks/${encodeURIComponent(taskId)}/redo`, { reason, note, itemIds }),

  resetDemo: () => post<BoardEvent>('/api/demo/reset'),
}
