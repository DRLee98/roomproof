// 매니저 "오늘 입실 관제" 화면의 데이터: 서버가 계산한 판정으로 손댈 객실 → 입실 예정 → 나머지 순으로 묶는다.
// React 없이 순수 함수로 두어 node:test로 정렬과 묶음을 확인한다.

import type { ChecklistTemplate, CleaningTask, Finding, Reservation, Room, RoomState, Severity, Worker } from '../../api/types.ts'
import { arrivalOf, isPassed, minutesUntil, previousStay } from '../../lib/rooms.ts'

export { photoPairs, type PhotoPair } from '../../lib/rooms.ts'

/** 이 시간 안에 입실하면 "입실 예정"에 넣는다. 자정을 넘는 시연에서도 같은 장면이 나오게 달력 날짜 대신 시간 폭을 쓴다 */
export const ARRIVAL_HORIZON_MINUTES = 24 * 60

const SEVERITY_RANK: Record<Severity, number> = { risk: 0, warn: 1, info: 2 }

export interface BoardInput {
  now: Date
  rooms: RoomState[]
  templates: ChecklistTemplate[]
  workers: Worker[]
}

export interface BoardRow {
  room: Room
  task?: CleaningTask
  worker?: Worker
  template?: ChecklistTemplate
  reservations: Reservation[] // 이 객실의 예약, 입실 시각순
  arrival?: Reservation // 기준 입실: 판정이 가리키는 예약(입실 지연이면 이미 지남), 없으면 지금 이후 첫 입실
  passed: boolean // 기준 입실 시각이 지났음
  previous?: Reservation // 그 입실 직전 투숙
  minutesToArrival?: number // 입실이 지났으면 0 이하
  findings: Finding[] // 심각도순
  severity?: Severity // 가장 높은 심각도
  needsReview: boolean // 제출됐고 매니저 결정을 기다림
}

export interface Board {
  attention: BoardRow[] // 예외가 있는 객실: 심각도 → 입실 시각 → 호실
  arriving: BoardRow[] // 예외 없이 시간 폭 안에 입실: 입실 시각순
  quiet: BoardRow[] // 그 밖: 호실순
  counts: { attention: number; risk: number; warn: number; info: number; review: number; arriving: number }
}

const ms = (iso: string) => Date.parse(iso)
const LAST = Number.POSITIVE_INFINITY

const byRoomName = (a: BoardRow, b: BoardRow) => a.room.name.localeCompare(b.room.name, 'ko', { numeric: true })
const byArrival = (a: BoardRow, b: BoardRow) => (a.arrival ? ms(a.arrival.checkIn) : LAST) - (b.arrival ? ms(b.arrival.checkIn) : LAST) || byRoomName(a, b)

export function buildRow(input: BoardInput, state: RoomState): BoardRow {
  const { now } = input
  const { room, task, findings } = state
  const reservations = [...state.reservations].sort((a, b) => ms(a.checkIn) - ms(b.checkIn))
  const arrival = arrivalOf({ reservations, findings }, now)
  return {
    room,
    task,
    worker: task && input.workers.find((w) => w.id === task.workerId),
    template: input.templates.find((t) => t.roomType === room.type),
    reservations,
    arrival,
    previous: arrival && previousStay(reservations, arrival),
    passed: isPassed(arrival, now),
    minutesToArrival: minutesUntil(arrival, now),
    findings,
    severity: findings[0]?.severity,
    needsReview: task?.status === 'submitted',
  }
}

export function buildBoard(input: BoardInput): Board {
  const rows = input.rooms.map((state) => buildRow(input, state))
  const attention = rows
    .filter((r) => r.findings.length > 0)
    .sort((a, b) => SEVERITY_RANK[a.severity!] - SEVERITY_RANK[b.severity!] || byArrival(a, b))
  const calm = rows.filter((r) => r.findings.length === 0)
  const soon = (r: BoardRow) => r.minutesToArrival !== undefined && r.minutesToArrival <= ARRIVAL_HORIZON_MINUTES
  const arriving = calm.filter(soon).sort(byArrival)
  const quiet = calm.filter((r) => !soon(r)).sort(byRoomName)
  return {
    attention,
    arriving,
    quiet,
    counts: {
      attention: attention.length,
      risk: attention.filter((r) => r.severity === 'risk').length,
      warn: attention.filter((r) => r.severity === 'warn').length,
      info: attention.filter((r) => r.severity === 'info').length,
      review: rows.filter((r) => r.needsReview).length,
      arriving: rows.filter(soon).length,
    },
  }
}

export interface TaskSummary {
  minutes?: number // 제출 전이면 없음
  baseline: number
}

export function summarizeTask(task: CleaningTask, room: Room, baselineMinutes: Record<Room['type'], number>): TaskSummary {
  const { scan } = task
  return {
    ...(scan?.endedAt && { minutes: Math.round((ms(scan.endedAt) - ms(scan.startedAt)) / 60_000) }),
    baseline: baselineMinutes[room.type],
  }
}
