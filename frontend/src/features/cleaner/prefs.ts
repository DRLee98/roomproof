// 이 기기에 기억하는 청소자 설정: 누구인지, 어떤 언어인지. 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)에서도 화면은 동작한다.

import type { Locale } from '../../api/types.ts'
import { resolveLocale } from '../../lib/locale.ts'

const WORKER_KEY = 'roomproof.worker'
const LOCALE_KEY = 'roomproof.locale'

export interface CleanerPrefs {
  workerId?: string
  locale: Locale
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | undefined) {
  try {
    if (value === undefined) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // 저장 못 해도 이번 화면에서는 고른 값으로 계속 간다
  }
}

export function loadPrefs(): CleanerPrefs {
  return { workerId: read(WORKER_KEY) ?? undefined, locale: resolveLocale(read(LOCALE_KEY), navigator.languages ?? [navigator.language]) }
}

export function savePrefs(prefs: CleanerPrefs): CleanerPrefs {
  write(WORKER_KEY, prefs.workerId)
  write(LOCALE_KEY, prefs.locale)
  return prefs
}
