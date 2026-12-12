// 청소자 화면의 데이터: 내 객실(할 일 먼저)과 다른 객실(입실 가까운 순). 다른 객실을 보여 주는 이유는
// 내 일을 끝낸 사람이 입실이 급한 객실을 알아보고 매니저에게 도울 수 있다고 알리게 하기 위해서다(담당은 바꿀 수 없다).
// React 없이 순수 함수로 두어 node:test로 정렬을 확인한다.

import type { BoardSnapshot, ChecklistTemplate, Locale, Reservation, RoomState, TaskStatus, Worker } from '../../api/types.ts'
import { t } from '../../i18n/index.ts'
import { arrivalOf, isPassed, minutesUntil, notCheckedOut, photoPairs, photosComplete, type PhotoPair } from '../../lib/rooms.ts'
import { formatClock } from '../../lib/time.ts'

export interface CleanerRow {
  state: RoomState
  worker?: Worker // 담당자
  mine: boolean
  arrival?: Reservation // 기준 입실: 서버가 정한 기준 예약 (입실 준비 전이면 이미 지난 입실)
  passed: boolean // 기준 입실 시각이 지났음
  minutesToArrival?: number // 지났으면 0 이하라 가장 앞에 선다
  photos?: { done: number; total: number } // 이번 회차에 찍은 항목 수 / 점검 항목 수. 다시 시작하기 전 재청소 객실은 없음
  notCheckedOut?: Reservation // 시작 전 객실인데 직전 손님 퇴실 기록이 없음 (예정 퇴실은 지남). 들어가기 전에 확인해야 한다
}

export interface CleanerBoard {
  mine: CleanerRow[] // 손님이 이미 기다리는 할 일 → 하는 중 → 할 일(입실 가까운 순) → 직전 손님이 안 나간 할 일 → 끝낸 것
  others: CleanerRow[] // 입실 가까운 순, 입실 없는 객실은 뒤에 호실순
  next?: CleanerRow // 지금 할 객실: 손님이 이미 기다리는 할 일, 없으면 하는 중인 객실, 아니면 입실이 가장 가까운 할 일. 직전 손님이 안 나간 객실은 그것밖에 없을 때만
  left: number // 아직 안 끝낸 내 객실 수
}

/** 청소자가 손을 대야 하는 상태 */
export const TODO_STATUSES: readonly TaskStatus[] = ['in_progress', 'redo', 'assigned']

const STAGE: Record<TaskStatus, number> = { in_progress: 0, redo: 1, assigned: 1, submitted: 2, approved: 2 }
const WAITING = -1 // 입실 시각이 지난 할 일. 하던 객실을 끝내는 것보다 급하다
const HELD = 1.5 // 직전 손님이 안 나간 할 일. 들어갈 수 없으니 다른 할 일 뒤, 끝낸 것 앞

/**
 * 내 객실 순서. 보통은 하던 객실을 먼저 끝내게 하지만, 손님이 이미 기다리는 할 일은 그보다 앞에 둔다.
 * 그러지 않으면 여유 있는 객실을 청소하는 동안 앱이 늦은 객실을 "지금 할 객실"로 알려 주지 않는다.
 * 직전 손님이 안 나간 객실은 입실이 지났어도 뒤로 미룬다. 앱이 손님이 있는 방으로 먼저 보내면 안 된다
 */
const rank = (r: CleanerRow) => {
  const status = r.state.task!.status
  if (r.notCheckedOut) return HELD
  return TODO_STATUSES.includes(status) && r.passed ? WAITING : STAGE[status]
}
const LAST = Number.POSITIVE_INFINITY

const byName = (a: CleanerRow, b: CleanerRow) => a.state.room.name.localeCompare(b.state.room.name, 'ko', { numeric: true })
const byArrival = (a: CleanerRow, b: CleanerRow) => (a.minutesToArrival ?? LAST) - (b.minutesToArrival ?? LAST) || byName(a, b)

export function cleanerBoard(input: { now: Date; rooms: RoomState[]; workers: Worker[]; templates: ChecklistTemplate[]; workerId: string }): CleanerBoard {
  const rows = input.rooms.map((state): CleanerRow => {
    const { task, room } = state
    const arrival = arrivalOf(state)
    const pairs = task && photoPairs(task, input.templates.find((t) => t.roomType === room.type))
    return {
      state,
      worker: task && input.workers.find((w) => w.id === task.workerId),
      mine: task?.workerId === input.workerId,
      arrival,
      passed: isPassed(arrival, input.now),
      minutesToArrival: minutesUntil(arrival, input.now),
      photos: pairs && task.status !== 'redo' ? photoProgress(pairs) : undefined,
      notCheckedOut: task?.status === 'assigned' ? notCheckedOut(state, input.now) : undefined,
    }
  })
  const mine = rows.filter((r) => r.mine).sort((a, b) => rank(a) - rank(b) || byArrival(a, b))
  const others = rows.filter((r) => !r.mine).sort(byArrival)
  const todo = mine.filter((r) => TODO_STATUSES.includes(r.state.task!.status))
  return { mine, others, next: todo[0], left: todo.length }
}

/** 이번 회차에 찍어야 할 항목 중 찍은 수. 일부만 다시 하는 재청소면 그 항목만 센다 */
export function photoProgress(pairs: readonly PhotoPair[]): { done: number; total: number } {
  const todo = pairs.filter((p) => !p.kept)
  return { done: todo.filter((p) => p.evidence).length, total: todo.length }
}

/**
 * 사진은 다 찍었는데 아직 안 보낸 내 객실(지금 여는 객실 말고). 다른 객실을 시작하기 전에 한 번 묻는다.
 * 보내지 않으면 매니저 목록에는 "아직 청소 제출 없음"으로만 남아 입실이 늦어진다(인물 테스트 M4)
 */
export function unsentRoom(snapshot: Pick<BoardSnapshot, 'rooms' | 'templates'>, workerId: string, exceptRoomId: string): RoomState | undefined {
  return snapshot.rooms.find(({ room, task }) => {
    if (!task || task.workerId !== workerId || room.id === exceptRoomId || task.status !== 'in_progress') return false
    return photosComplete(photoPairs(task, snapshot.templates.find((tpl) => tpl.roomType === room.type)))
  })
}

/** 입실 안내 문구: "14:20 입실까지 30분", 지났으면 "14:20 입실 · 20분 지남" */
export function checkInText(L: Locale, arrival: Reservation | undefined, minutes: number | undefined, passed: boolean): string {
  if (!arrival || minutes === undefined) return t(L, 'worker.noCheckIn')
  const time = formatClock(arrival.checkIn)
  return passed ? t(L, 'worker.checkInPassed', { time, minutes: Math.abs(minutes) }) : t(L, 'worker.checkInIn', { time, minutes })
}
