// 점검표 고정: 작업을 시작할 때 템플릿을 복사해 두고, 판정은 그 복사본으로 한다.

import type { ChecklistItem, ChecklistSnapshot, ChecklistTemplate, CleaningTask, ScanSource } from './types.ts'

/** 템플릿을 복사해 고정본을 만든다. 템플릿을 나중에 고쳐도 고정본은 바뀌지 않는다 */
export function lockChecklist(template: ChecklistTemplate, now: Date): ChecklistSnapshot {
  return {
    templateId: template.id,
    version: template.version,
    items: template.items.map((item) => ({ ...item })),
    lockedAt: now.toISOString(),
  }
}

export interface StartInput {
  source: ScanSource
  template: ChecklistTemplate
  now: Date
}

/**
 * 문 앞 QR(또는 NFC)을 찍어 작업을 시작한다.
 * 처음 찍을 때만 시작 시각과 점검표를 고정한다. 다시 찍으면 이미 고정된 값은 그대로 둔다.
 */
export function startTask(task: CleaningTask, { source, template, now }: StartInput): CleaningTask {
  if (task.scan && task.checklist) return task
  return {
    ...task,
    status: task.status === 'assigned' ? 'in_progress' : task.status,
    scan: task.scan ?? { source, startedAt: now.toISOString() },
    checklist: task.checklist ?? lockChecklist(template, now),
  }
}

/** 판정에 쓸 항목. 고정본이 있으면 그것, 없으면(고정 이전 작업) 현재 템플릿, 둘 다 없으면 null */
export function checklistItems(task: CleaningTask, fallback?: ChecklistTemplate): ChecklistItem[] | null {
  return task.checklist?.items ?? fallback?.items ?? null
}
