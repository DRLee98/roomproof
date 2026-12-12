// 실시간 보드 상태: 전체 상태(snapshot) 위에 객실 이벤트를 번호(seq) 순서대로 얹는다.
// React 없이 순수 함수로 두어 node:test로 순서 처리를 확인한다.
//
// 서버는 번호를 매기는 일과 상태를 읽는 일을 한 잠금 안에서 한다. 그래서
// - 전체 상태의 seq 이하 이벤트는 이미 전체 상태에 들어 있다 → 버린다
// - 객실마다 받은 것보다 번호가 작은 이벤트는 낡은 상태다 → 버린다
// 쓰기 응답과 같은 이벤트가 웹소켓으로 다시 와도 번호가 같아 한 번만 적용된다.

import type { BoardEvent, BoardSnapshot, RoomState } from '../api/types.ts'

export interface LiveBoard {
  snapshot: BoardSnapshot // 작업자, 점검표, 기준 시간 같은 고정 정보
  rooms: Record<string, RoomState>
  roomSeq: Record<string, number> // 객실마다 마지막으로 적용한 번호
  changedAt: Record<string, number> // 전체 상태 뒤에 눈에 띄게 바뀐 객실과 그 번호 (화면에서 잠깐 강조)
  clockOffsetMs: number // 서버 시각 - 이 기기 시각. 남은 시간 계산을 서버 시계에 맞춘다
}

export type ApplyResult = { kind: 'applied'; board: LiveBoard } | { kind: 'ignored' } | { kind: 'reload' }

export function fromSnapshot(snapshot: BoardSnapshot, receivedAtMs: number): LiveBoard {
  const rooms: Record<string, RoomState> = {}
  const roomSeq: Record<string, number> = {}
  for (const state of snapshot.rooms) {
    rooms[state.room.id] = state
    roomSeq[state.room.id] = snapshot.seq
  }
  return { snapshot, rooms, roomSeq, changedAt: {}, clockOffsetMs: Date.parse(snapshot.serverTime) - receivedAtMs }
}

// reminder: 안내 미발송 경보가 1시간마다 올리는 알림 번호. 바뀌면 줄을 다시 강조해 매니저가 놓치지 않게 한다
const findingKinds = (state: RoomState) => state.findings.map((f) => `${f.ruleId}:${f.severity}:${f.reasonKey}:${f.params.reminder ?? ''}`).join()

/**
 * 사람이 알아챌 만한 변화인가: 작업(상태, 사진, 결정), 예약, 판정 종류가 바뀌었을 때, 그리고 안내 미발송의 매시간 다시 알림.
 * 서버는 1분마다 "입실까지 N분" 같은 숫자만 바뀐 판정도 보내는데, 그때마다 줄이 깜빡이면 진짜 변화가 묻힌다.
 */
export function isNotable(before: RoomState | undefined, after: RoomState): boolean {
  if (!before) return true
  return (
    before.task?.id !== after.task?.id ||
    before.task?.version !== after.task?.version ||
    JSON.stringify(before.reservations) !== JSON.stringify(after.reservations) ||
    findingKinds(before) !== findingKinds(after)
  )
}

export function applyEvent(board: LiveBoard, event: BoardEvent): ApplyResult {
  if (event.type === 'reset') return event.seq > board.snapshot.seq ? { kind: 'reload' } : { kind: 'ignored' }
  const id = event.room.room.id
  if (event.seq <= (board.roomSeq[id] ?? board.snapshot.seq)) return { kind: 'ignored' }
  return {
    kind: 'applied',
    board: {
      ...board,
      rooms: { ...board.rooms, [id]: event.room },
      roomSeq: { ...board.roomSeq, [id]: event.seq },
      changedAt: isNotable(board.rooms[id], event.room) ? { ...board.changedAt, [id]: event.seq } : board.changedAt,
    },
  }
}

/** 전체 상태를 받기 전에 온 이벤트들을 차례로 얹는다. 도중에 reset이 있으면 전체 상태를 다시 받아야 한다 */
export function applyBuffered(board: LiveBoard, events: readonly BoardEvent[]): LiveBoard | 'reload' {
  let next = board
  for (const event of events) {
    const result = applyEvent(next, event)
    if (result.kind === 'reload') return 'reload'
    if (result.kind === 'applied') next = result.board
  }
  return next
}

/** 서버 시계에 맞춘 지금 */
export function serverNow(board: LiveBoard, localNowMs: number = Date.now()): Date {
  return new Date(localNowMs + board.clockOffsetMs)
}
