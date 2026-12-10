// 언어 결정과 Accept-Language 해석 테스트.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { matchLocale, parseAcceptLanguage, resolveLocale } from '../src/domain/locale.ts'

describe('resolveLocale', () => {
  it('저장된 선택이 기기 언어보다 우선', () => {
    assert.equal(resolveLocale('en', ['vi-VN']), 'en')
  })
  it('저장값이 없으면 기기 언어를 순서대로 확인', () => {
    assert.equal(resolveLocale(null, ['zh-CN', 'vi-VN', 'en-US']), 'vi')
  })
  it('저장값이 지원 밖이면 기기 언어로 넘어간다', () => {
    assert.equal(resolveLocale('fr', ['en-GB']), 'en')
  })
  it('아무것도 맞지 않으면 한국어', () => {
    assert.equal(resolveLocale(undefined, ['zh-CN', 'ne-NP']), 'ko')
  })
})

describe('matchLocale', () => {
  it('대소문자와 구분자 차이를 흡수', () => {
    assert.equal(matchLocale('VI_vn'), 'vi')
    assert.equal(matchLocale(' en '), 'en')
  })
  it('지원하지 않으면 null', () => {
    assert.equal(matchLocale('km-KH'), null)
  })
})

describe('parseAcceptLanguage', () => {
  it('q값 높은 순으로 정렬하고 q=0은 제외', () => {
    assert.deepEqual(parseAcceptLanguage('ko;q=0.5, vi-VN, en;q=0.8, fr;q=0'), ['vi-VN', 'en', 'ko'])
  })
  it('빈 값이면 빈 배열', () => {
    assert.deepEqual(parseAcceptLanguage(null), [])
  })
})
