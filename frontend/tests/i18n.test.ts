// 사전 완결성(키, 자리표시)과 t() 동작, 규칙 결과 번역 테스트.
// 규칙과 점검 항목은 백엔드(Kotlin)에 있으므로 그 소스에서 키를 모아 사전과 맞춰 본다(계약 테스트).

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { REDO_REASONS, ROOM_TYPES, RULE_IDS, SEVERITIES, TASK_STATUSES, type Finding } from '../src/api/types.ts'
import { actionKey } from '../src/features/manager/board.ts'
import { SUPPORTED_LOCALES } from '../src/lib/locale.ts'
import { en } from '../src/i18n/en.ts'
import { createT, formatDuration, hasMessage, t } from '../src/i18n/index.ts'
import { ko } from '../src/i18n/ko.ts'
import { vi } from '../src/i18n/vi.ts'

const dictionaries = { ko, en, vi } as const
const koKeys = Object.keys(ko).sort()

const BACKEND = new URL('../../backend/src/main/kotlin/com/roomproof/', import.meta.url)

/** 백엔드 소스 폴더에서 "prefix.이름" 꼴 문자열을 모은다 */
function keysInBackend(folder: string, prefix: string): Set<string> {
  const dir = new URL(folder, BACKEND)
  const keys = new Set<string>()
  const pattern = new RegExp(`"(${prefix}\\.\\w+)"`, 'g')
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.kt'))) {
    for (const [, key] of readFileSync(new URL(file, dir), 'utf8').matchAll(pattern)) keys.add(key)
  }
  return keys
}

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
  it('백엔드 규칙이 내는 reasonKey (Kotlin 소스에서 수집)', () => {
    const keys = keysInBackend('domain/rules/', 'finding')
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
    const seeded = keysInBackend('seed/', 'item')
    assert.ok(seeded.size >= 4, `시드 점검 항목이 너무 적다: ${[...seeded]}`)
    assert.deepEqual([...seeded].filter((k) => !hasMessage(k)), [])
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

describe('규칙 결과 번역 (서버 판정 → t)', () => {
  /** 규칙 7종이 내는 판정. 파라미터 이름은 backend domain/rules의 mapOf(...)와 같다 */
  const findings: Finding[] = [
    { ruleId: 'arrival-overdue', severity: 'risk', reasonKey: 'finding.arrivalOverdue', params: { reservationId: 'res-1', minutes: 20 } },
    { ruleId: 'arrival-overdue', severity: 'risk', reasonKey: 'finding.arrivalOverdueReview', params: { reservationId: 'res-1', minutes: 20 } },
    { ruleId: 'arrival-risk', severity: 'risk', reasonKey: 'finding.arrivalRisk', params: { reservationId: 'res-1', minutes: 45 } },
    { ruleId: 'guide-not-sent', severity: 'risk', reasonKey: 'finding.guideNotSent', params: { reservationId: 'res-1', overdueMinutes: 20 } },
    { ruleId: 'late-checkout', severity: 'warn', reasonKey: 'finding.lateCheckout', params: { overdueMinutes: 160, minutesUntilNext: 45 } },
    { ruleId: 'evidence-gaps', severity: 'warn', reasonKey: 'finding.evidenceMissing', params: { count: 1, version: 3 } },
    { ruleId: 'evidence-gaps', severity: 'warn', reasonKey: 'finding.evidenceFile', params: { count: 1 } },
    { ruleId: 'evidence-gaps', severity: 'warn', reasonKey: 'finding.evidenceBurst', params: { count: 3 } },
    { ruleId: 'too-fast', severity: 'warn', reasonKey: 'finding.tooFast', params: { minutes: 14, baseline: 40 } },
    { ruleId: 'too-slow', severity: 'info', reasonKey: 'finding.tooSlow', params: { minutes: 75, baseline: 30 } },
  ]

  it('목록이 백엔드 규칙의 reasonKey와 규칙 7종을 모두 덮는다', () => {
    assert.deepEqual([...new Set(findings.map((f) => f.reasonKey))].sort(), [...keysInBackend('domain/rules/', 'finding')].sort())
    assert.deepEqual([...new Set(findings.map((f) => f.ruleId))].sort(), [...RULE_IDS].sort())
  })
  it('세 언어 모두 제목과 내용에 남은 자리표시나 키가 없다', () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const f of findings) {
        const title = t(locale, `rule.${f.ruleId}`)
        const body = t(locale, f.reasonKey, f.params)
        const action = t(locale, actionKey(f))
        for (const text of [title, body, action]) assert.doesNotMatch(text, /[{}]|^(rule|finding|action)\./, `${locale} ${f.reasonKey}: ${text}`)
      }
    }
  })
  it('예: 입실 45분 전 미제출을 세 언어로', () => {
    const f = findings.find((x) => x.reasonKey === 'finding.arrivalRisk')!
    assert.equal(t('ko', f.reasonKey, f.params), '입실까지 45분, 아직 청소 제출 없음')
    assert.equal(t('en', f.reasonKey, f.params), 'Check-in in 45 min, cleaning not submitted')
    assert.equal(t('vi', f.reasonKey, f.params), 'Còn 45 phút đến giờ nhận phòng, chưa nộp kết quả dọn')
  })
  it('예: 입실 시각 20분 지남을 세 언어로', () => {
    const f = findings.find((x) => x.reasonKey === 'finding.arrivalOverdue')!
    assert.equal(t('ko', f.reasonKey, f.params), '입실 시각 20분 지남, 아직 청소 제출 없음')
    assert.equal(t('en', f.reasonKey, f.params), 'Check-in time passed 20 min ago, cleaning not submitted')
    assert.equal(t('vi', f.reasonKey, f.params), 'Đã quá giờ nhận phòng 20 phút, chưa nộp kết quả dọn')
  })
})
