'use client'
// 매니저 "오늘 입실 관제" 화면. 손님이 문 앞에 서기 전에 막아야 할 객실을 위에 올리고, 고른 객실의 근거와 결정을 오른쪽에 보여 준다.
// 판정은 저장하지 않고 화면을 그릴 때마다 지금 시각으로 다시 계산한다(1분마다 갱신).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { defaultConfig } from '../../domain/config.ts'
import { approveTask, canApprove, canRequestRedo, requestRedo } from '../../domain/review.ts'
import { REDO_REASONS, type CleaningTask, type RedoReason, type Severity } from '../../domain/types.ts'
import { DEMO_BRANCH_ID, buildSeed } from '../../data/seed.ts'
import type { Repository } from '../../data/repository.ts'
import { t } from '../../i18n/index.ts'
import { formatClock, minutesBetween } from '../../lib/time.ts'
import { Icon } from '../../ui/Icon.tsx'
import { useRepository } from '../RepositoryProvider.tsx'
import { buildBoard, photoPairs, summarizeTask, type BoardRow } from './board.ts'
import { loadSnapshot, type ManagerSnapshot } from './load.ts'
import s from './manager.module.css'
import { DurationBar, ListRow, StoredImage } from './parts.tsx'

const L = 'ko' as const
const config = defaultConfig
const TICK_MS = 60_000
const STALE_SEED_MINUTES = 6 * 60 // 데모 데이터가 이보다 오래되면 입실 시각이 많이 지났다고 알린다
const STACKED_QUERY = '(max-width: 1179px)' // manager.module.css의 세 칸 기준과 맞춘다
const MINUTES_LEFT_WITHIN = 120 // 입실이 이 안이면 목록에 "N분 남음", 그 밖은 시각으로 보인다

/** 저장소 오류는 원문(브라우저 영어 메시지) 대신 할 수 있는 일을 알려 주고, 원문은 콘솔에 남긴다 */
function storageFailed(error: unknown): string {
  console.error(error)
  return t(L, 'manager.storageFailed')
}

type Filter = 'all' | Severity
type Notice = { kind: 'done' | 'error'; text: string }

export function ManagerApp() {
  const state = useRepository()
  if (state.status === 'loading') return <p className={s.loading}>{t(L, 'manager.loading')}</p>
  return <ManagerBoard repo={state.repo} persistent={state.persistent} />
}

function ManagerBoard({ repo, persistent }: { repo: Repository; persistent: boolean }) {
  const [snapshot, setSnapshot] = useState<ManagerSnapshot>()
  const [now, setNow] = useState(() => new Date())
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string>()
  const [failure, setFailure] = useState<string>()

  const reload = useCallback(async () => {
    try {
      setSnapshot(await loadSnapshot(repo, DEMO_BRANCH_ID))
      setNow(new Date())
      setFailure(undefined)
    } catch (error) {
      setFailure(storageFailed(error))
    }
  }, [repo])

  useEffect(() => {
    void reload()
    const id = setInterval(() => setNow(new Date()), TICK_MS)
    return () => clearInterval(id)
  }, [reload])

  const board = useMemo(() => snapshot && buildBoard({ now, ...snapshot, config }), [snapshot, now])
  if (!snapshot || !board) return <p className={s.loading} role={failure ? 'alert' : undefined}>{failure ?? t(L, 'manager.loading')}</p>

  const attention = filter === 'all' ? board.attention : board.attention.filter((r) => r.severity === filter)
  const showCalm = filter === 'all'
  const all = [...board.attention, ...board.arriving, ...board.quiet]
  const selected = all.find((r) => r.room.id === selectedId) ?? attention[0] ?? board.arriving[0] ?? all[0]

  const select = (roomId: string) => {
    setSelectedId(roomId)
    // 목록과 상세가 위아래로 쌓인 화면에서는 고른 객실의 상세로 내려간다
    if (window.matchMedia(STACKED_QUERY).matches) {
      requestAnimationFrame(() => document.getElementById('detail')?.scrollIntoView({ block: 'start' }))
    }
  }

  const resetDemo = async () => {
    try {
      await repo.replaceAll(buildSeed(new Date()))
    } catch (error) {
      return setFailure(storageFailed(error))
    }
    setSelectedId(undefined)
    await reload()
  }
  const seededMinutesAgo = snapshot.seededAt ? minutesBetween(snapshot.seededAt, now) : 0

  return (
    <div className={s.shell}>
      <aside className={s.side} aria-label={t(L, 'manager.branch')}>
        <div className={s.brand}>
          <span className={s.brandMark}><Icon name="door" size={16} /></span>
          <span className={s.brandText}>
            <span className="label-md">roomproof</span>
            <span className={`caption ${s.muted}`}>{t(L, 'manager.branch')}</span>
          </span>
        </div>

        <nav className={s.jump} aria-label={t(L, 'manager.roomList')}>
          <a className={s.jumpItem} href="#attention">
            <Icon name="alert" size={18} /> {t(L, 'manager.sectionAttention')}
            <span className={board.counts.risk > 0 ? s.jumpCountRisk : s.jumpCount}>{board.counts.attention}</span>
          </a>
          <a className={s.jumpItem} href="#arriving">
            <Icon name="clock" size={18} /> {t(L, 'manager.sectionArriving')}
            <span className={s.jumpCount}>{board.arriving.length}</span>
          </a>
          <a className={s.jumpItem} href="#quiet">
            <Icon name="bed" size={18} /> {t(L, 'manager.sectionQuiet')}
            <span className={s.jumpCount}>{board.quiet.length}</span>
          </a>
        </nav>

        <Team snapshot={snapshot} />

        <div className={s.sideFoot}>
          {failure && <p className={s.notice} role="alert">{failure}</p>}
          {!persistent && <p className={s.notice} role="status">{t(L, 'manager.memoryFallback')}</p>}
          {persistent && snapshot.seededAt && seededMinutesAgo > STALE_SEED_MINUTES && (
            <p className={s.notice} role="status">{t(L, 'manager.staleSeed', { time: formatClock(snapshot.seededAt) })}</p>
          )}
          <button type="button" className="rp-btn rp-btn--quiet rp-btn--sm" onClick={() => void resetDemo()}>
            <Icon name="redo" size={16} /> {t(L, 'manager.reset')}
          </button>
        </div>
      </aside>

      <main className={s.main}>
        <div className={s.surface}>
          <header className={s.header}>
            <div className={s.headerTitle}>
              <h1 className="title-md" style={{ margin: 0 }}>{t(L, 'manager.title')}</h1>
              <span className={`caption ${s.muted}`}>{t(L, 'manager.summary', board.counts)}</span>
            </div>
            <div className={s.filters} role="group" aria-label={t(L, 'manager.order')}>
              {(['all', 'risk', 'warn', 'info'] as const).map((f) => (
                <button key={f} type="button" className="rp-btn rp-btn--quiet rp-btn--sm" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === 'all' ? t(L, 'manager.filterAll', { count: all.length }) : `${t(L, `severity.${f}`)} ${board.counts[f]}`}
                </button>
              ))}
            </div>
            <time className={`label-md ${s.clock}`} dateTime={now.toISOString()}>{formatClock(now)}</time>
          </header>

          <div className={s.columns}>
            <section className={s.list} aria-label={t(L, 'manager.roomList')}>
              <h2 id="attention" className={`label-sm ${s.sectionTitle}`}>
                <span>{t(L, 'manager.sectionAttention')}</span><span>{attention.length}</span>
              </h2>
              {attention.length === 0 && <p className={s.empty}>{t(L, 'manager.noExceptions')}</p>}
              {attention.map((row) => (
                <ListRow
                  key={row.room.id}
                  severity={row.severity}
                  room={row.room.name}
                  title={findingTitle(row)}
                  detail={t(L, row.findings[0].reasonKey, row.findings[0].params)}
                  time={arrivalLabel(row)}
                  current={row.room.id === selected?.room.id}
                  onSelect={() => select(row.room.id)}
                  calmDotClass={s.calmDot}
                />
              ))}
              {showCalm && (
                <>
                  <h2 id="arriving" className={`label-sm ${s.sectionTitle}`}>
                    <span>{t(L, 'manager.sectionArriving')}</span><span>{board.arriving.length}</span>
                  </h2>
                  {board.arriving.map((row) => (
                    <CalmRow key={row.room.id} row={row} current={row.room.id === selected?.room.id} onSelect={() => select(row.room.id)} />
                  ))}
                  <h2 id="quiet" className={`label-sm ${s.sectionTitle}`}>
                    <span>{t(L, 'manager.sectionQuiet')}</span><span>{board.quiet.length}</span>
                  </h2>
                  {board.quiet.map((row) => (
                    <CalmRow key={row.room.id} row={row} current={row.room.id === selected?.room.id} onSelect={() => select(row.room.id)} />
                  ))}
                </>
              )}
            </section>

            {selected && <Detail key={selected.room.id} row={selected} now={now} repo={repo} onSaved={reload} />}
          </div>
        </div>
      </main>
    </div>
  )
}

function findingTitle(row: BoardRow): string {
  const title = t(L, `rule.${row.findings[0].ruleId}`)
  const rest = row.findings.length - 1
  return rest > 0 ? t(L, 'manager.moreFindings', { title, count: rest }) : title
}

function arrivalLabel(row: BoardRow): string | undefined {
  if (!row.arrival || row.minutesToArrival === undefined) return undefined
  return row.minutesToArrival <= MINUTES_LEFT_WITHIN ? t(L, 'manager.minutesLeft', { minutes: row.minutesToArrival }) : formatClock(row.arrival.checkIn)
}

function CalmRow({ row, current, onSelect }: { row: BoardRow; current: boolean; onSelect(): void }) {
  return (
    <ListRow
      room={row.room.name}
      title={row.task ? t(L, `status.${row.task.status}`) : t(L, 'manager.noTask')}
      detail={row.worker?.name ?? t(L, 'manager.unassigned')}
      time={row.arrival && formatClock(row.arrival.checkIn)}
      current={current}
      onSelect={onSelect}
      calmDotClass={s.calmDot}
    />
  )
}

function Team({ snapshot }: { snapshot: ManagerSnapshot }) {
  const roomName = (id: string) => snapshot.rooms.find((r) => r.id === id)?.name ?? id
  return (
    <section aria-labelledby="team-title">
      <h2 id="team-title" className={`label-sm ${s.groupTitle}`}>
        <span>{t(L, 'manager.team')}</span>
      </h2>
      {snapshot.workers.map((w) => {
        const mine = snapshot.tasks.filter((task) => task.workerId === w.id)
        const done = mine.filter((task) => task.status === 'submitted' || task.status === 'approved').length
        const active = mine.find((task) => task.status === 'in_progress' || task.status === 'redo')
        return (
          <div key={w.id} className={s.mate}>
            <span className="rp-ava" aria-hidden="true">{w.name.slice(0, 1)}</span>
            <span className={s.mateBody}>
              <span className="label-sm">{w.name}</span>
              <span className={s.mateSub}>
                {t(L, 'manager.teamProgress', { done, total: mine.length })}
                {active && ` · ${t(L, 'common.room', { name: roomName(active.roomId) })} ${t(L, `status.${active.status}`)}`}
              </span>
            </span>
          </div>
        )
      })}
    </section>
  )
}

function Detail({ row, now, repo, onSaved }: { row: BoardRow; now: Date; repo: Repository; onSaved(): Promise<void> }) {
  const { room, task, worker, arrival, previous, findings, template } = row
  const [reason, setReason] = useState<RedoReason>()
  const [note, setNote] = useState('')
  const [notice, setNotice] = useState<Notice>()
  const [saving, setSaving] = useState(false)

  const roomLabel = t(L, 'common.room', { name: room.name })
  const summary = task && summarizeTask(task, room, config)

  const save = async (next: CleaningTask, done: string) => {
    setSaving(true)
    try {
      await repo.saveTask(next)
      setReason(undefined)
      setNote('')
      setNotice({ kind: 'done', text: done })
      await onSaved()
    } catch (error) {
      setNotice({ kind: 'error', text: storageFailed(error) })
    } finally {
      setSaving(false)
    }
  }
  const onApprove = () => {
    if (!task) return
    const r = approveTask(task, new Date())
    if (r.ok) void save(r.task, t(L, 'manager.approved'))
  }
  const onRedo = () => {
    if (!task || !reason) return
    const r = requestRedo(task, { reason, note, now: new Date() })
    if (!r.ok) return setNotice({ kind: 'error', text: r.error === 'note-required' ? t(L, 'manager.noteRequired') : t(L, 'manager.pickReason') })
    void save(r.task, t(L, 'manager.redoSent', { room: roomLabel }))
  }

  const decidable = task && (canApprove(task) || canRequestRedo(task))

  return (
    <section id="detail" className={s.detail} aria-labelledby="detail-title">
      <div className={s.detailHead}>
        <div className={s.badges}>
          {row.severity && (
            <span className={`rp-badge rp-badge--${row.severity}`}><span className="rp-badge__dot" />{t(L, `severity.${row.severity}`)}</span>
          )}
          <span className={`rp-badge rp-badge--${task?.status === 'approved' ? 'positive' : task?.status === 'submitted' ? 'brand' : 'neutral'}`}>
            {task ? t(L, `status.${task.status}`) : t(L, 'manager.noTask')}
          </span>
        </div>
        <h2 id="detail-title" className="title-lg" style={{ margin: 0 }}>
          {roomLabel} <span className={s.muted} style={{ fontWeight: 500 }}>· {t(L, `roomType.${room.type}`)}</span>
        </h2>
        <span className={`body-md ${s.muted}`}>
          {worker?.name ?? t(L, 'manager.unassigned')}
          {arrival && ` · ${t(L, 'manager.checkInAt', { time: formatClock(arrival.checkIn) })}`}
          {row.minutesToArrival !== undefined && row.minutesToArrival >= 0 && ` · ${t(L, 'manager.minutesLeft', { minutes: row.minutesToArrival })}`}
        </span>
      </div>

      <div className={s.detailBody}>
        {findings.length > 0 && (
          <ul className={s.findings}>
            {findings.map((f, i) => (
              <li key={`${f.ruleId}-${i}`} className={s.findingItem}>
                <span className={`${s.findingDot} ${s[`dot_${f.severity}`]}`} aria-hidden="true" />
                <span className={s.findingText}>
                  <span className="label-md">
                    <span className="visually-hidden">{t(L, `severity.${f.severity}`)} · </span>
                    {t(L, `rule.${f.ruleId}`)} · <span style={{ fontWeight: 400 }}>{t(L, f.reasonKey, f.params)}</span>
                  </span>
                  <span className={`body-md ${s.action}`}>{t(L, 'manager.whatToDo')}: {t(L, `action.${f.ruleId}`)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className={s.facts}>
          <div className={s.fact}>
            <h3 className={`label-sm ${s.factLabel}`} style={{ margin: 0 }}>{t(L, 'manager.reservation')}</h3>
            <ul className={s.rows}>
              <li className={s.rowLine}>
                <span className={s.rowKey}>{t(L, 'manager.nextCheckIn')}</span>
                <span>{arrival ? formatClock(arrival.checkIn) : t(L, 'manager.noCheckIn')}</span>
              </li>
              {previous && (
                <li className={s.rowLine}>
                  <span className={s.rowKey}>{t(L, 'manager.previousGuest')}</span>
                  {previous.actualCheckOut ? (
                    <span>{t(L, 'manager.leftAt', { time: formatClock(previous.actualCheckOut) })}</span>
                  ) : (
                    <span className={new Date(previous.checkOut) < now ? s.rowWarn : undefined}>
                      {t(L, 'manager.notLeft', { time: formatClock(previous.checkOut) })}
                    </span>
                  )}
                </li>
              )}
              {arrival && (
                <li className={s.rowLine}>
                  <span className={s.rowKey}>{t(L, 'manager.guide')}</span>
                  {arrival.guideSentAt ? (
                    <span>{t(L, 'manager.guideSent', { time: formatClock(arrival.guideSentAt) })}</span>
                  ) : (
                    <span className={new Date(arrival.guideDueAt) < now ? s.rowWarn : undefined}>
                      {t(L, 'manager.guideNotSent', { time: formatClock(arrival.guideDueAt) })}
                    </span>
                  )}
                </li>
              )}
            </ul>
          </div>

          <div className={s.fact}>
            <h3 className={`label-sm ${s.factLabel}`} style={{ margin: 0 }}>{t(L, 'manager.timeline')}</h3>
            {task ? <Timeline task={task} /> : <span className={`body-md ${s.muted}`}>{t(L, 'manager.noTask')}</span>}
            {summary?.minutes !== undefined && <DurationBar minutes={summary.minutes} baseline={summary.baseline} config={config} />}
          </div>
        </div>

        {task && (
          <section aria-labelledby="compare-title" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <h3 id="compare-title" className="title-md" style={{ margin: 0 }}>{t(L, 'manager.compare')}</h3>
            <div className={s.photos}>
              {photoPairs(task, template).map(({ item, evidence }) => {
                const label = t(L, item.labelKey)
                const flagged = evidence?.capturedVia === 'file'
                return (
                  <figure key={item.id} className={s.slot}>
                    <figcaption className={s.slotHead}>
                      <span className="label-md">{label}</span>
                      <span className={`caption ${s.muted}`}>{t(L, `${item.labelKey}.hint`)}</span>
                    </figcaption>
                    <div className={s.pair}>
                      <div className="rp-ph">
                        <StoredImage repo={repo} photoId={item.referencePhotoId} alt={`${label} ${t(L, 'worker.reference')}`} />
                        <span className="rp-ph__tag">{t(L, 'worker.reference')}</span>
                      </div>
                      {evidence ? (
                        <div className={`rp-ph${flagged ? ' rp-ph--flagged' : ''}`}>
                          <StoredImage repo={repo} photoId={evidence.photoId} alt={`${label} ${t(L, 'manager.taken')}`} />
                          <span className="rp-ph__tag">{t(L, 'manager.taken')}</span>
                          {flagged && <span className="rp-ph__tag rp-ph__tag--right"><Icon name="image" size={14} /> {t(L, 'manager.fromFile')}</span>}
                          <span className="rp-ph__stamp">{formatClock(evidence.capturedAt)}</span>
                        </div>
                      ) : (
                        <div className={`rp-ph${task.status === 'submitted' ? ' rp-ph--missing' : ''}`}>
                          <span className="rp-ph__empty"><Icon name="image" size={22} />{t(L, 'manager.noPhoto')}</span>
                        </div>
                      )}
                    </div>
                  </figure>
                )
              })}
            </div>
          </section>
        )}
      </div>

      {decidable && (
        <div className={s.foot}>
          <div className={s.footMain}>
            <fieldset className="rp-reasons">
              <legend className="rp-reasons__label">{t(L, 'manager.pickReason')}</legend>
              <div className="rp-reasons__list" role="radiogroup">
                {REDO_REASONS.map((r) => (
                  <button key={r} type="button" role="radio" className="rp-chip" aria-checked={reason === r} disabled={!canRequestRedo(task)} onClick={() => setReason(reason === r ? undefined : r)}>
                    {t(L, `redo.${r}`)}
                  </button>
                ))}
              </div>
            </fieldset>
            {reason === 'other' && (
              <label style={{ display: 'contents' }}>
                <span className="visually-hidden">{t(L, 'manager.notePlaceholder')}</span>
                <textarea className={s.note} value={note} placeholder={t(L, 'manager.notePlaceholder')} onChange={(e) => setNote(e.target.value)} maxLength={200} />
              </label>
            )}
            <p className={`caption ${notice?.kind === 'done' ? s.statusDone : notice?.kind === 'error' ? s.statusError : s.status}`} role="status">{notice?.text}</p>
          </div>
          <div className={s.footButtons}>
            <button type="button" className="rp-btn rp-btn--secondary rp-btn--md" disabled={saving || !reason || !canRequestRedo(task)} onClick={onRedo}>
              <Icon name="redo" size={18} /> {t(L, 'manager.requestRedo')}
            </button>
            {canApprove(task) && (
              <button type="button" className="rp-btn rp-btn--primary rp-btn--md" disabled={saving} onClick={onApprove}>
                <Icon name="check" size={18} /> {t(L, 'manager.approve')}
              </button>
            )}
          </div>
        </div>
      )}
      {!decidable && notice && (
        <div className={s.foot}><p className={`caption ${s.statusDone}`} role="status">{notice.text}</p></div>
      )}
    </section>
  )
}

function Timeline({ task }: { task: CleaningTask }) {
  const events: { at: string; text: string }[] = []
  if (task.scan) events.push({ at: task.scan.startedAt, text: t(L, 'manager.started') })
  const shots = [...task.evidence].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  if (shots.length > 0) events.push({ at: shots[0].capturedAt, text: t(L, 'manager.photosTaken', { count: shots.length }) })
  if (task.scan?.endedAt) events.push({ at: task.scan.endedAt, text: t(L, 'manager.submittedEvent') })
  if (task.approvedAt) events.push({ at: task.approvedAt, text: t(L, 'manager.approvedEvent') })
  if (task.redo) {
    const reason = t(L, `redo.${task.redo.reason}`)
    events.push({ at: task.redo.requestedAt, text: t(L, 'manager.redoEvent', { reason: task.redo.note ? `${reason} "${task.redo.note}"` : reason }) })
  }
  events.sort((a, b) => a.at.localeCompare(b.at))
  if (events.length === 0) return <span className={`body-md ${s.muted}`}>{t(L, 'status.assigned')}</span>
  return (
    <ol className={s.rows}>
      {events.map((e, i) => (
        <li key={i} className={s.rowLine}>
          <time className={s.timeKey} dateTime={e.at}>{formatClock(e.at)}</time>
          <span>{e.text}</span>
        </li>
      ))}
    </ol>
  )
}
