// 매니저 "오늘 입실 관제" 묶음과 정렬, 사진 짝짓기 테스트. 판정은 서버가 준 것을 그대로 쓴다.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildBoard, photoPairs, summarizeTask } from '../src/features/manager/board.ts'
import { NOW, at, evidence, finding, reservation, roomState, snapshot, task, template } from './fixtures.ts'

const names = (rows: { room: { name: string } }[]) => rows.map((r) => r.room.name)

const rooms = [
  roomState('402', { findings: [finding({ ruleId: 'late-checkout', severity: 'warn' })], reservations: [reservation({ checkIn: at(77) })], task: task({ id: 't-402', workerId: 'w-1', status: 'in_progress' }) }),
  roomState('203', { findings: [finding(), finding({ ruleId: 'too-fast', severity: 'warn' })], reservations: [reservation({ checkIn: at(45) })] }),
  roomState('304', { findings: [finding({ ruleId: 'guide-not-sent' })], reservations: [reservation({ checkIn: at(200) })], task: task({ status: 'approved' }) }),
  roomState('401', { findings: [finding({ ruleId: 'too-slow', severity: 'info' })], task: task({ status: 'submitted' }) }),
  roomState('302', { reservations: [reservation({ checkIn: at(300) })], task: task({ status: 'submitted' }) }),
  roomState('201', { reservations: [reservation({ checkIn: at(100) })] }),
  roomState('204', { reservations: [reservation({ checkIn: at(100) })] }),
  roomState('504', { reservations: [reservation({ checkIn: at(25 * 60) })] }),
  roomState('202'),
  roomState('1001'),
]
const board = buildBoard({ now: NOW, rooms, templates: snapshot([]).templates, workers: snapshot([]).workers })

describe('buildBoard', () => {
  it('손댈 객실: 위험 → 주의 → 참고, 같은 심각도 안에서는 입실이 가까운 순', () => {
    assert.deepEqual(names(board.attention), ['203', '304', '402', '401'])
    assert.deepEqual(board.attention.map((r) => r.severity), ['risk', 'risk', 'warn', 'info'])
  })
  it('입실 예정: 판정 없는 객실을 입실 시각순, 같은 시각이면 호실순', () => {
    assert.deepEqual(names(board.arriving), ['201', '204', '302'])
  })
  it('나머지: 24시간 안 입실이 없는 객실을 호실순 (숫자로 비교)', () => {
    assert.deepEqual(names(board.quiet), ['202', '504', '1001'])
  })
  it('세 묶음에 모든 객실이 한 번씩', () => {
    const all = [...board.attention, ...board.arriving, ...board.quiet].map((r) => r.room.id).sort()
    assert.deepEqual(all, rooms.map((r) => r.room.id).sort())
  })
  it('개수: 판정 4(위험 2, 주의 1, 참고 1), 검토 대기 2, 24시간 안 입실 6 (25시간 뒤 504는 빠짐)', () => {
    assert.deepEqual(board.counts, { attention: 4, risk: 2, warn: 1, info: 1, review: 2, arriving: 6 })
  })
  it('행에 작업자, 다음 입실까지 남은 분, 가장 높은 심각도가 붙는다', () => {
    const row = board.attention.find((r) => r.room.name === '402')!
    assert.equal(row.worker?.name, 'Nguyễn Linh')
    assert.equal(row.minutesToArrival, 77)
    assert.equal(row.template?.id, template.id)
    assert.equal(board.attention[0].severity, 'risk')
  })
  it('이미 지난 입실은 다음 입실로 치지 않고, 직전 투숙을 찾는다', () => {
    const staying = reservation({ id: 'res-0', checkIn: at(-24 * 60), checkOut: at(-160) })
    const next = reservation({ id: 'res-2', checkIn: at(45) })
    const b = buildBoard({ now: NOW, rooms: [roomState('101', { reservations: [next, staying] })], templates: [], workers: [] })
    const row = b.arriving[0]
    assert.equal(row.arrival?.id, 'res-2')
    assert.equal(row.previous?.id, 'res-0')
    assert.deepEqual(row.reservations.map((r) => r.id), ['res-0', 'res-2'])
  })
  it('빈 지점이어도 깨지지 않는다', () => {
    const b = buildBoard({ now: NOW, rooms: [], templates: [], workers: [] })
    assert.deepEqual([b.attention, b.arriving, b.quiet], [[], [], []])
    assert.equal(b.counts.attention, 0)
  })
})

describe('photoPairs / summarizeTask', () => {
  const locked = { templateId: template.id, version: 2, lockedAt: at(-30), items: template.items.slice(0, 3) }

  it('고정된 점검표 항목마다 이번 회차 사진을 짝짓고, 빠진 항목은 비워 둔다', () => {
    const t = task({ checklist: locked, evidence: [evidence('bed', -20), evidence('towel', -10, { capturedVia: 'file' })] })
    assert.deepEqual(photoPairs(t, template).map((p) => [p.item.id, p.evidence?.capturedVia ?? null]), [['bed', 'live'], ['bath', null], ['towel', 'file']])
  })
  it('점검표가 고정되지 않았으면(시작 전) 현재 템플릿 항목', () => {
    assert.deepEqual(photoPairs(task(), template).map((p) => p.item.id), ['bed', 'bath', 'towel', 'floor'])
  })
  it('같은 항목을 여러 번 찍었으면 마지막 사진, 지난 회차 사진은 쓰지 않는다', () => {
    const t = task({
      checklist: locked,
      evidence: [evidence('bed', -5, { photoId: 'p-late' }), evidence('bed', -15, { photoId: 'p-early' }), evidence('bath', -40, { photoId: 'p-old', current: false })],
    })
    const [bed, bath] = photoPairs(t, template)
    assert.equal(bed.evidence?.photoId, 'p-late')
    assert.equal(bath.evidence, undefined)
  })
  it('소요 시간과 객실 유형 기준. 제출 전이면 시간 없음', () => {
    const room = { id: 'r-1', name: '503', type: 'twin' as const }
    const base = snapshot([]).baselineMinutes
    assert.deepEqual(summarizeTask(task({ scan: { source: 'qr', startedAt: at(-14), endedAt: at(-2) } }), room, base), { minutes: 12, baseline: 40 })
    assert.deepEqual(summarizeTask(task({ scan: { source: 'qr', startedAt: at(-14) } }), room, base), { baseline: 40 })
  })
})
