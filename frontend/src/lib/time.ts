// 시간 계산 유틸. ISO 문자열과 Date를 다루는 작은 함수들.

const MS_PER_MINUTE = 60_000

export function toMs(iso: string): number {
  return new Date(iso).getTime()
}

/** a에서 b까지 몇 분인지 (b가 늦으면 양수) */
export function minutesBetween(a: string | Date, b: string | Date): number {
  const ms = new Date(b).getTime() - new Date(a).getTime()
  return ms / MS_PER_MINUTE
}

/** iso에 분을 더한 시각 (ISO) */
export function addMinutes(iso: string, minutes: number): string {
  return new Date(toMs(iso) + minutes * MS_PER_MINUTE).toISOString()
}

export function isAfter(a: string | Date, b: string | Date): boolean {
  return new Date(a).getTime() > new Date(b).getTime()
}

/** 한국 표준시(UTC+9). 서머타임이 없어 고정 오프셋으로 충분하다 */
export const KST_OFFSET_MINUTES = 9 * 60

/** 지점 시간대의 "14:30". 실행 환경 시간대와 무관하다. 읽을 수 없는 시각은 '-' */
export function formatClock(iso: string | Date, utcOffsetMinutes: number = KST_OFFSET_MINUTES): string {
  const ms = new Date(iso).getTime()
  if (!Number.isFinite(ms)) return '-'
  const wallClock = new Date(ms + utcOffsetMinutes * MS_PER_MINUTE)
  const hh = String(wallClock.getUTCHours()).padStart(2, '0')
  const mm = String(wallClock.getUTCMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

/**
 * 체크인 당일 정오를 안내 발송 예정 시각으로 계산.
 * 실행 환경의 시간대(서버는 보통 UTC)에 의존하지 않도록 지점 시간대 오프셋을 명시한다.
 */
export function noonOf(iso: string, utcOffsetMinutes: number = KST_OFFSET_MINUTES): string {
  const offsetMs = utcOffsetMinutes * MS_PER_MINUTE
  const wallClock = new Date(toMs(iso) + offsetMs) // 지점 시간대의 날짜를 UTC 필드로 읽기 위한 이동
  const noon = Date.UTC(wallClock.getUTCFullYear(), wallClock.getUTCMonth(), wallClock.getUTCDate(), 12)
  return new Date(noon - offsetMs).toISOString()
}
