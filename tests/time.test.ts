// 시간 유틸 테스트. noonOf는 실행 환경 시간대와 무관해야 한다 (TZ를 바꿔 실행해도 같은 결과).

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { addMinutes, noonOf } from '../src/lib/time.ts'

describe('noonOf', () => {
  it('KST 오후 체크인 → 같은 날 KST 정오(03:00Z)', () => {
    assert.equal(noonOf('2026-12-12T06:00:00.000Z'), '2026-12-12T03:00:00.000Z') // KST 15:00
  })
  it('UTC로는 전날인 KST 새벽 체크인도 KST 날짜 기준', () => {
    assert.equal(noonOf('2026-12-11T16:00:00.000Z'), '2026-12-12T03:00:00.000Z') // KST 12-12 01:00
  })
  it('KST 자정 직전은 그날 정오', () => {
    assert.equal(noonOf('2026-12-12T14:59:00.000Z'), '2026-12-12T03:00:00.000Z') // KST 23:59
  })
  it('오프셋을 바꾸면 해당 시간대 정오', () => {
    assert.equal(noonOf('2026-12-12T06:00:00.000Z', 0), '2026-12-12T12:00:00.000Z')
  })
})

describe('addMinutes', () => {
  it('분을 더하고 뺀다', () => {
    assert.equal(addMinutes('2026-12-12T05:00:00.000Z', 90), '2026-12-12T06:30:00.000Z')
    assert.equal(addMinutes('2026-12-12T05:00:00.000Z', -30), '2026-12-12T04:30:00.000Z')
  })
})
