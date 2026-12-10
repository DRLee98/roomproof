// 점검표 고정과 작업 시작 테스트.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { checklistItems, lockChecklist, startTask } from '../src/domain/checklist.ts'
import type { ChecklistTemplate } from '../src/domain/types.ts'
import { NOW, at, task, template } from './fixtures.ts'

/** 템플릿 v2: 항목 하나 추가 */
const templateV2: ChecklistTemplate = {
  ...template,
  version: 2,
  items: [...template.items, { id: 'fridge', labelKey: 'item.fridge', referencePhotoId: 'ref-fridge' }],
}

const assigned = () => task({ status: 'assigned', scan: undefined, evidence: [] })

describe('lockChecklist', () => {
  it('템플릿 id, 버전, 항목, 고정 시각을 담는다', () => {
    const snap = lockChecklist(template, NOW)
    assert.equal(snap.templateId, 'tpl-studio')
    assert.equal(snap.version, 1)
    assert.deepEqual(snap.items.map((i) => i.id), ['bed', 'bath', 'trash'])
    assert.equal(snap.lockedAt, NOW.toISOString())
  })
  it('고정한 뒤 템플릿을 고쳐도 고정본은 그대로', () => {
    const editable: ChecklistTemplate = { ...template, items: template.items.map((i) => ({ ...i })) }
    const snap = lockChecklist(editable, NOW)
    editable.items.push({ id: 'fridge', labelKey: 'item.fridge', referencePhotoId: 'ref-fridge' })
    editable.items[0].referencePhotoId = 'ref-bed-new'
    assert.equal(snap.items.length, 3)
    assert.equal(snap.items[0].referencePhotoId, 'ref-bed')
  })
})

describe('startTask', () => {
  it('처음 찍으면 진행 중으로 바꾸고 시작 시각과 점검표를 고정', () => {
    const started = startTask(assigned(), { source: 'qr', template, now: NOW })
    assert.equal(started.status, 'in_progress')
    assert.deepEqual(started.scan, { source: 'qr', startedAt: NOW.toISOString() })
    assert.equal(started.checklist?.version, 1)
  })
  it('다시 찍으면 처음 시작 시각과 고정본을 유지 (그사이 템플릿이 v2가 돼도)', () => {
    const first = startTask(assigned(), { source: 'qr', template, now: NOW })
    const later = new Date(NOW.getTime() + 20 * 60_000)
    const again = startTask(first, { source: 'nfc', template: templateV2, now: later })
    assert.equal(again, first)
    assert.equal(again.checklist?.version, 1)
    assert.equal(again.scan?.startedAt, NOW.toISOString())
  })
  it('고정 기능 이전에 시작한 작업은 시작 시각은 두고 점검표만 고정', () => {
    const legacy = task({ status: 'in_progress', scan: { source: 'qr', startedAt: at(-30) } })
    const started = startTask(legacy, { source: 'nfc', template: templateV2, now: NOW })
    assert.deepEqual(started.scan, { source: 'qr', startedAt: at(-30) })
    assert.equal(started.checklist?.version, 2)
    assert.equal(started.status, 'in_progress')
  })
  it('원본 작업 객체는 바꾸지 않는다', () => {
    const original = assigned()
    startTask(original, { source: 'qr', template, now: NOW })
    assert.equal(original.status, 'assigned')
    assert.equal(original.scan, undefined)
    assert.equal(original.checklist, undefined)
  })
})

describe('checklistItems', () => {
  it('고정본이 있으면 현재 템플릿보다 고정본', () => {
    const locked = task({ checklist: lockChecklist(template, NOW) })
    assert.deepEqual(checklistItems(locked, templateV2)?.map((i) => i.id), ['bed', 'bath', 'trash'])
  })
  it('고정본이 없으면 현재 템플릿, 둘 다 없으면 null', () => {
    assert.equal(checklistItems(task(), templateV2)?.length, 4)
    assert.equal(checklistItems(task()), null)
  })
})
