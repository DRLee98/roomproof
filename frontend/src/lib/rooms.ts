// 객실 상태에서 두 화면(매니저, 청소자)이 함께 쓰는 사실: 기준 입실, 직전 투숙, 항목별 사진 짝.

import type { ChecklistItem, ChecklistTemplate, CleaningTask, Evidence, Reservation, RoomState } from '../api/types.ts'

const ms = (iso: string) => Date.parse(iso)

/**
 * 화면이 기준으로 삼는 입실: 서버가 정한 기준 예약(arrivalId). 입실 시각이 지난 예약을 계속 볼지, 언제 거둘지는 서버가 정한다.
 * 화면에서 판정이나 시계로 다시 고르지 않는다. 그러면 판정이 거둬지는 순간(예: 입실 지연 객실을 제출) 지난 입실을 잃는다.
 * 화면 시계가 서버의 1분 갱신보다 먼저 입실 시각을 넘기면, 다음 갱신까지 그 예약을 "N분 지남"으로 보여 준다.
 */
export function arrivalOf(state: Pick<RoomState, 'reservations' | 'arrivalId'>): Reservation | undefined {
  return state.arrivalId === undefined ? undefined : state.reservations.find((r) => r.id === state.arrivalId)
}

/** 입실 시각이 지났는지. 남은 분을 0 쪽으로 자르면 첫 1분은 0이라 부호로는 알 수 없다 */
export function isPassed(reservation: Reservation | undefined, now: Date): boolean {
  return reservation !== undefined && ms(reservation.checkIn) <= now.getTime()
}

/** 주어진 예약 바로 앞에 입실한 예약 (직전 투숙) */
export function previousStay(reservations: readonly Reservation[], next: Reservation): Reservation | undefined {
  return reservations.filter((r) => r.id !== next.id && ms(r.checkIn) < ms(next.checkIn)).sort((a, b) => ms(b.checkIn) - ms(a.checkIn))[0]
}

/**
 * 직전 손님이 아직 안 나갔을 수 있는 투숙: 예정 퇴실 시각이 지났는데 실제 퇴실 기록이 없다.
 * 서버의 체크아웃 지연 판정과 같은 기준이지만 다음 입실까지 남은 시간은 보지 않는다. 청소자는 입실이 멀어도 문을 열기 전에 알아야 해서다.
 * 기준 입실이 없으면 지금까지 입실한 마지막 투숙을 본다
 */
export function notCheckedOut(state: Pick<RoomState, 'reservations' | 'arrivalId'>, now: Date): Reservation | undefined {
  const arrival = arrivalOf(state)
  const previous = arrival
    ? previousStay(state.reservations, arrival)
    : state.reservations.filter((r) => ms(r.checkIn) <= now.getTime()).sort((a, b) => ms(b.checkIn) - ms(a.checkIn))[0]
  return previous && !previous.actualCheckOut && ms(previous.checkOut) <= now.getTime() ? previous : undefined
}

/** 지금부터 입실까지 남은 분. 지났으면 0 이하(isPassed로 구분). 서버 판정(지난 분을 내림)과 같은 숫자가 나오게 0 쪽으로 자른다. 입실이 없으면 undefined */
export function minutesUntil(reservation: Reservation | undefined, now: Date): number | undefined {
  return reservation && Math.trunc((ms(reservation.checkIn) - now.getTime()) / 60_000)
}

/**
 * 다시 찍을 항목 id. 재청소 요청을 받은 뒤 다시 시작하기 전(redo)과 다시 시작한 회차 동안만 있고, 없으면 점검표 전체를 찍는다.
 * 서버 판정(CleaningTask.requiredItemIds)과 같은 기준이다
 */
export function redoItemIds(task: CleaningTask): Set<string> | undefined {
  const request = task.redo
  if (!request || request.itemIds.length === 0) return undefined
  const inRound = task.status === 'redo' || (task.scan !== undefined && ms(task.scan.startedAt) >= ms(request.requestedAt))
  return inRound ? new Set(request.itemIds) : undefined
}

export interface PhotoPair {
  item: ChecklistItem
  evidence?: Evidence // 이번 회차에 같은 항목을 여러 번 찍었으면 마지막 사진
  previous?: Evidence // 지난 회차(재청소 전) 마지막 사진
  kept: boolean // 재청소에서 다시 하지 않는 항목. 지난 회차 사진(previous)을 그대로 쓴다
}

/** 이번 회차에 찍을 사진을 다 찍었다. 재청소에서 그대로 쓰는 항목은 찍은 것으로 본다 */
export function photosComplete(pairs: readonly PhotoPair[]): boolean {
  return pairs.length > 0 && pairs.every((p) => p.kept || p.evidence)
}

/** 점검 항목마다 기준 사진과 이번 회차 사진을 짝짓는다. 항목은 작업에 고정된 점검표, 없으면 현재 템플릿 */
export function photoPairs(task: CleaningTask, template?: ChecklistTemplate): PhotoPair[] {
  const items = task.checklist?.items ?? template?.items ?? []
  const redo = redoItemIds(task)
  const last = (list: Evidence[]) => list.sort((a, b) => ms(a.capturedAt) - ms(b.capturedAt)).at(-1)
  return items.map((item) => ({
    item,
    evidence: last(task.evidence.filter((e) => e.current && e.itemId === item.id)),
    previous: last(task.evidence.filter((e) => !e.current && e.itemId === item.id)),
    kept: redo !== undefined && !redo.has(item.id),
  }))
}
