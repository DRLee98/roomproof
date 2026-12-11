// 객실 상태에서 두 화면(매니저, 청소자)이 함께 쓰는 사실: 기준 입실, 직전 투숙, 항목별 사진 짝.

import type { ChecklistItem, ChecklistTemplate, CleaningTask, Evidence, Reservation, RoomState } from '../api/types.ts'

const ms = (iso: string) => Date.parse(iso)

/** now 이후 가장 먼저 입실하는 예약 */
export function nextArrival(reservations: readonly Reservation[], now: Date): Reservation | undefined {
  return reservations.filter((r) => ms(r.checkIn) > now.getTime()).sort((a, b) => ms(a.checkIn) - ms(b.checkIn))[0]
}

/**
 * 화면이 기준으로 삼는 입실. 판정이 가리키는 예약(입실 지연 → 입실 위험 → 안내 미발송 순, 판정은 심각도순)이 있으면 그것,
 * 없으면 지금 이후 첫 입실. 입실 시각이 지난 예약을 계속 볼지, 언제 거둘지는 서버가 정한다.
 * 판정을 따르면 화면 시계가 서버의 1분 판정보다 먼저 입실 시각을 넘겨도 기준 입실이 비지 않는다.
 */
export function arrivalOf(state: Pick<RoomState, 'reservations' | 'findings'>, now: Date): Reservation | undefined {
  const named = state.findings.map((f) => f.params.reservationId).find((id) => id !== undefined)
  return state.reservations.find((r) => r.id === named) ?? nextArrival(state.reservations, now)
}

/** 입실 시각이 지났는지. 남은 분을 0 쪽으로 자르면 첫 1분은 0이라 부호로는 알 수 없다 */
export function isPassed(reservation: Reservation | undefined, now: Date): boolean {
  return reservation !== undefined && ms(reservation.checkIn) <= now.getTime()
}

/** 주어진 예약 바로 앞에 입실한 예약 (직전 투숙) */
export function previousStay(reservations: readonly Reservation[], next: Reservation): Reservation | undefined {
  return reservations.filter((r) => r.id !== next.id && ms(r.checkIn) < ms(next.checkIn)).sort((a, b) => ms(b.checkIn) - ms(a.checkIn))[0]
}

/** 지금부터 입실까지 남은 분. 지났으면 0 이하(isPassed로 구분). 서버 판정(지난 분을 내림)과 같은 숫자가 나오게 0 쪽으로 자른다. 입실이 없으면 undefined */
export function minutesUntil(reservation: Reservation | undefined, now: Date): number | undefined {
  return reservation && Math.trunc((ms(reservation.checkIn) - now.getTime()) / 60_000)
}

export interface PhotoPair {
  item: ChecklistItem
  evidence?: Evidence // 이번 회차에 같은 항목을 여러 번 찍었으면 마지막 사진
  previous?: Evidence // 지난 회차(재청소 전) 마지막 사진
}

/** 점검 항목마다 기준 사진과 이번 회차 사진을 짝짓는다. 항목은 작업에 고정된 점검표, 없으면 현재 템플릿 */
export function photoPairs(task: CleaningTask, template?: ChecklistTemplate): PhotoPair[] {
  const items = task.checklist?.items ?? template?.items ?? []
  const last = (list: Evidence[]) => list.sort((a, b) => ms(a.capturedAt) - ms(b.capturedAt)).at(-1)
  return items.map((item) => ({
    item,
    evidence: last(task.evidence.filter((e) => e.current && e.itemId === item.id)),
    previous: last(task.evidence.filter((e) => !e.current && e.itemId === item.id)),
  }))
}
