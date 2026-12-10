// 규칙 임계값과 객실 유형별 기준 소요 시간. 모두 가정값이며 운영 데이터로 보정해야 한다.

import type { RoomType } from './types.ts'

export interface RuleConfig {
  baselineMinutes: Record<RoomType, number> // 객실 유형별 기준 청소 시간
  arrivalRiskMinutes: number // 다음 입실까지 이 시간 이하이고 미제출이면 위험
  lateCheckoutWindowMinutes: number // 미퇴실 상태에서 다음 입실까지 이 시간 이하면 주의
  guideAlertGraceMinutes: number // 안내 미발송 경보를 체크인 시각 이후 이 시간까지만 유지
  tooFastRatio: number // 기준 대비 이 비율 미만이면 너무 빠름
  tooSlowRatio: number // 기준 대비 이 비율 초과면 너무 느림
  minEvidenceSpanMinutes: number // 사진 촬영이 이 시간 안에 몰려 있으면 몰아찍기 의심
  minEvidenceCountForSpan: number // 몰아찍기 판단에 필요한 최소 사진 수
}

export const defaultConfig: RuleConfig = {
  baselineMinutes: { studio: 30, twin: 40, suite: 60 },
  arrivalRiskMinutes: 60,
  lateCheckoutWindowMinutes: 90,
  guideAlertGraceMinutes: 360,
  tooFastRatio: 0.5,
  tooSlowRatio: 2,
  minEvidenceSpanMinutes: 2,
  minEvidenceCountForSpan: 3,
}
