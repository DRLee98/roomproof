// 매니저 결정: 승인과 재청소 요청. 상태를 바꾼 새 작업을 돌려주고, 할 수 없는 결정은 이유와 함께 거절한다.

import type { CleaningTask, RedoReason } from './types.ts'

export type ReviewError = 'not-submitted' | 'note-required'
export type ReviewResult = { ok: true; task: CleaningTask } | { ok: false; error: ReviewError }

/** 승인은 제출된 작업만 */
export function canApprove(task: CleaningTask): boolean {
  return task.status === 'submitted'
}

/** 재청소는 제출된 작업과, 승인 뒤 문제를 발견한 작업 */
export function canRequestRedo(task: CleaningTask): boolean {
  return task.status === 'submitted' || task.status === 'approved'
}

export function approveTask(task: CleaningTask, now: Date): ReviewResult {
  if (!canApprove(task)) return { ok: false, error: 'not-submitted' }
  return { ok: true, task: { ...task, status: 'approved', approvedAt: now.toISOString() } }
}

export interface RedoInput {
  reason: RedoReason
  note?: string // reason이 'other'일 때만 쓰고, 그때는 꼭 있어야 한다
  now: Date
}

export function requestRedo(task: CleaningTask, { reason, note, now }: RedoInput): ReviewResult {
  if (!canRequestRedo(task)) return { ok: false, error: 'not-submitted' }
  const trimmed = note?.trim()
  if (reason === 'other' && !trimmed) return { ok: false, error: 'note-required' }
  const { approvedAt: _approvedAt, ...rest } = task // 승인 뒤 재청소면 승인 시각을 지운다
  return {
    ok: true,
    task: {
      ...rest,
      status: 'redo',
      redo: { reason, ...(reason === 'other' && { note: trimmed }), requestedAt: now.toISOString() },
    },
  }
}
