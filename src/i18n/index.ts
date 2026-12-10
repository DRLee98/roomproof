// 문구 조회. 고른 언어에 없거나 비어 있으면 ko로, ko에도 없는 키는 키 그대로 보여 준다(빈칸보다 찾기 쉽다).

import type { Locale } from '../domain/types.ts'
import { en } from './en.ts'
import { ko, type MessageKey, type Messages } from './ko.ts'
import { vi } from './vi.ts'

export type { MessageKey, Messages }
export type Params = Readonly<Record<string, string | number>>
export type Dictionaries = { ko: Messages } & Partial<Record<Exclude<Locale, 'ko'>, Partial<Messages>>>
/** 사전 키는 자동 완성되고, Finding.reasonKey나 labelKey 같은 데이터 문자열도 받는다 */
export type Key = MessageKey | (string & {})

const PLACEHOLDER = /\{(\w+)(?::(\w+))?\}/g

const DURATION_UNITS: Record<Locale, { hour: string; minute: string }> = {
  ko: { hour: '시간', minute: '분' },
  en: { hour: ' h', minute: ' min' },
  vi: { hour: ' giờ', minute: ' phút' },
}

/** 분을 "1시간 15분", "1 h 15 min", "1 giờ 15 phút"처럼. 방향(남음, 늦음)은 문구가 말하므로 부호는 버린다. 숫자가 아니면 '-' */
export function formatDuration(locale: Locale, minutes: number): string {
  if (!Number.isFinite(minutes)) return '-'
  const total = Math.round(Math.abs(minutes))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  const unit = DURATION_UNITS[locale] ?? DURATION_UNITS.ko
  if (hours === 0) return `${rest}${unit.minute}`
  if (rest === 0) return `${hours}${unit.hour}`
  return `${hours}${unit.hour} ${rest}${unit.minute}`
}

/** 사전에 있는 키인지. labelKey + '.hint'처럼 없을 수도 있는 키를 확인할 때 */
export function hasMessage(key: string): key is MessageKey {
  return Object.hasOwn(ko, key)
}

/** 자기 키만 본다. 'toString' 같은 키가 Object.prototype의 함수를 집지 않게 */
function own(dictionary: Partial<Messages> | undefined, key: string): string | undefined {
  return dictionary && Object.hasOwn(dictionary, key) ? dictionary[key as MessageKey] : undefined
}

/** 사전을 받아 t를 만든다. 테스트에서 빠진 번역을 흉내 낼 때 쓴다 */
export function createT(dictionaries: Dictionaries) {
  return function t(locale: Locale, key: Key, params: Params = {}): string {
    const template = own(dictionaries[locale], key) || own(dictionaries.ko, key) || key
    return template.replace(PLACEHOLDER, (whole, name: string, format: string | undefined) => {
      const value = Object.hasOwn(params, name) ? params[name] : undefined
      if (value === undefined) return whole // 빠진 값은 자리표시를 남겨 화면에서 바로 보이게
      if (format === 'duration' && Number.isFinite(Number(value))) return formatDuration(locale, Number(value))
      return String(value)
    })
  }
}

export const t = createT({ ko, en, vi })
