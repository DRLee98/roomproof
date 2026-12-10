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

export function isAfter(a: string | Date, b: string | Date): boolean {
  return new Date(a).getTime() > new Date(b).getTime()
}

/** 체크인 당일 정오(로컬 기준)를 안내 발송 예정 시각으로 계산 */
export function noonOf(iso: string): string {
  const d = new Date(iso)
  d.setHours(12, 0, 0, 0)
  return d.toISOString()
}
