// 사전 완결성(키, 자리표시)과 t() 동작, 규칙 결과 번역 테스트.

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { SUPPORTED_LOCALES } from '../src/domain/locale.ts'
import { evaluateRoom } from '../src/domain/rules/index.ts'
import { lockChecklist } from '../src/domain/checklist.ts'
import { REDO_REASONS, ROOM_TYPES, RULE_IDS, SEVERITIES, TASK_STATUSES, type Finding } from '../src/domain/types.ts'
import { en } from '../src/i18n/en.ts'
import { createT, formatDuration, hasMessage, t } from '../src/i18n/index.ts'
import { ko } from '../src/i18n/ko.ts'
import { vi } from '../src/i18n/vi.ts'
import { NOW, at, ctx, evidence, reservation, task, template } from './fixtures.ts'

const dictionaries = { ko, en, vi } as const
const koKeys = Object.keys(ko).sort()

/** 문구 속 자리표시를 정렬된 목록으로: '{a} {b:duration}' → ['{a}', '{b:duration}'] */
function placeholders(text: string): string[] {
  return (text.match(/\{\w+(?::\w+)?\}/g) ?? []).sort()
}

describe('사전 완결성', () => {
  for (const locale of ['en', 'vi'] as const) {
    it(`${locale}: ko와 키가 똑같다 (빠진 키도 남는 키도 없음)`, () => {
      assert.deepEqual(Object.keys(dictionaries[locale]).sort(), koKeys)
    })
    it(`${locale}: 키마다 ko와 같은 자리표시를 쓴다`, () => {
      const mismatched = koKeys.filter(
        (key) => placeholders(dictionaries[locale][key as keyof typeof ko]).join() !== placeholders(ko[key as keyof typeof ko]).join(),
      )
      assert.deepEqual(mismatched, [])
    })
  }
  it('세 언어 모두 빈 문구가 없다', () => {
    for (const [locale, dict] of Object.entries(dictionaries)) {
      const empty = Object.entries(dict).filter(([, text]) => text.trim() === '')
      assert.deepEqual(empty, [], locale)
    }
  })
})

describe('도메인 값이 모두 사전에 있다', () => {
  it('규칙 코드가 내는 reasonKey (소스에서 수집)', () => {
    const dir = new URL('../src/domain/rules/', import.meta.url)
    const keys = new Set<string>()
    for (const file of readdirSync(dir)) {
      for (const [, key] of readFileSync(new URL(file, dir), 'utf8').matchAll(/'(finding\.\w+)'/g)) keys.add(key)
    }
    assert.ok(keys.size >= 8, `수집한 키가 너무 적다: ${[...keys]}`)
    assert.deepEqual([...keys].filter((k) => !hasMessage(k)), [])
  })
  it('규칙 이름, 심각도, 작업 상태, 객실 유형, 재청소 사유, 언어 이름', () => {
    const expected = [
      ...RULE_IDS.map((id) => `rule.${id}`),
      ...RULE_IDS.map((id) => `action.${id}`),
      ...SEVERITIES.map((s) => `severity.${s}`),
      ...TASK_STATUSES.map((s) => `status.${s}`),
      ...ROOM_TYPES.map((r) => `roomType.${r}`),
      ...REDO_REASONS.map((r) => `redo.${r}`),
      ...SUPPORTED_LOCALES.map((l) => `locale.${l}`),
      'finding.checklistVersion',
    ]
    assert.deepEqual(expected.filter((k) => !hasMessage(k)), [])
  })
  it('점검 항목은 이름과 촬영 안내(.hint)를 함께 갖는다', () => {
    const items = Object.keys(ko).filter((k) => /^item\.\w+$/.test(k))
    assert.ok(items.length > 0)
    assert.deepEqual(items.filter((k) => !hasMessage(`${k}.hint`)), [])
    assert.deepEqual(template.items.filter((i) => !hasMessage(i.labelKey)), [])
  })
  it('언어 이름은 어느 언어에서나 그 언어 자신의 이름으로 보인다', () => {
    for (const l of SUPPORTED_LOCALES) {
      assert.equal(t('en', `locale.${l}`), t('ko', `locale.${l}`))
      assert.equal(t('vi', `locale.${l}`), t('ko', `locale.${l}`))
    }
  })
})

describe('formatDuration', () => {
  it('시간과 분을 언어별 단위로', () => {
    assert.equal(formatDuration('ko', 50), '50분')
    assert.equal(formatDuration('ko', 75), '1시간 15분')
    assert.equal(formatDuration('ko', 120), '2시간')
    assert.equal(formatDuration('en', 75), '1 h 15 min')
    assert.equal(formatDuration('vi', 75), '1 giờ 15 phút')
  })
  it('0분, 소수, 음수', () => {
    assert.equal(formatDuration('ko', 0), '0분')
    assert.equal(formatDuration('ko', 59.6), '1시간')
    assert.equal(formatDuration('en', -20), '20 min')
  })
  it('숫자가 아니면 "-" (NaN시간 NaN분 방지)', () => {
    assert.equal(formatDuration('ko', Number.NaN), '-')
    assert.equal(formatDuration('ko', Number.POSITIVE_INFINITY), '-')
  })
})

describe('t', () => {
  it('자리표시를 값으로 채운다', () => {
    assert.equal(t('ko', 'common.room', { name: '301' }), '301호')
    assert.equal(t('en', 'common.room', { name: '301' }), 'Room 301')
    assert.equal(t('vi', 'worker.redoReason', { reason: t('vi', 'redo.hair_found') }), 'Lý do: Còn tóc')
  })
  it(':duration 자리표시는 분을 시간 문구로 바꾼다', () => {
    assert.equal(t('ko', 'finding.tooFast', { minutes: 14, baseline: 40 }), '14분 걸림 · 기준 40분')
    assert.equal(
      t('en', 'finding.lateCheckout', { overdueMinutes: 160, minutesUntilNext: 45 }),
      'Checkout 2 h 40 min late, next check-in in 45 min',
    )
  })
  it('고른 언어에 없거나 빈 문구는 ko로', () => {
    const partial = createT({ ko, en: { 'common.back': '' }, vi: {} })
    assert.equal(partial('en', 'common.back'), '뒤로')
    assert.equal(partial('vi', 'common.room', { name: '301' }), '301호')
  })
  it('사전에 없는 키는 키 그대로 (Object.prototype 이름도)', () => {
    assert.equal(t('en', 'item.unknown'), 'item.unknown')
    assert.equal(t('ko', 'toString'), 'toString')
  })
  it('빠진 값은 자리표시를 남긴다', () => {
    assert.equal(t('ko', 'common.room'), '{name}호')
    assert.equal(t('ko', 'finding.tooFast', { minutes: 14 }), '14분 걸림 · 기준 {baseline:duration}')
  })
  it('지원하지 않는 언어가 런타임에 들어와도 ko로', () => {
    assert.equal(t('fr' as never, 'common.back'), '뒤로')
  })
})

describe('규칙 결과 번역 (evaluateRoom → t)', () => {
  /** 규칙 6종이 모두 한 번씩 나오는 상황들 */
  function allFindings(): Finding[] {
    const staying = reservation({ id: 'res-0', checkIn: at(-24 * 60), checkOut: at(-160), guideDueAt: at(-25 * 60), guideSentAt: at(-25 * 60) })
    const next = reservation({ checkIn: at(45), guideDueAt: at(-20) })
    const burstFromFile = [evidence('bed', -1.5), evidence('bath', -1, 'file')]
    return [
      ...evaluateRoom(ctx({ reservations: [staying, next], task: task({ status: 'in_progress' }) })),
      ...evaluateRoom(ctx({ task: task({ evidence: [...burstFromFile, evidence('bath', -0.5)], checklist: lockChecklist(template, NOW) }) })),
      ...evaluateRoom(ctx({ task: task({ scan: { source: 'qr', startedAt: at(-14), endedAt: at(0) } }) })),
      ...evaluateRoom(ctx({ task: task({ scan: { source: 'qr', startedAt: at(-75), endedAt: at(0) } }) })),
    ]
  }

  it('상황 묶음이 규칙 6종을 모두 낸다', () => {
    assert.deepEqual([...new Set(allFindings().map((f) => f.ruleId))].sort(), [...RULE_IDS].sort())
  })
  it('세 언어 모두 제목과 내용에 남은 자리표시나 키가 없다', () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const f of allFindings()) {
        const title = t(locale, `rule.${f.ruleId}`)
        const body = t(locale, f.reasonKey, f.params)
        for (const text of [title, body]) assert.doesNotMatch(text, /[{}]|^(rule|finding)\./, `${locale} ${f.reasonKey}: ${text}`)
      }
    }
  })
  it('예: 입실 45분 전 미제출을 세 언어로', () => {
    const f = allFindings().find((x) => x.ruleId === 'arrival-risk')!
    assert.equal(t('ko', f.reasonKey, f.params), '입실까지 45분, 아직 청소 제출 없음')
    assert.equal(t('en', f.reasonKey, f.params), 'Check-in in 45 min, cleaning not submitted')
    assert.equal(t('vi', f.reasonKey, f.params), 'Còn 45 phút đến giờ nhận phòng, chưa nộp kết quả dọn')
  })
})
