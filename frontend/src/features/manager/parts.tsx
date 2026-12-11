'use client'
// 매니저 화면 조각: 소요 시간 막대, 목록 한 줄, 첫 연결 동안의 뼈대.

import type { Severity } from '../../api/types.ts'
import { formatDuration, t } from '../../i18n/index.ts'
import s from './manager.module.css'

const L = 'ko' as const

/** 기준 대비 소요 시간. 빠름 구간(기준×tooFast 미만)과 느림 구간(×tooSlow 초과)을 바탕에 깐다 */
export function DurationBar({ minutes, baseline, ratios }: { minutes: number; baseline: number; ratios: { tooFast: number; tooSlow: number } }) {
  const max = Math.max(baseline * ratios.tooSlow * 1.15, minutes * 1.05)
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`
  const ratio = minutes / baseline
  const verdict = ratio < ratios.tooFast ? 'fast' : ratio > ratios.tooSlow ? 'slow' : 'ok'
  const label = verdict === 'fast' ? t(L, 'rule.too-fast') : verdict === 'slow' ? t(L, 'rule.too-slow') : t(L, 'manager.withinBaseline')
  return (
    <div className={`rp-dur rp-dur--${verdict}`}>
      <div className="rp-dur__top">
        <span className="rp-dur__value">{formatDuration(L, minutes)}</span>
        <span className="rp-dur__base">{t(L, 'manager.baseline', { baseline })}</span>
        <span className={`rp-badge rp-badge--${verdict === 'fast' ? 'warn' : verdict === 'ok' ? 'positive' : 'neutral'} rp-dur__verdict`}>{label}</span>
      </div>
      <div className="rp-dur__track" role="img" aria-label={`${formatDuration(L, minutes)}, ${t(L, 'manager.baseline', { baseline })}`}>
        <span className="rp-dur__zone rp-dur__zone--fast" style={{ width: pct(baseline * ratios.tooFast) }} />
        <span className="rp-dur__zone rp-dur__zone--slow" style={{ left: pct(baseline * ratios.tooSlow) }} />
        <span className="rp-dur__fill" style={{ width: pct(minutes) }} />
        <span className="rp-dur__tick" style={{ left: pct(baseline) }} />
      </div>
    </div>
  )
}

export interface ListRowProps {
  severity?: Severity
  room: string
  title: string
  detail: string
  time?: string
  current: boolean
  onSelect(): void
  calmDotClass: string
  /** 실시간으로 바뀐 이벤트 번호. 바뀔 때마다 줄이 잠깐 밝아진다 */
  flashKey?: number
}

/** 목록 한 줄: 심각도 점, 호실, 제목, 내용, 오른쪽 시각 */
export function ListRow({ severity, room, title, detail, time, current, onSelect, calmDotClass, flashKey }: ListRowProps) {
  return (
    <button type="button" className={`rp-finding${severity ? ` rp-finding--${severity}` : ''}`} aria-current={current} onClick={onSelect}>
      {flashKey !== undefined && <span key={flashKey} className="rp-finding__flash" aria-hidden="true" />}
      <span className={severity ? 'rp-finding__dot' : calmDotClass} aria-hidden="true" />
      <span className="rp-finding__room">{room}</span>
      <span className="rp-finding__text">
        <span className="rp-finding__title">
          {severity && <span className="visually-hidden">{t(L, `severity.${severity}`)} · </span>}
          {title}
        </span>
        <span className="rp-finding__detail">{detail}</span>
      </span>
      {time && <span className="rp-finding__time">{time}</span>}
    </button>
  )
}

/** 첫 연결 동안 보이는 뼈대. 실제 화면과 같은 칸 구성이라 데이터가 와도 자리가 튀지 않는다 */
export function BoardSkeleton({ label }: { label: string }) {
  const bar = (width: string, height = 12) => <span className="rp-skel" style={{ width, height }} />
  return (
    <div className={s.shell} aria-busy="true">
      <aside className={s.side}>
        <div className={s.brand}>{bar('120px', 28)}</div>
        <div className={s.jump}>{bar('100%', 36)}{bar('100%', 36)}{bar('100%', 36)}</div>
      </aside>
      <main className={s.main}>
        <div className={s.surface}>
          <header className={s.header}>
            <div className={s.headerTitle} style={{ gap: 6 }}>{bar('140px', 18)}{bar('240px')}</div>
            <span className={`caption ${s.connDown}`} role="status"><span className={s.connDot} aria-hidden="true" />{label}</span>
          </header>
          <div className={s.columns}>
            <section className={s.list}>
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className={s.skelRow}>{bar('8px', 8)}{bar('36px', 14)}<span className={s.skelText}>{bar('60%')}{bar('85%')}</span></span>
              ))}
            </section>
            <section className={s.detail}>
              <div className={s.detailHead} style={{ gap: 10 }}>{bar('90px', 22)}{bar('200px', 28)}{bar('260px')}</div>
              <div className={s.detailBody}>{bar('100%', 72)}{bar('100%', 140)}</div>
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}
