// 표시 언어 결정: 저장된 선택 > 기기 언어(순서대로) > 기본값.

import type { Locale } from '../api/types.ts'

export const SUPPORTED_LOCALES: readonly Locale[] = ['ko', 'en', 'vi']
export const DEFAULT_LOCALE: Locale = 'ko'

/** 'vi-VN', 'EN_us' 같은 태그를 지원 언어로 매칭. 없으면 null */
export function matchLocale(tag: string, supported: readonly Locale[] = SUPPORTED_LOCALES): Locale | null {
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0]
  return supported.find((l) => l === primary) ?? null
}

export function resolveLocale(
  saved: string | null | undefined,
  deviceLangs: readonly string[],
  supported: readonly Locale[] = SUPPORTED_LOCALES,
): Locale {
  if (saved) {
    const fromSaved = matchLocale(saved, supported)
    if (fromSaved) return fromSaved
  }
  for (const tag of deviceLangs) {
    const match = matchLocale(tag, supported)
    if (match) return match
  }
  return DEFAULT_LOCALE
}

/** Accept-Language 헤더를 q값 순서의 태그 목록으로 변환 (서버 렌더링용) */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return []
  return header
    .split(',')
    .map((part) => {
      const [tag, ...rest] = part.trim().split(';')
      const q = rest.find((p) => p.trim().startsWith('q='))
      return { tag: tag.trim(), q: q ? Number(q.trim().slice(2)) : 1 }
    })
    .filter((x) => x.tag && !Number.isNaN(x.q) && x.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((x) => x.tag)
}
