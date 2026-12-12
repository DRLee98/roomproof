// 청소자 화면: 내 객실/다른 객실 정렬, 지금 할 객실, 촬영 방식 판정, 카메라만 쓰는 사진 입력.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { captureVia, LIVE_WINDOW_MS } from '../src/features/cleaner/photo.ts'
import { checkInText, cleanerBoard, photoProgress, unsentRoom } from '../src/features/cleaner/rooms.ts'
import { photoPairs, photosComplete } from '../src/lib/rooms.ts'
import { NOW, at, evidence, finding, reservation, roomState, snapshot, task, template } from './fixtures.ts'

const names = (rows: { state: { room: { name: string } } }[]) => rows.map((r) => r.state.room.name)
const { workers, templates } = snapshot([])

const rooms = [
  roomState('301', { task: task({ id: 't-301', workerId: 'w-1', status: 'assigned' }), reservations: [reservation({ checkIn: at(300) })] }),
  roomState('302', { task: task({ id: 't-302', workerId: 'w-1', status: 'redo' }), reservations: [reservation({ checkIn: at(60) })] }),
  roomState('303', { task: task({ id: 't-303', workerId: 'w-1', status: 'approved' }) }),
  roomState('304', { task: task({ id: 't-304', workerId: 'w-1', status: 'in_progress', evidence: [evidence('bed', -5), evidence('bath', -3)] }), reservations: [reservation({ checkIn: at(400) })] }),
  roomState('305', { task: task({ id: 't-305', workerId: 'w-1', status: 'submitted' }), reservations: [reservation({ checkIn: at(30) })] }),
  roomState('401', { task: task({ id: 't-401', workerId: 'w-2', status: 'in_progress' }), reservations: [reservation({ checkIn: at(45) })] }),
  roomState('402', { reservations: [reservation({ checkIn: at(20) })] }),
  roomState('403'),
  roomState('404', { task: task({ id: 't-404', workerId: 'w-2', status: 'assigned' }), reservations: [reservation({ checkIn: at(-30) })] }),
]
const board = cleanerBoard({ now: NOW, rooms, workers, templates, workerId: 'w-1' })

describe('cleanerBoard', () => {
  it('내 객실: 하는 중 → 할 일(입실 가까운 순) → 끝낸 것', () => {
    assert.deepEqual(names(board.mine), ['304', '302', '301', '305', '303'])
  })
  it('지금 할 객실은 하는 중인 객실, 남은 객실은 하는 중·재청소·시작 전', () => {
    assert.equal(board.next?.state.room.name, '304')
    assert.equal(board.left, 3)
  })
  it('하는 중이 없으면 입실이 가장 가까운 할 일 (재청소 포함)', () => {
    const b = cleanerBoard({ now: NOW, rooms: rooms.filter((r) => r.room.name !== '304'), workers, templates, workerId: 'w-1' })
    assert.equal(b.next?.state.room.name, '302')
  })
  it('다른 객실: 입실 가까운 순, 지난 입실과 입실 없는 객실은 뒤에 호실순', () => {
    assert.deepEqual(names(board.others), ['402', '401', '403', '404'])
  })
  it('담당자와 사진 진행(이번 회차 항목 수 / 점검 항목 수)이 붙는다', () => {
    const row = board.mine[0]
    assert.equal(row.worker?.name, 'Nguyễn Linh')
    assert.deepEqual(row.photos, { done: 2, total: template.items.length })
    assert.equal(board.others.find((r) => r.state.room.name === '403')?.photos, undefined)
    assert.equal(board.mine.find((r) => r.state.room.name === '302')?.photos, undefined) // 재청소: 지난 사진은 세지 않는다
  })
  it('내 객실이 없거나 다 끝냈으면 지금 할 객실이 없다', () => {
    const b = cleanerBoard({ now: NOW, rooms, workers, templates, workerId: 'w-9' })
    assert.deepEqual([b.mine.length, b.next, b.left], [0, undefined, 0])
  })
})

describe('입실 지연 (서버가 정한 기준 예약을 따른다)', () => {
  const overdue = (id: string) => finding({ ruleId: 'arrival-overdue', reasonKey: 'finding.arrivalOverdue', params: { reservationId: id, minutes: 20 } })
  const lateRooms = [
    roomState('501', { task: task({ id: 't-501', workerId: 'w-1', status: 'assigned' }), reservations: [reservation({ checkIn: at(60) })] }),
    roomState('502', { task: task({ id: 't-502', workerId: 'w-1', status: 'assigned' }), reservations: [reservation({ id: 'res-502', checkIn: at(-20) })], findings: [overdue('res-502')], arrivalId: 'res-502' }),
    roomState('503', { task: task({ id: 't-503', workerId: 'w-2', status: 'in_progress' }), reservations: [reservation({ checkIn: at(30) })] }),
    roomState('504', { task: task({ id: 't-504', workerId: 'w-2', status: 'assigned' }), reservations: [reservation({ id: 'res-504', checkIn: at(-20) })], findings: [overdue('res-504')], arrivalId: 'res-504' }),
  ]
  const late = cleanerBoard({ now: NOW, rooms: lateRooms, workers, templates, workerId: 'w-1' })

  it('내 할 일 중 입실 시각이 지난 객실이 지금 할 객실이 된다', () => {
    assert.equal(late.next?.state.room.name, '502')
    assert.equal(late.next?.minutesToArrival, -20)
  })
  it('하던 객실이 있어도 손님이 이미 기다리는 할 일이 지금 할 객실이 된다', () => {
    const working = roomState('301', { task: task({ id: 't-301', workerId: 'w-1', status: 'in_progress' }), reservations: [reservation({ checkIn: at(109) })] })
    const b = cleanerBoard({ now: NOW, rooms: [working, ...lateRooms], workers, templates, workerId: 'w-1' })
    assert.equal(b.next?.state.room.name, '502')
    assert.deepEqual(names(b.mine), ['502', '301', '501'])
  })
  it('입실이 임박했을 뿐 아직 안 지났으면 하던 객실을 먼저 끝낸다', () => {
    const working = roomState('301', { task: task({ id: 't-301', workerId: 'w-1', status: 'in_progress' }), reservations: [reservation({ checkIn: at(109) })] })
    const soon = roomState('402', { task: task({ id: 't-402', workerId: 'w-1', status: 'assigned' }), reservations: [reservation({ checkIn: at(20) })] })
    assert.equal(cleanerBoard({ now: NOW, rooms: [working, soon], workers, templates, workerId: 'w-1' }).next?.state.room.name, '301')
  })
  it('다른 객실에서도 입실 시각이 지난 객실이 가장 앞에 선다 (도울 사람이 알아보게)', () => {
    assert.deepEqual(names(late.others), ['504', '503'])
  })
  it('입실 문구는 남았으면 "입실까지", 지났으면 "지남" (음수를 보이지 않음)', () => {
    const r = reservation({ checkIn: at(-20) })
    assert.equal(checkInText('ko', r, -20, true), '13:23 입실 · 20분 지남')
    assert.equal(checkInText('ko', reservation({ checkIn: at(30) }), 30, false), '14:13 입실까지 30분')
    for (const locale of ['en', 'vi'] as const) assert.doesNotMatch(checkInText(locale, r, -20, true), /-\d/)
    assert.equal(checkInText('ko', undefined, undefined, false), '오늘 입실 없음')
  })
  it('입실 직후 첫 1분(남은 분 0)도 "지남"으로 보인다', () => {
    const row = cleanerBoard({ now: NOW, rooms: [roomState('601', { reservations: [reservation({ id: 'res-601', checkIn: at(-0.5) })], findings: [overdue('res-601')], arrivalId: 'res-601' })], workers, templates, workerId: 'w-1' }).others[0]
    assert.equal(row.passed, true)
    assert.equal(checkInText('ko', row.arrival, row.minutesToArrival, row.passed), '13:42 입실 · 0분 지남')
  })
})

describe('제출한 입실 지연 객실', () => {
  it('제출해도 "오늘 입실 없음"이 아니라 지난 입실을 그대로 보여 준다 (서버가 승인 전까지 기준 예약을 유지)', () => {
    const state = roomState('504', { task: task({ id: 't-504', workerId: 'w-1', status: 'submitted' }), reservations: [reservation({ id: 'res-504', checkIn: at(-42) })], arrivalId: 'res-504' })
    const row = cleanerBoard({ now: NOW, rooms: [state], workers, templates, workerId: 'w-1' }).mine[0]
    assert.equal(row.arrival?.id, 'res-504')
    assert.equal(checkInText('ko', row.arrival, row.minutesToArrival, row.passed), '13:01 입실 · 42분 지남')
  })
})

describe('직전 손님 퇴실 기록이 없는 객실', () => {
  const stay = (id: string, checkOut: number, actualCheckOut?: number) =>
    reservation({ id, checkIn: at(-24 * 60), checkOut: at(checkOut), ...(actualCheckOut !== undefined && { actualCheckOut: at(actualCheckOut) }) })
  const room = (name: string, previous: ReturnType<typeof stay>, checkIn: number, status: 'assigned' | 'in_progress' = 'assigned') =>
    roomState(name, { task: task({ id: `t-${name}`, workerId: 'w-1', status }), reservations: [previous, reservation({ id: `res-${name}`, checkIn: at(checkIn) })] })
  const held = room('402', stay('prev-402', -160), 20)
  const ready = room('403', stay('prev-403', -160, -170), 200)
  const b = cleanerBoard({ now: NOW, rooms: [held, ready], workers, templates, workerId: 'w-1' })

  it('예정 퇴실이 지났는데 기록이 없으면 표시하고, 입실이 더 가까워도 다른 할 일 뒤로 미룬다', () => {
    assert.equal(b.mine.find((r) => r.state.room.name === '402')?.notCheckedOut?.id, 'prev-402')
    assert.deepEqual(names(b.mine), ['403', '402'])
    assert.equal(b.next?.state.room.name, '403')
    assert.equal(b.left, 2)
  })
  it('다음 손님 입실 시각이 지났어도 직전 손님이 안 나갔으면 지금 할 객실로 보내지 않는다', () => {
    const late = roomState('404', { task: task({ id: 't-404', workerId: 'w-1', status: 'assigned' }), reservations: [stay('prev-404', -160), reservation({ id: 'res-404', checkIn: at(-20) })], arrivalId: 'res-404' })
    assert.equal(cleanerBoard({ now: NOW, rooms: [late, ready], workers, templates, workerId: 'w-1' }).next?.state.room.name, '403')
  })
  it('그런 객실밖에 없으면 그 객실을 지금 할 객실로 보여 준다 (표시와 함께)', () => {
    const only = cleanerBoard({ now: NOW, rooms: [held], workers, templates, workerId: 'w-1' })
    assert.equal(only.next?.notCheckedOut?.id, 'prev-402')
  })
  it('퇴실 기록이 있거나, 예정 퇴실 전이거나, 이미 시작한 객실은 표시하지 않는다', () => {
    const early = room('405', stay('prev-405', 30), 200)
    const working = room('406', stay('prev-406', -160), 200, 'in_progress')
    const rows = cleanerBoard({ now: NOW, rooms: [ready, early, working], workers, templates, workerId: 'w-1' }).mine
    assert.deepEqual(rows.map((r) => r.notCheckedOut), [undefined, undefined, undefined])
  })
})

describe('captureVia', () => {
  const now = NOW.getTime()
  it('방금 만든 파일이면 촬영', () => {
    assert.equal(captureVia(now - 5_000, now), 'live')
    assert.equal(captureVia(now - LIVE_WINDOW_MS, now), 'live')
  })
  it('오래된 파일이면 앨범으로 본다 (카메라 대신 파일 선택 창이 열린 경우)', () => {
    assert.equal(captureVia(now - LIVE_WINDOW_MS - 1, now), 'file')
    assert.equal(captureVia(now - 3 * 24 * 3600_000, now), 'file')
  })
  it('파일 시각을 모르면 방금 찍은 것으로 본다', () => {
    assert.equal(captureVia(undefined, now), 'live')
    assert.equal(captureVia(0, now), 'live')
  })
})

describe('청소자 사진 입력', () => {
  it('카메라로 찍는 입력 하나만 있고 앨범 버튼은 없다', () => {
    const src = readFileSync(new URL('../src/features/cleaner/RoomScreen.tsx', import.meta.url), 'utf8')
    const inputs = src.match(/<input type="file"[^>]*>/g) ?? []
    assert.equal(inputs.length, 1)
    assert.match(inputs[0], /capture="environment"/)
  })
})

describe('부분 재청소 진행률', () => {
  it('일부만 다시 하는 회차는 그 항목만 센다', () => {
    const redo = { reason: 'bathroom_wet' as const, requestedAt: at(-35), itemIds: ['bath'] }
    const t = task({ status: 'in_progress', redo, scan: { source: 'qr', startedAt: at(-30) }, evidence: [evidence('bed', -55, { current: false })] })
    assert.deepEqual(photoProgress(photoPairs(t, template)), { done: 0, total: 1 })
    const done = { ...t, evidence: [...t.evidence, evidence('bath', -10)] }
    assert.deepEqual(photoProgress(photoPairs(done, template)), { done: 1, total: 1 })
  })
  it('처음 청소는 점검표 전체를 센다', () => {
    const t = task({ status: 'in_progress', scan: { source: 'qr', startedAt: at(-30) }, evidence: [evidence('bed', -10)] })
    assert.deepEqual(photoProgress(photoPairs(t, template)), { done: 1, total: 4 })
  })
})

describe('다 찍고 안 보낸 객실', () => {
  const all = (minutes: number) => ['bed', 'bath', 'towel', 'floor'].map((id) => evidence(id, minutes))
  const doneRoom = roomState('501', { task: task({ id: 't-501', workerId: 'w-1', status: 'in_progress', evidence: all(-5) }) })
  const halfRoom = roomState('502', { task: task({ id: 't-502', workerId: 'w-1', status: 'in_progress', evidence: [evidence('bed', -5)] }) })
  const otherDone = roomState('503', { task: task({ id: 't-503', workerId: 'w-2', status: 'in_progress', evidence: all(-5) }) })
  it('사진이 다 있으면 다 찍은 것, 하나라도 비면 아니다', () => {
    assert.equal(photosComplete(photoPairs(doneRoom.task!, template)), true)
    assert.equal(photosComplete(photoPairs(halfRoom.task!, template)), false)
    assert.equal(photosComplete([]), false)
  })
  it('내가 하는 중이고 다 찍은 다른 객실만 찾는다', () => {
    const snap = { rooms: [halfRoom, otherDone, doneRoom], templates }
    assert.equal(unsentRoom(snap, 'w-1', 'r-301')?.room.name, '501')
    assert.equal(unsentRoom(snap, 'w-1', 'r-501'), undefined) // 지금 연 객실은 빼고
    assert.equal(unsentRoom(snap, 'w-2', 'r-301')?.room.name, '503')
    assert.equal(unsentRoom({ rooms: [halfRoom], templates }, 'w-1', 'r-301'), undefined)
  })
})
