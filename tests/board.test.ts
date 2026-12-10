// 매니저 "오늘 입실 관제" 묶음과 정렬, 사진 짝짓기 테스트 (데모 시드 사용).

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { defaultConfig } from '../src/domain/config.ts'
import { buildSeed } from '../src/data/seed.ts'
import { buildBoard, currentTask, photoPairs, summarizeTask } from '../src/features/manager/board.ts'
import { at, task } from './fixtures.ts'

const NOW = new Date('2026-12-12T04:43:00.000Z') // KST 13:43
const seed = buildSeed(NOW)
const board = buildBoard({ now: NOW, ...seed, config: defaultConfig })
const names = (rows: { room: { name: string } }[]) => rows.map((r) => r.room.name)

describe('buildBoard', () => {
  it('손댈 객실: 위험 → 주의 → 참고, 같은 심각도 안에서는 입실이 가까운 순', () => {
    assert.deepEqual(names(board.attention), ['203', '304', '402', '503', '403', '502', '401'])
    assert.deepEqual(board.attention.map((r) => r.severity), ['risk', 'risk', 'warn', 'warn', 'warn', 'warn', 'info'])
  })
  it('입실 예정: 예외 없는 객실을 입실 시각순, 같은 시각이면 호실순', () => {
    assert.deepEqual(names(board.arriving), ['301', '201', '404', '204', '302'])
  })
  it('나머지: 24시간 안 입실이 없는 객실을 호실순', () => {
    assert.deepEqual(names(board.quiet), ['202', '303', '501', '504'])
  })
  it('세 묶음에 모든 객실이 한 번씩', () => {
    const all = [...board.attention, ...board.arriving, ...board.quiet].map((r) => r.room.id).sort()
    assert.deepEqual(all, seed.rooms.map((r) => r.id).sort())
  })
  it('개수: 예외 7(위험 2, 주의 4, 참고 1), 검토 대기 5, 24시간 안 입실 12', () => {
    assert.deepEqual(board.counts, { attention: 7, risk: 2, warn: 4, info: 1, review: 5, arriving: 12 })
  })
  it('행에 작업자, 다음 입실까지 남은 분, 직전 투숙이 붙는다', () => {
    const row = board.attention.find((r) => r.room.name === '402')!
    assert.equal(row.worker?.name, 'Nguyễn Linh')
    assert.equal(row.minutesToArrival, 77)
    assert.equal(row.previous?.actualCheckOut, undefined)
    assert.equal(row.needsReview, false)
  })
  it('검토 신호(너무 빠름 등)는 승인하거나 재청소를 보내면 사라지고, 객실은 입실 예정으로 옮겨진다', () => {
    for (const status of ['approved', 'redo'] as const) {
      const tasks = seed.tasks.map((t) => (t.id === 't-503' ? { ...t, status } : t))
      const next = buildBoard({ now: NOW, ...seed, tasks, config: defaultConfig })
      assert.ok(!names(next.attention).includes('503'), status)
      assert.ok(names(next.arriving).includes('503'), status)
      assert.equal(next.counts.review, 4, status)
    }
  })
  it('시간 신호(안내 미발송)는 청소 승인과 무관하게 남는다', () => {
    assert.equal(board.attention.find((r) => r.room.name === '304')?.task?.status, 'approved')
  })
})

describe('currentTask', () => {
  it('시작 전 작업(새로 배정)이 있으면 그것, 아니면 가장 늦게 시작한 작업', () => {
    const old = task({ id: 't-a', status: 'approved', scan: { source: 'qr', startedAt: at(-300), endedAt: at(-270) } })
    const later = task({ id: 't-b', status: 'submitted', scan: { source: 'qr', startedAt: at(-60), endedAt: at(-30) } })
    const fresh = task({ id: 't-c', status: 'assigned', scan: undefined })
    assert.equal(currentTask([later, old])?.id, 't-b')
    assert.equal(currentTask([old, fresh, later])?.id, 't-c')
    assert.equal(currentTask([]), undefined)
  })
})

describe('photoPairs / summarizeTask', () => {
  it('고정된 점검표 항목마다 사진을 짝짓고, 빠진 항목은 비워 둔다', () => {
    const t403 = seed.tasks.find((t) => t.id === 't-403')!
    const pairs = photoPairs(t403)
    assert.deepEqual(pairs.map((p) => [p.item.id, p.evidence?.capturedVia ?? null]), [['bed', 'live'], ['bath', null], ['towel', 'file'], ['floor', 'live']])
  })
  it('같은 항목을 여러 번 찍었으면 마지막 사진', () => {
    const t = seed.tasks.find((x) => x.id === 't-302')!
    const retaken = { ...t, evidence: [...t.evidence, { itemId: 'bed', photoId: 'p-new', capturedAt: at(60 * 24), capturedVia: 'live' as const }] }
    assert.equal(photoPairs(retaken)[0].evidence?.photoId, 'p-new')
  })
  it('소요 시간과 기준, 앨범 사진 수', () => {
    const room = seed.rooms.find((r) => r.name === '503')!
    assert.deepEqual(summarizeTask(seed.tasks.find((t) => t.id === 't-503')!, room, defaultConfig), { minutes: 12, baseline: 30, photoCount: 4, fromFile: 0 })
    const inProgress = summarizeTask(seed.tasks.find((t) => t.id === 't-203')!, seed.rooms.find((r) => r.name === '203')!, defaultConfig)
    assert.equal(inProgress.minutes, undefined)
  })
})
