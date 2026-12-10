// 데모 데이터 테스트: 시연 시각과 무관하게 같은 예외 장면이 나오는지, 참조가 모두 이어지는지.

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { describe, it } from 'node:test'
import { defaultConfig } from '../src/domain/config.ts'
import { evaluateRoom } from '../src/domain/rules/index.ts'
import { RULE_IDS, TASK_STATUSES } from '../src/domain/types.ts'
import { DEMO_BRANCH_ID, buildSeed } from '../src/data/seed.ts'
import { hasMessage } from '../src/i18n/index.ts'

/** 객실마다 기대하는 예외 (reasonKey). 적지 않은 객실은 예외가 없어야 한다 */
const EXPECTED: Record<string, string[]> = {
  '203': ['finding.arrivalRisk'],
  '304': ['finding.guideNotSent'],
  '401': ['finding.tooSlow'],
  '402': ['finding.lateCheckout'],
  '403': ['finding.evidenceMissing', 'finding.evidenceFile'],
  '502': ['finding.evidenceBurst'],
  '503': ['finding.tooFast'],
}

function scene(now: Date) {
  const seed = buildSeed(now)
  const result: Record<string, string[]> = {}
  for (const room of seed.rooms) {
    const findings = evaluateRoom({
      now,
      room,
      task: seed.tasks.find((t) => t.roomId === room.id),
      template: seed.templates.find((t) => t.roomType === room.type),
      reservations: seed.reservations.filter((r) => r.roomId === room.id),
      config: defaultConfig,
    })
    result[room.name] = findings.map((f) => f.reasonKey).sort()
  }
  return { seed, result }
}

describe('데모 장면', () => {
  // KST 09:00, 13:43, 14:09:59(10분 경계 직전), 23:55
  const times = ['2026-12-12T00:00:00Z', '2026-12-12T04:43:00Z', '2026-12-12T05:09:59Z', '2026-12-12T14:55:00Z']
  for (const iso of times) {
    it(`${iso}: 객실별 예외가 기대와 같다`, () => {
      const { result } = scene(new Date(iso))
      const expected = Object.fromEntries(Object.keys(result).map((name) => [name, [...(EXPECTED[name] ?? [])].sort()]))
      assert.deepEqual(result, expected)
    })
  }
  it('시드 만든 뒤 10분 안에 열면 장면이 그대로 (seededAt은 10분 단위로 내림)', () => {
    const seed = buildSeed(new Date('2026-12-12T04:40:00Z'))
    assert.equal(seed.seededAt, '2026-12-12T04:40:00.000Z')
    const { result } = scene(new Date('2026-12-12T04:40:00Z'))
    assert.deepEqual(Object.keys(result).filter((n) => result[n].length > 0).sort(), Object.keys(EXPECTED).sort())
    assert.equal(buildSeed(new Date('2026-12-12T04:49:59Z')).seededAt, seed.seededAt)
  })
  it('규칙 6종과 작업 상태 5종이 모두 한 번 이상 나온다', () => {
    const { seed } = scene(new Date('2026-12-12T04:43:00Z'))
    const findings = seed.rooms.flatMap((room) =>
      evaluateRoom({
        now: new Date('2026-12-12T04:43:00Z'),
        room,
        task: seed.tasks.find((t) => t.roomId === room.id),
        template: seed.templates.find((t) => t.roomType === room.type),
        reservations: seed.reservations.filter((r) => r.roomId === room.id),
        config: defaultConfig,
      }),
    )
    assert.deepEqual([...new Set(findings.map((f) => f.ruleId))].sort(), [...RULE_IDS].sort())
    assert.deepEqual([...new Set(seed.tasks.map((t) => t.status))].sort(), [...TASK_STATUSES].sort())
  })
})

describe('데모 데이터 무결성', () => {
  const seed = buildSeed(new Date('2026-12-12T04:43:00Z'))
  const roomIds = new Set(seed.rooms.map((r) => r.id))
  const photoIds = new Set(seed.photos.map((p) => p.id))

  it('id가 겹치지 않는다', () => {
    for (const list of [seed.rooms, seed.workers, seed.reservations, seed.tasks, seed.photos, seed.templates]) {
      assert.equal(new Set(list.map((x) => x.id)).size, list.length)
    }
  })
  it('모두 같은 지점이고, 작업·예약은 있는 객실과 작업자를 가리킨다', () => {
    const workerIds = new Set(seed.workers.map((w) => w.id))
    assert.ok([...seed.rooms, ...seed.workers].every((x) => x.branchId === DEMO_BRANCH_ID))
    assert.deepEqual(seed.reservations.filter((r) => !roomIds.has(r.roomId)), [])
    assert.deepEqual(seed.tasks.filter((t) => !roomIds.has(t.roomId) || !workerIds.has(t.workerId)), [])
  })
  it('객실 유형마다 점검표가 있고, 항목 문구와 촬영 안내가 사전에 있다', () => {
    for (const room of seed.rooms) assert.ok(seed.templates.some((t) => t.roomType === room.type), room.type)
    const keys = seed.templates.flatMap((t) => t.items.flatMap((i) => [i.labelKey, `${i.labelKey}.hint`]))
    assert.deepEqual(keys.filter((k) => !hasMessage(k)), [])
  })
  it('시작한 작업은 점검표가 고정돼 있고, 사진은 고정된 항목에만 붙는다', () => {
    for (const task of seed.tasks) {
      assert.equal(Boolean(task.scan), Boolean(task.checklist), task.id)
      const items = new Set(task.checklist?.items.map((i) => i.id) ?? [])
      assert.deepEqual(task.evidence.filter((e) => !items.has(e.itemId)), [], task.id)
    }
  })
  it('증빙·기준 사진 id가 모두 사진 목록에 있고, 주소 사진 파일이 public에 있다', () => {
    const used = [...seed.tasks.flatMap((t) => t.evidence.map((e) => e.photoId)), ...seed.templates.flatMap((t) => t.items.map((i) => i.referencePhotoId))]
    assert.deepEqual(used.filter((id) => !photoIds.has(id)), [])
    for (const photo of seed.photos) {
      if (photo.kind === 'url') assert.ok(existsSync(new URL(`../public${photo.url}`, import.meta.url)), photo.url)
    }
  })
  it('같은 now로 두 번 만들면 같은 데이터', () => {
    assert.deepEqual(buildSeed(new Date('2026-12-12T04:43:00Z')), seed)
  })
})
