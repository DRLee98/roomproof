// 객실 QR/NFC가 담는 URL 형식과 해석. QR과 NFC는 같은 URL을 쓰고 source 파라미터만 다르다.
// 형식: https://<host>/scan?room=<roomId>&src=qr|nfc

import type { ScanSource } from '../api/types.ts'

export interface RoomToken {
  roomId: string
  source: ScanSource
}

const ROOM_ID_PATTERN = /^[a-z0-9-]{1,64}$/i

export function buildRoomUrl(origin: string, roomId: string, source: ScanSource): string {
  const url = new URL('/scan', origin)
  url.searchParams.set('room', roomId)
  url.searchParams.set('src', source)
  return url.toString()
}

/** 스캔한 문자열을 해석. 형식이 맞지 않으면 null */
export function parseRoomToken(raw: string): RoomToken | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.pathname !== '/scan') return null

  const roomId = url.searchParams.get('room')
  if (!roomId || !ROOM_ID_PATTERN.test(roomId)) return null

  const source: ScanSource = url.searchParams.get('src') === 'nfc' ? 'nfc' : 'qr'
  return { roomId, source }
}
