// 청소 소요 시간과 객실 유형 기준 대비 비율 계산.

import type { RuleConfig } from './config.ts'
import type { CleaningTask, RoomType } from './types.ts'
import { minutesBetween } from '../lib/time.ts'

/** 스캔 시작부터 제출까지 걸린 분. 아직 제출 전이면 null */
export function taskDurationMinutes(task: CleaningTask): number | null {
  if (!task.scan?.endedAt) return null
  return minutesBetween(task.scan.startedAt, task.scan.endedAt)
}

/** 기준 소요 시간 대비 비율 (1 = 기준과 같음). 계산 불가면 null */
export function durationRatio(task: CleaningTask, roomType: RoomType, config: RuleConfig): number | null {
  const minutes = taskDurationMinutes(task)
  if (minutes === null) return null
  return minutes / config.baselineMinutes[roomType]
}
