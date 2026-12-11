// 서버가 거절한 이유를 청소자가 할 수 있는 일로 바꿔 말한다(청소자 언어로). 원문은 콘솔에 남긴다.

import { ApiError } from '../../api/client.ts'
import type { Locale } from '../../api/types.ts'
import { t } from '../../i18n/index.ts'

export function failureText(L: Locale, error: unknown): string {
  console.error(error)
  if (!(error instanceof ApiError)) return t(L, 'common.requestFailed')
  switch (error.code) {
    case 'not-assigned':
      return t(L, 'worker.notAssigned')
    case 'no-task':
      return t(L, 'worker.noTask')
    case 'already-submitted':
      return t(L, 'worker.alreadySubmitted')
    case 'not-found':
      return t(L, 'worker.scanFailed')
    case 'conflict':
    case 'not-in-progress':
    case 'unknown-item':
      return t(L, 'worker.conflict')
    default:
      return t(L, 'common.requestFailed')
  }
}
