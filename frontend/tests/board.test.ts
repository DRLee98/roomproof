// 매니저 "오늘 입실 관제" 묶음과 정렬, 사진 짝짓기 테스트. 판정은 서버가 준 것을 그대로 쓴다.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { actionKey, actionKeys, buildBoard, guidePending, photoPairs, summarizeTask } from '../src/features/manager/board.ts'
import { minutesUntil, redoItemIds } from '../src/lib/rooms.ts'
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
  it('일부만 다시 하는 재청소 회차: 다시 하지 않는 항목은 kept, 지난 사진을 이어 쓴다', () => {
    const redo = { reason: 'bathroom_wet' as const, requestedAt: at(-35), itemIds: ['bath'] }
    const t = task({
      status: 'in_progress', checklist: locked, redo, scan: { source: 'qr', startedAt: at(-30) },
      evidence: [evidence('bed', -55, { current: false }), evidence('bath', -50, { current: false }), evidence('towel', -46, { current: false })],
    })
    assert.deepEqual(photoPairs(t, template).map((p) => [p.item.id, p.kept, p.previous?.capturedAt === at(-55) || p.previous?.capturedAt === at(-46)]), [
      ['bed', true, true], ['bath', false, false], ['towel', true, true],
    ])
  })
  it('다시 할 항목은 요청을 받은 뒤(redo)와 그 회차에만 있다. 지난 회차가 끝나면(다음 요청 전) 전체', () => {
    const redo = { reason: 'dust' as const, requestedAt: at(-35), itemIds: ['bath'] }
    assert.deepEqual([...redoItemIds(task({ status: 'redo', redo, scan: { source: 'qr', startedAt: at(-60), endedAt: at(-40) } }))!], ['bath'])
    assert.deepEqual([...redoItemIds(task({ status: 'submitted', redo, scan: { source: 'qr', startedAt: at(-30), endedAt: at(-5) } }))!], ['bath'])
    assert.equal(redoItemIds(task({ status: 'assigned' })), undefined)
    assert.equal(redoItemIds(task({ status: 'redo', redo: { ...redo, itemIds: [] } })), undefined, '항목 없는 옛 요청은 전체')
  })
  it('소요 시간과 객실 유형 기준. 제출 전이면 시간 없음', () => {
    const room = { id: 'r-1', name: '503', type: 'twin' as const }
    const base = snapshot([]).baselineMinutes
    assert.deepEqual(summarizeTask(task({ scan: { source: 'qr', startedAt: at(-14), endedAt: at(-2) } }), room, base), { minutes: 12, baseline: 40 })
    assert.deepEqual(summarizeTask(task({ scan: { source: 'qr', startedAt: at(-14) } }), room, base), { baseline: 40 })
  })
})

describe('입실 지연 (서버가 정한 기준 예약과 판정을 따른다)', () => {
  const overdue = finding({ ruleId: 'arrival-overdue', reasonKey: 'finding.arrivalOverdue', params: { reservationId: 'res-due', minutes: 20 } })
  const lateRooms = [
    roomState('203', { findings: [finding()], reservations: [reservation({ checkIn: at(45) })] }),
    roomState('504', {
      findings: [overdue],
      reservations: [reservation({ id: 'res-prev', checkIn: at(-26 * 60), checkOut: at(-150) }), reservation({ id: 'res-due', checkIn: at(-20) })],
      task: task({ status: 'assigned' }),
      arrivalId: 'res-due',
    }),
    roomState('305', { reservations: [reservation({ id: 'res-past', checkIn: at(-30) })], task: task({ status: 'approved' }) }),
  ]
  const late = buildBoard({ now: NOW, rooms: lateRooms, templates: snapshot([]).templates, workers: snapshot([]).workers })
  const row = (name: string) => [...late.attention, ...late.arriving, ...late.quiet].find((r) => r.room.name === name)!

  it('입실 시각이 지난 객실이 입실 임박 객실보다 앞에 선다', () => {
    assert.deepEqual(names(late.attention), ['504', '203'])
  })
  it('기준 입실은 서버가 지연으로 본 예약이고, 남은 분은 음수, 직전 투숙도 그 예약 기준', () => {
    assert.equal(row('504').arrival?.id, 'res-due')
    assert.equal(row('504').minutesToArrival, -20)
    assert.equal(row('504').passed, true)
    assert.equal(row('203').passed, false)
    assert.equal(row('504').previous?.id, 'res-prev')
  })
  it('서버가 기준 예약을 주지 않으면 입실이 없다 (입실 준비가 끝난 객실)', () => {
    assert.equal(row('305').arrival, undefined)
    assert.deepEqual(names(late.quiet), ['305'])
  })
  it('화면 시계가 서버의 1분 갱신보다 먼저 입실 시각을 넘겨도, 서버가 준 기준 예약을 유지하고 "지남"으로 보인다', () => {
    const justPassed = roomState('402', { findings: [finding({ params: { reservationId: 'res-402', minutes: 0 } })], reservations: [reservation({ id: 'res-402', checkIn: at(-0.5) })], arrivalId: 'res-402' })
    const r = buildBoard({ now: NOW, rooms: [justPassed], templates: snapshot([]).templates, workers: snapshot([]).workers }).attention[0]
    assert.equal(r.arrival?.id, 'res-402')
    assert.equal(r.passed, true)
  })
  it('안내 미발송 객실은 입실 시각이 지나도 그 예약을 보여 준다 (청소는 승인돼 입실 지연은 아님)', () => {
    const guide = roomState('304', {
      findings: [finding({ ruleId: 'guide-not-sent', reasonKey: 'finding.guideNotSent', params: { reservationId: 'res-304', overdueMinutes: 180 } })],
      reservations: [reservation({ id: 'res-304', checkIn: at(-5) })],
      task: task({ status: 'approved' }),
      arrivalId: 'res-304', // 서버: 승인됐어도 안내를 안 보냈으면 입실 준비 전
    })
    const r = buildBoard({ now: NOW, rooms: [guide], templates: snapshot([]).templates, workers: snapshot([]).workers }).attention[0]
    assert.equal(r.arrival?.id, 'res-304')
    assert.equal(r.passed, true)
  })
  it('입실 지연 객실을 제출해도 지난 입실을 놓지 않고, 검토 전 입실 지연으로 맨 위에 선다', () => {
    const review = finding({ ruleId: 'arrival-overdue', reasonKey: 'finding.arrivalOverdueReview', params: { reservationId: 'res-due', minutes: 20 } })
    const submitted = roomState('504', {
      findings: [review, finding({ ruleId: 'evidence-gaps', severity: 'warn', reasonKey: 'finding.evidenceFile' })],
      reservations: [reservation({ id: 'res-due', checkIn: at(-20) })],
      task: task({ status: 'submitted' }),
      arrivalId: 'res-due',
    })
    const b = buildBoard({ now: NOW, rooms: [roomState('203', { findings: [finding()], reservations: [reservation({ checkIn: at(45) })] }), submitted], templates: [], workers: [] })
    assert.deepEqual(names(b.attention), ['504', '203'])
    assert.equal(b.attention[0].arrival?.id, 'res-due')
    assert.equal(b.attention[0].minutesToArrival, -20)
    assert.equal(b.attention[0].needsReview, true)
    assert.equal(b.counts.arriving, 2, '지난 입실도 24시간 안 입실로 센다')
  })
  it('남은 분은 0 쪽으로 잘라 서버의 지난 분과 같은 숫자를 낸다', () => {
    assert.equal(minutesUntil(reservation({ checkIn: at(-20.5) }), NOW), -20)
    assert.equal(minutesUntil(reservation({ checkIn: at(20.5) }), NOW), 20)
  })
})

describe('actionKey (할 일 문구)', () => {
  it('이유별 할 일이 있으면 그것, 없으면 규칙의 할 일', () => {
    assert.equal(actionKey({ ruleId: 'arrival-overdue', reasonKey: 'finding.arrivalOverdueReview' }), 'action.finding.arrivalOverdueReview')
    assert.equal(actionKey({ ruleId: 'arrival-overdue', reasonKey: 'finding.arrivalOverdue' }), 'action.arrival-overdue')
    assert.equal(actionKey({ ruleId: 'evidence-gaps', reasonKey: 'finding.evidenceFile' }), 'action.evidence-gaps')
  })
})

describe('guidePending', () => {
  it('안내 미발송 경보가 있는 객실만 호실순으로 화면 위 띠에 올린다', () => {
    assert.deepEqual(names(guidePending(board)), ['304'])
  })
  it('안내를 보내 경보가 사라지면 띠에서도 빠진다', () => {
    const sent = rooms.map((r) => (r.room.name === '304' ? { ...r, findings: [] } : r))
    assert.deepEqual(guidePending(buildBoard({ now: NOW, rooms: sent, templates: snapshot([]).templates, workers: snapshot([]).workers })), [])
  })
})

describe('actionKeys (객실 하나의 할 일 문구들)', () => {
  const all = ['bed', 'bath', 'towel', 'floor'].map((id) => evidence(id, -5))
  const risk = finding({ ruleId: 'arrival-risk' })
  const overdue = finding({ ruleId: 'arrival-overdue', reasonKey: 'finding.arrivalOverdue' })
  it('하는 중인데 사진을 다 찍었으면 입실 경보의 할 일은 "제출만 하면 된다"', () => {
    const row = { task: task({ status: 'in_progress', evidence: all }), findings: [risk], template }
    assert.deepEqual(actionKeys(row), ['action.submitOnly'])
  })
  it('사진이 비었으면 원래 할 일 그대로', () => {
    const row = { task: task({ status: 'in_progress', evidence: all.slice(0, 2) }), findings: [risk], template }
    assert.deepEqual(actionKeys(row), [actionKey(risk)])
  })
  it('같은 문구는 한 번만 보여 준다', () => {
    const row = { task: task({ status: 'in_progress', evidence: all }), findings: [risk, overdue], template }
    assert.deepEqual(actionKeys(row), ['action.submitOnly', undefined])
  })
})
