// 청소자 화면의 데이터: 내 객실(할 일 먼저)과 다른 객실(입실 가까운 순). 다른 객실을 보여 주는 이유는
// 내 일을 끝낸 사람이 입실이 급한 객실을 알아보고 도울 수 있게 하기 위해서다.
// React 없이 순수 함수로 두어 node:test로 정렬을 확인한다.

import type { ChecklistTemplate, Reservation, RoomState, TaskStatus, Worker } from '../../api/types.ts'
import { minutesUntil, nextArrival, photoPairs } from '../../lib/rooms.ts'

export interface CleanerRow {
  state: RoomState
  worker?: Worker // 담당자
  mine: boolean
  arrival?: Reservation
  minutesToArrival?: number
  photos?: { done: number; total: number } // 이번 회차에 찍은 항목 수 / 점검 항목 수. 다시 시작하기 전 재청소 객실은 없음
}

export interface CleanerBoard {
  mine: CleanerRow[] // 하는 중 → 할 일(입실 가까운 순) → 끝낸 것
  others: CleanerRow[] // 입실 가까운 순, 입실 없는 객실은 뒤에 호실순
  next?: CleanerRow // 지금 할 객실: 하는 중이면 그것, 아니면 입실이 가장 가까운 할 일
  left: number // 아직 안 끝낸 내 객실 수
}

/** 청소자가 손을 대야 하는 상태 */
export const TODO_STATUSES: readonly TaskStatus[] = ['in_progress', 'redo', 'assigned']

const STAGE: Record<TaskStatus, number> = { in_progress: 0, redo: 1, assigned: 1, submitted: 2, approved: 2 }
const LAST = Number.POSITIVE_INFINITY

const byName = (a: CleanerRow, b: CleanerRow) => a.state.room.name.localeCompare(b.state.room.name, 'ko', { numeric: true })
const byArrival = (a: CleanerRow, b: CleanerRow) => (a.minutesToArrival ?? LAST) - (b.minutesToArrival ?? LAST) || byName(a, b)

export function cleanerBoard(input: { now: Date; rooms: RoomState[]; workers: Worker[]; templates: ChecklistTemplate[]; workerId: string }): CleanerBoard {
  const rows = input.rooms.map((state): CleanerRow => {
    const { task, room } = state
    const arrival = nextArrival(state.reservations, input.now)
    const pairs = task && photoPairs(task, input.templates.find((t) => t.roomType === room.type))
    return {
      state,
      worker: task && input.workers.find((w) => w.id === task.workerId),
      mine: task?.workerId === input.workerId,
      arrival,
      minutesToArrival: minutesUntil(arrival, input.now),
      photos: pairs && task.status !== 'redo' ? { done: pairs.filter((p) => p.evidence).length, total: pairs.length } : undefined,
    }
  })
  const mine = rows.filter((r) => r.mine).sort((a, b) => STAGE[a.state.task!.status] - STAGE[b.state.task!.status] || byArrival(a, b))
  const others = rows.filter((r) => !r.mine).sort(byArrival)
  const todo = mine.filter((r) => TODO_STATUSES.includes(r.state.task!.status))
  return { mine, others, next: todo[0], left: todo.length }
}
