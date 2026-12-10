// 규칙 6종과 evaluateRoom 정렬 테스트.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { arrivalRisk } from '../src/domain/rules/arrivalRisk.ts'
import { durationOutlier } from '../src/domain/rules/durationOutlier.ts'
import { evidenceGaps } from '../src/domain/rules/evidenceGaps.ts'
import { guideNotSent } from '../src/domain/rules/guideNotSent.ts'
import { evaluateRoom } from '../src/domain/rules/index.ts'
import { lateCheckout } from '../src/domain/rules/lateCheckout.ts'
import { lockChecklist } from '../src/domain/checklist.ts'
import { NOW, at, ctx, evidence, reservation, task, template } from './fixtures.ts'

describe('arrival-risk', () => {
  it('입실 60분 전인데 진행 중이면 위험', () => {
    const f = arrivalRisk(ctx({ reservations: [reservation({ checkIn: at(45) })], task: task({ status: 'in_progress' }) }))
    assert.equal(f.length, 1)
    assert.equal(f[0].severity, 'risk')
    assert.equal(f[0].params.minutes, 45)
  })
  it('작업이 아예 없어도 위험', () => {
    assert.equal(arrivalRisk(ctx({ reservations: [reservation({ checkIn: at(30) })] })).length, 1)
  })
  it('재청소 요청 상태도 미완료로 본다', () => {
    const f = arrivalRisk(ctx({ reservations: [reservation({ checkIn: at(30) })], task: task({ status: 'redo' }) }))
    assert.equal(f.length, 1)
  })
  it('제출됐으면 신호 없음', () => {
    assert.equal(arrivalRisk(ctx({ reservations: [reservation({ checkIn: at(30) })], task: task() })).length, 0)
  })
  it('입실까지 여유가 있으면 신호 없음', () => {
    const f = arrivalRisk(ctx({ reservations: [reservation({ checkIn: at(61) })], task: task({ status: 'assigned' }) }))
    assert.equal(f.length, 0)
  })
  it('이미 입실한 예약은 다음 입실로 보지 않는다', () => {
    assert.equal(arrivalRisk(ctx({ reservations: [reservation({ checkIn: at(-10) })] })).length, 0)
  })
})

describe('guide-not-sent', () => {
  it('예정 시각이 지났고 발송 기록이 없으면 위험', () => {
    const f = guideNotSent(ctx({ reservations: [reservation({ guideDueAt: at(-20) })] }))
    assert.equal(f.length, 1)
    assert.equal(f[0].params.overdueMinutes, 20)
  })
  it('발송했으면 신호 없음', () => {
    const r = reservation({ guideDueAt: at(-20), guideSentAt: at(-25) })
    assert.equal(guideNotSent(ctx({ reservations: [r] })).length, 0)
  })
  it('예정 시각 전이면 신호 없음', () => {
    assert.equal(guideNotSent(ctx({ reservations: [reservation({ guideDueAt: at(10) })] })).length, 0)
  })
  it('이미 끝난 숙박은 무시', () => {
    const r = reservation({ checkIn: at(-2000), checkOut: at(-60), guideDueAt: at(-2100) })
    assert.equal(guideNotSent(ctx({ reservations: [r] })).length, 0)
  })
  it('체크인 직후(유예 6시간 이내)에는 계속 위험', () => {
    const r = reservation({ checkIn: at(-60), guideDueAt: at(-240) })
    assert.equal(guideNotSent(ctx({ reservations: [r] })).length, 1)
  })
  it('체크인 후 유예 시간이 지나면 투숙 중이어도 신호 없음', () => {
    const r = reservation({ checkIn: at(-360), checkOut: at(1440), guideDueAt: at(-540) })
    assert.equal(guideNotSent(ctx({ reservations: [r] })).length, 0)
  })
})

describe('late-checkout', () => {
  const staying = reservation({ id: 'prev', checkIn: at(-1440), checkOut: at(-30), guideDueAt: at(-1500), guideSentAt: at(-1500) })
  it('미퇴실 + 다음 입실 90분 이내면 주의', () => {
    const f = lateCheckout(ctx({ reservations: [staying, reservation({ checkIn: at(80) })] }))
    assert.equal(f.length, 1)
    assert.deepEqual(f[0].params, { overdueMinutes: 30, minutesUntilNext: 80 })
  })
  it('퇴실 기록이 있으면 신호 없음', () => {
    const left = { ...staying, actualCheckOut: at(-40) }
    assert.equal(lateCheckout(ctx({ reservations: [left, reservation({ checkIn: at(80) })] })).length, 0)
  })
  it('다음 입실이 멀면 신호 없음', () => {
    assert.equal(lateCheckout(ctx({ reservations: [staying, reservation({ checkIn: at(200) })] })).length, 0)
  })
  it('다음 예약이 없으면 신호 없음', () => {
    assert.equal(lateCheckout(ctx({ reservations: [staying] })).length, 0)
  })
  it('직전 투숙은 퇴실했고 더 오래된 예약만 퇴실 기록이 없으면 신호 없음', () => {
    const old = reservation({ id: 'old', checkIn: at(-4320), checkOut: at(-2880), guideDueAt: at(-4400) })
    const left = { ...staying, actualCheckOut: at(-40) }
    const f = lateCheckout(ctx({ reservations: [old, left, reservation({ checkIn: at(80) })] }))
    assert.equal(f.length, 0)
  })
  it('예약 순서와 무관하게 직전 투숙의 지연 시간을 보고', () => {
    const old = reservation({ id: 'old', checkIn: at(-4320), checkOut: at(-2880), guideDueAt: at(-4400), actualCheckOut: at(-2900) })
    const f = lateCheckout(ctx({ reservations: [reservation({ checkIn: at(80) }), staying, old] }))
    assert.equal(f[0].params.overdueMinutes, 30)
  })
})

describe('evidence-gaps', () => {
  it('정상 작업은 신호 없음', () => {
    assert.equal(evidenceGaps(ctx({ task: task() })).length, 0)
  })
  it('항목 사진이 빠지면 누락 신호', () => {
    const f = evidenceGaps(ctx({ task: task({ evidence: [evidence('bed', -20), evidence('bath', -10)] }) }))
    assert.deepEqual(f.map((x) => [x.reasonKey, x.params.count]), [['finding.evidenceMissing', 1]])
  })
  it('파일 업로드 사진이 있으면 신호', () => {
    const ev = [evidence('bed', -25), evidence('bath', -15, 'file'), evidence('trash', -2)]
    const f = evidenceGaps(ctx({ task: task({ evidence: ev }) }))
    assert.deepEqual(f.map((x) => x.reasonKey), ['finding.evidenceFile'])
  })
  it('사진이 2분 안에 몰려 있으면 몰아찍기 신호', () => {
    const ev = [evidence('bed', -1.5), evidence('bath', -1), evidence('trash', -0.5)]
    const f = evidenceGaps(ctx({ task: task({ evidence: ev }) }))
    assert.deepEqual(f.map((x) => x.reasonKey), ['finding.evidenceBurst'])
  })
  it('제출 전 작업은 평가하지 않는다', () => {
    assert.equal(evidenceGaps(ctx({ task: task({ status: 'in_progress', evidence: [] }) })).length, 0)
  })
  it('시작한 뒤 템플릿에 항목이 늘어도 고정본 기준으로 판정 (누락 아님)', () => {
    const locked = task({ checklist: lockChecklist(template, NOW) })
    const v2 = { ...template, version: 2, items: [...template.items, { id: 'fridge', labelKey: 'item.fridge', referencePhotoId: 'ref-fridge' }] }
    assert.equal(evidenceGaps(ctx({ task: locked, template: v2 })).length, 0)
  })
  it('시작한 뒤 템플릿에서 항목이 빠져도 고정본 기준으로 누락을 잡고 버전을 남긴다', () => {
    const locked = task({ checklist: lockChecklist(template, NOW), evidence: [evidence('bed', -20), evidence('bath', -10)] })
    const v2 = { ...template, version: 2, items: template.items.filter((i) => i.id !== 'trash') }
    const f = evidenceGaps(ctx({ task: locked, template: v2 }))
    assert.deepEqual(f.map((x) => [x.reasonKey, x.params.count, x.params.version]), [['finding.evidenceMissing', 1, 1]])
  })
  it('승인했거나 재청소를 보낸 작업은 신호 없음 (매니저가 이미 봄)', () => {
    const gappy = { evidence: [evidence('bed', -20), evidence('bath', -10, 'file')] }
    assert.ok(evidenceGaps(ctx({ task: task(gappy) })).length > 0)
    for (const status of ['approved', 'redo'] as const) {
      assert.equal(evidenceGaps(ctx({ task: task({ ...gappy, status }) })).length, 0, status)
    }
  })
  it('고정본도 템플릿도 없으면 평가하지 않는다', () => {
    assert.equal(evidenceGaps(ctx({ task: task({ evidence: [] }), template: undefined })).length, 0)
  })
})

describe('too-fast / too-slow', () => {
  it('기준(30분)의 0.5배 미만이면 too-fast 주의', () => {
    const f = durationOutlier(ctx({ task: task({ scan: { source: 'qr', startedAt: at(-14), endedAt: at(0) } }) }))
    assert.equal(f[0].ruleId, 'too-fast')
    assert.equal(f[0].severity, 'warn')
    assert.deepEqual(f[0].params, { minutes: 14, baseline: 30 })
  })
  it('기준의 2배 초과면 too-slow 정보', () => {
    const f = durationOutlier(ctx({ task: task({ scan: { source: 'qr', startedAt: at(-61), endedAt: at(0) } }) }))
    assert.equal(f[0].ruleId, 'too-slow')
    assert.equal(f[0].severity, 'info')
  })
  it('경계값(정확히 0.5배, 2배)은 신호 없음', () => {
    for (const start of [-15, -60]) {
      const f = durationOutlier(ctx({ task: task({ scan: { source: 'qr', startedAt: at(start), endedAt: at(0) } }) }))
      assert.equal(f.length, 0)
    }
  })
  it('검토 대기일 때만: 승인·재청소 작업은 너무 빠르거나 느려도 신호 없음', () => {
    const fast = { scan: { source: 'qr' as const, startedAt: at(-10), endedAt: at(0) } }
    assert.equal(durationOutlier(ctx({ task: task(fast) })).length, 1)
    for (const status of ['approved', 'redo'] as const) {
      assert.equal(durationOutlier(ctx({ task: task({ ...fast, status }) })).length, 0, status)
    }
  })
  it('제출 전(endedAt 없음)은 계산하지 않는다', () => {
    assert.equal(durationOutlier(ctx({ task: task({ scan: { source: 'qr', startedAt: at(-5) } }) })).length, 0)
  })
})

describe('evaluateRoom', () => {
  it('여러 신호를 심각도순(risk → warn → info)으로 정렬', () => {
    const slowFileTask = task({
      scan: { source: 'qr', startedAt: at(-70), endedAt: at(0) },
      evidence: [evidence('bed', -60, 'file'), evidence('bath', -30), evidence('trash', -5)],
    })
    const f = evaluateRoom(ctx({ task: slowFileTask, reservations: [reservation({ guideDueAt: at(-5) })] }))
    assert.deepEqual(f.map((x) => x.ruleId), ['guide-not-sent', 'evidence-gaps', 'too-slow'])
  })
})
