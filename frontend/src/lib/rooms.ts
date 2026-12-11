// 객실 상태에서 두 화면(매니저, 청소자)이 함께 쓰는 사실: 다음 입실, 직전 투숙, 항목별 사진 짝.

import type { ChecklistItem, ChecklistTemplate, CleaningTask, Evidence, Reservation } from '../api/types.ts'

const ms = (iso: string) => Date.parse(iso)

/** now 이후 가장 먼저 입실하는 예약 */
export function nextArrival(reservations: readonly Reservation[], now: Date): Reservation | undefined {
  return reservations.filter((r) => ms(r.checkIn) > now.getTime()).sort((a, b) => ms(a.checkIn) - ms(b.checkIn))[0]
}

/** 주어진 예약 바로 앞에 입실한 예약 (직전 투숙) */
export function previousStay(reservations: readonly Reservation[], next: Reservation): Reservation | undefined {
  return reservations.filter((r) => r.id !== next.id && ms(r.checkIn) < ms(next.checkIn)).sort((a, b) => ms(b.checkIn) - ms(a.checkIn))[0]
}

/** 지금부터 입실까지 남은 분(내림). 입실이 없으면 undefined */
export function minutesUntil(reservation: Reservation | undefined, now: Date): number | undefined {
  return reservation && Math.floor((ms(reservation.checkIn) - now.getTime()) / 60_000)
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
