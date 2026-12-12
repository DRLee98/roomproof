// 실시간 보드의 순서 처리: 전체 상태 위에 객실 이벤트를 번호(seq) 순서로 얹는다.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { BoardEvent, RoomState, TaskStatus } from '../src/api/types.ts'
import { applyBuffered, applyEvent, fromSnapshot, serverNow, type LiveBoard } from '../src/live/boardState.ts'
import { NOW, finding, roomState, snapshot, task } from './fixtures.ts'

const LOCAL = NOW.getTime() - 5_000 // 이 기기 시계가 5초 늦다
const base = () => fromSnapshot(snapshot([roomState('301'), roomState('302')], 100), LOCAL)
const withStatus = (name: string, status: TaskStatus): RoomState => roomState(name, { task: task({ id: `t-${name}`, status }) })
const roomEvent = (seq: number, room: RoomState): BoardEvent => ({ type: 'room', seq, room })

function applied(board: LiveBoard, event: BoardEvent): LiveBoard {
  const result = applyEvent(board, event)
  assert.equal(result.kind, 'applied')
  return (result as { board: LiveBoard }).board
}

describe('fromSnapshot', () => {
  it('객실을 id로 펼치고, 모든 객실의 번호를 전체 상태 번호로 둔다', () => {
    const b = base()
    assert.deepEqual(Object.keys(b.rooms), ['r-301', 'r-302'])
    assert.deepEqual(b.roomSeq, { 'r-301': 100, 'r-302': 100 })
    assert.deepEqual(b.changedAt, {})
  })
  it('서버 시계와의 차이를 기억해 남은 시간을 서버 기준으로 계산한다', () => {
    const b = base()
    assert.equal(b.clockOffsetMs, 5_000)
    assert.equal(serverNow(b, LOCAL + 60_000).toISOString(), new Date(NOW.getTime() + 60_000).toISOString())
  })
})

describe('applyEvent', () => {
  it('새 번호의 객실 이벤트는 그 객실만 바꾸고, 바뀐 객실로 표시한다', () => {
    const before = base()
    const after = applied(before, roomEvent(101, withStatus('301', 'submitted')))
    assert.equal(after.rooms['r-301'].task?.status, 'submitted')
    assert.equal(after.rooms['r-302'], before.rooms['r-302']) // 다른 객실은 같은 객체 그대로
    assert.deepEqual(after.changedAt, { 'r-301': 101 })
    assert.equal(before.rooms['r-301'].task, undefined) // 원본은 그대로
  })
  it('전체 상태 번호 이하의 이벤트는 이미 반영된 것이라 버린다', () => {
    assert.deepEqual(applyEvent(base(), roomEvent(100, withStatus('301', 'submitted'))), { kind: 'ignored' })
    assert.deepEqual(applyEvent(base(), roomEvent(99, withStatus('301', 'submitted'))), { kind: 'ignored' })
  })
  it('늦게 도착한 낡은 이벤트는 새 상태를 덮지 않는다', () => {
    const b = applied(base(), roomEvent(105, withStatus('301', 'approved')))
    assert.deepEqual(applyEvent(b, roomEvent(103, withStatus('301', 'submitted'))), { kind: 'ignored' })
  })
  it('쓰기 응답과 같은 이벤트가 웹소켓으로 다시 와도 한 번만 적용된다', () => {
    const event = roomEvent(101, withStatus('301', 'approved'))
    const b = applied(base(), event)
    assert.deepEqual(applyEvent(b, event), { kind: 'ignored' })
  })
  it('번호는 객실마다 따진다: 다른 객실의 더 큰 번호가 이 객실 이벤트를 막지 않는다', () => {
    const b = applied(base(), roomEvent(110, withStatus('302', 'in_progress')))
    assert.equal(applied(b, roomEvent(104, withStatus('301', 'submitted'))).rooms['r-301'].task?.status, 'submitted')
  })
  it('남은 분 같은 숫자만 바뀐 판정은 적용하되 강조하지 않는다. 판정 종류가 바뀌면 강조한다', () => {
    const risk = (minutes: number) => roomState('301', { findings: [finding({ params: { minutes } })] })
    const b1 = applied(fromSnapshot(snapshot([risk(45)], 100), LOCAL), roomEvent(101, risk(44)))
    assert.equal(b1.rooms['r-301'].findings[0].params.minutes, 44)
    assert.deepEqual(b1.changedAt, {})
    const b2 = applied(b1, roomEvent(102, roomState('301', { findings: [finding({ ruleId: 'too-fast', severity: 'warn', reasonKey: 'finding.tooFast' })] })))
    assert.deepEqual(b2.changedAt, { 'r-301': 102 })
  })
  it('안내 미발송은 분만 바뀌면 조용하고, 1시간마다 오르는 알림 번호가 바뀌면 다시 강조한다', () => {
    const guide = (overdueMinutes: number) =>
      roomState('304', { findings: [finding({ ruleId: 'guide-not-sent', reasonKey: 'finding.guideNotSent', params: { overdueMinutes, reminder: Math.floor(overdueMinutes / 60) } })] })
    const b1 = applied(fromSnapshot(snapshot([guide(58)], 100), LOCAL), roomEvent(101, guide(59)))
    assert.deepEqual(b1.changedAt, {})
    const b2 = applied(b1, roomEvent(102, guide(60)))
    assert.deepEqual(b2.changedAt, { 'r-304': 102 })
  })
  it('작업 버전이 바뀌면(사진 추가, 제출, 결정) 강조한다', () => {
    const v = (version: number) => roomState('301', { task: task({ id: 't-301', status: 'in_progress', version }) })
    const b = applied(fromSnapshot(snapshot([v(1)], 100), LOCAL), roomEvent(101, v(2)))
    assert.deepEqual(b.changedAt, { 'r-301': 101 })
  })
  it('전체 상태에 없던 객실도 받아들인다', () => {
    assert.ok(applied(base(), roomEvent(101, roomState('999'))).rooms['r-999'])
  })
  it('초기화(reset) 이벤트는 새 번호면 전체 상태를 다시 받으라고 한다', () => {
    assert.deepEqual(applyEvent(base(), { type: 'reset', seq: 120 }), { kind: 'reload' })
    assert.deepEqual(applyEvent(base(), { type: 'reset', seq: 90 }), { kind: 'ignored' })
  })
})

describe('applyBuffered', () => {
  it('전체 상태 전에 모인 이벤트 중 그 뒤의 것만 순서대로 얹는다', () => {
    const b = applyBuffered(base(), [roomEvent(99, withStatus('301', 'assigned')), roomEvent(101, withStatus('301', 'in_progress')), roomEvent(102, withStatus('301', 'submitted'))])
    assert.notEqual(b, 'reload')
    assert.equal((b as LiveBoard).rooms['r-301'].task?.status, 'submitted')
    assert.equal((b as LiveBoard).roomSeq['r-301'], 102)
  })
  it('모인 이벤트가 없으면 그대로', () => {
    const b = base()
    assert.equal(applyBuffered(b, []), b)
  })
  it('중간에 새 초기화가 있으면 다시 받아야 한다', () => {
    assert.equal(applyBuffered(base(), [roomEvent(101, withStatus('301', 'submitted')), { type: 'reset', seq: 102 }]), 'reload')
  })
})
