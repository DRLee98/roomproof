// 문 앞 QR·NFC가 여는 주소: /scan?room=<roomId>&src=qr|nfc (lib/roomToken.ts).
// 형식을 확인하고 청소자 화면으로 넘긴다. 작업 시작(누가, 어느 객실)은 청소자 화면이 서버에 요청한다.

import { redirect } from 'next/navigation'
import { parseRoomToken } from '../../lib/roomToken.ts'

export default async function ScanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const query = new URLSearchParams()
  for (const key of ['room', 'src']) {
    const value = params[key]
    if (typeof value === 'string') query.set(key, value)
  }
  const token = parseRoomToken(`http://scan.local/scan?${query}`)
  if (!token) redirect('/cleaner?scan=invalid')
  redirect(`/cleaner?room=${encodeURIComponent(token.roomId)}&src=${token.source}`)
}
