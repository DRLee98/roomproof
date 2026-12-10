// 매니저 결정(승인, 재청소 요청) 테스트.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { approveTask, requestRedo } from '../src/domain/review.ts'
import { NOW, task } from './fixtures.ts'

describe('approveTask', () => {
  it('제출된 작업을 승인하고 승인 시각을 남긴다', () => {
    const r = approveTask(task(), NOW)
    assert.ok(r.ok)
    assert.equal(r.task.status, 'approved')
    assert.equal(r.task.approvedAt, NOW.toISOString())
  })
  it('제출 전이거나 이미 결정된 작업은 거절', () => {
    for (const status of ['assigned', 'in_progress', 'approved', 'redo'] as const) {
      assert.deepEqual(approveTask(task({ status }), NOW), { ok: false, error: 'not-submitted' }, status)
    }
  })
  it('원본 작업은 바꾸지 않는다', () => {
    const original = task()
    approveTask(original, NOW)
    assert.equal(original.status, 'submitted')
    assert.equal(original.approvedAt, undefined)
  })
})

describe('requestRedo', () => {
  it('사유 코드와 요청 시각을 남기고 상태를 redo로', () => {
    const r = requestRedo(task(), { reason: 'hair_found', now: NOW })
    assert.ok(r.ok)
    assert.equal(r.task.status, 'redo')
    assert.deepEqual(r.task.redo, { reason: 'hair_found', requestedAt: NOW.toISOString() })
  })
  it("'기타'가 아닌 사유에 적은 메모는 버린다 (번역할 수 없는 자유 입력을 줄인다)", () => {
    const r = requestRedo(task(), { reason: 'dust', note: '창틀', now: NOW })
    assert.ok(r.ok)
    assert.equal(r.task.redo?.note, undefined)
  })
  it("'기타'는 메모가 있어야 하고, 앞뒤 공백은 지운다", () => {
    assert.deepEqual(requestRedo(task(), { reason: 'other', now: NOW }), { ok: false, error: 'note-required' })
    assert.deepEqual(requestRedo(task(), { reason: 'other', note: '   ', now: NOW }), { ok: false, error: 'note-required' })
    const r = requestRedo(task(), { reason: 'other', note: '  커튼 얼룩 ', now: NOW })
    assert.ok(r.ok)
    assert.equal(r.task.redo?.note, '커튼 얼룩')
  })
  it('승인 뒤 문제를 발견하면 재청소로 돌리고 승인 시각을 지운다', () => {
    const r = requestRedo(task({ status: 'approved', approvedAt: NOW.toISOString() }), { reason: 'odor', now: NOW })
    assert.ok(r.ok)
    assert.equal(r.task.status, 'redo')
    assert.equal('approvedAt' in r.task, false)
  })
  it('제출 전 작업이나 이미 재청소 중인 작업은 거절', () => {
    for (const status of ['assigned', 'in_progress', 'redo'] as const) {
      assert.deepEqual(requestRedo(task({ status }), { reason: 'dust', now: NOW }), { ok: false, error: 'not-submitted' }, status)
    }
  })
})
