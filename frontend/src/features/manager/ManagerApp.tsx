'use client'
// 매니저 "오늘 입실 관제" 화면. 손님이 문 앞에 서기 전에 막아야 할 객실을 위에 올리고, 고른 객실의 근거와 결정을 오른쪽에 보여 준다.
// 판정은 서버가 계산해 웹소켓으로 보낸다. 청소자가 사진을 올리거나 제출하면 그 객실 줄만 바뀌고 잠깐 강조된다.

import { useEffect, useState } from 'react'
import { ApiError, api } from '../../api/client.ts'
import { DEMO_BRANCH_ID, REDO_REASONS, type BoardEvent, type CleaningTask, type RedoReason, type Severity } from '../../api/types.ts'
import { t } from '../../i18n/index.ts'
import { formatClock } from '../../lib/time.ts'
import { serverNow, type LiveBoard } from '../../live/boardState.ts'
import { useLiveBoard, type Connection } from '../../live/useLiveBoard.ts'
import { Icon } from '../../ui/Icon.tsx'
import { actionKeys, buildBoard, guidePending, photoPairs, summarizeTask, type BoardRow } from './board.ts'
import s from './manager.module.css'
import { Photo } from '../../ui/Photo.tsx'
import { BoardSkeleton, DurationBar, ListRow } from './parts.tsx'

const L = 'ko' as const
const TICK_MS = 30_000 // 남은 시간 표시 갱신
const STALE_SEED_MINUTES = 6 * 60 // 데모 데이터가 이보다 오래되면 입실 시각이 많이 지났다고 알린다
const STACKED_QUERY = '(max-width: 1179px)' // manager.module.css의 세 칸 기준과 맞춘다
const MINUTES_LEFT_WITHIN = 120 // 입실이 이 안이면 목록에 "N분 남음", 그 밖은 시각으로 보인다

type Filter = 'all' | Severity
type Notice = { kind: 'done' | 'error'; text: string }

/** 서버가 거절한 이유를 매니저가 할 수 있는 일로 바꿔 말한다. 원문은 콘솔에 남긴다 */
function failureText(error: unknown): string {
  console.error(error)
  if (!(error instanceof ApiError)) return t(L, 'common.requestFailed')
  if (error.code === 'note-required') return t(L, 'manager.noteRequired')
  if (error.code === 'items-required') return t(L, 'manager.itemsRequired')
  // 다른 매니저가 먼저 결정했거나 청소자가 그사이 상태를 바꿨다. 화면은 웹소켓으로 이미 최신이다
  if (error.code === 'conflict' || error.code === 'not-submitted') return t(L, 'manager.conflict')
  return t(L, 'common.requestFailed')
}

export function ManagerApp() {
  const live = useLiveBoard(DEMO_BRANCH_ID)
  if (!live.board) return <BoardSkeleton label={t(L, live.connection === 'reconnecting' ? 'live.reconnecting' : 'live.connecting')} />
  return <ManagerBoard live={live.board} connection={live.connection} receive={live.receive} />
}

function useServerClock(live: LiveBoard): Date {
  const [localNow, setLocalNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setLocalNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [])
  return serverNow(live, localNow)
}

function ManagerBoard({ live, connection, receive }: { live: LiveBoard; connection: Connection; receive(event: BoardEvent): void }) {
  const now = useServerClock(live)
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string>()
  const [failure, setFailure] = useState<string>()
  const [resetting, setResetting] = useState(false)

  const { snapshot } = live
  const board = buildBoard({ now, rooms: Object.values(live.rooms), templates: snapshot.templates, workers: snapshot.workers })
  const attention = filter === 'all' ? board.attention : board.attention.filter((r) => r.severity === filter)
  const showCalm = filter === 'all'
  const all = [...board.attention, ...board.arriving, ...board.quiet]
  const selected = all.find((r) => r.room.id === selectedId) ?? attention[0] ?? board.arriving[0] ?? all[0]
  const guideRows = guidePending(board)

  const select = (roomId: string) => {
    setSelectedId(roomId)
    // 목록과 상세가 위아래로 쌓인 화면에서는 고른 객실의 상세로 내려간다
    if (window.matchMedia(STACKED_QUERY).matches) {
      requestAnimationFrame(() => document.getElementById('detail')?.scrollIntoView({ block: 'start' }))
    }
  }

  const resetDemo = async () => {
    setResetting(true)
    try {
      receive(await api.resetDemo())
      setSelectedId(undefined)
      setFailure(undefined)
    } catch (error) {
      setFailure(failureText(error))
    } finally {
      setResetting(false)
    }
  }
  const seededMinutesAgo = snapshot.seededAt ? (now.getTime() - Date.parse(snapshot.seededAt)) / 60_000 : 0
  const rowProps = (row: BoardRow) => ({
    current: row.room.id === selected?.room.id,
    onSelect: () => select(row.room.id),
    flashKey: live.changedAt[row.room.id],
  })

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

        <Team live={live} />

        <div className={s.sideFoot}>
          {failure && <p className={s.notice} role="alert">{failure}</p>}
          {snapshot.seededAt && seededMinutesAgo > STALE_SEED_MINUTES && (
            <p className={s.notice} role="status">{t(L, 'manager.staleSeed', { time: formatClock(snapshot.seededAt) })}</p>
          )}
          <button type="button" className="rp-btn rp-btn--quiet rp-btn--sm" disabled={resetting} onClick={() => void resetDemo()}>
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
            <ConnectionBadge connection={connection} />
            <time className={`label-md ${s.clock}`} dateTime={now.toISOString()}>{formatClock(now)}</time>
          </header>

          {guideRows.length > 0 && <GuideBar rows={guideRows} flashKey={guideRows.map((r) => live.changedAt[r.room.id] ?? 0).join()} onSelect={select} />}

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
                  calmDotClass={s.calmDot}
                  {...rowProps(row)}
                />
              ))}
              {showCalm && (
                <>
                  <h2 id="arriving" className={`label-sm ${s.sectionTitle}`}>
                    <span>{t(L, 'manager.sectionArriving')}</span><span>{board.arriving.length}</span>
                  </h2>
                  {board.arriving.map((row) => <CalmRow key={row.room.id} row={row} {...rowProps(row)} />)}
                  <h2 id="quiet" className={`label-sm ${s.sectionTitle}`}>
                    <span>{t(L, 'manager.sectionQuiet')}</span><span>{board.quiet.length}</span>
                  </h2>
                  {board.quiet.map((row) => <CalmRow key={row.room.id} row={row} {...rowProps(row)} />)}
                </>
              )}
            </section>

            {selected && (
              <Detail key={selected.room.id} row={selected} now={now} live={live} receive={receive} />
            )}
          </div>
        </div>
      </main>
    </div>
  )
}

/** 출입 안내를 아직 안 보낸 객실을 안내를 보낼 때까지 화면 위에 고정한다. 매시간 다시 알림이 오면 띠도 다시 강조된다 */
function GuideBar({ rows, flashKey, onSelect }: { rows: BoardRow[]; flashKey: string; onSelect(roomId: string): void }) {
  return (
    <div className={s.guideBar} role="alert">
      <span key={flashKey} className="rp-finding__flash" aria-hidden="true" />
      <Icon name="alert" size={18} />
      <span className="label-md">{t(L, 'manager.guideBar', { count: rows.length })}</span>
      <span className={s.guideRooms}>
        {rows.map((r) => (
          <button key={r.room.id} type="button" className="rp-btn rp-btn--quiet rp-btn--sm" onClick={() => onSelect(r.room.id)}>
            {t(L, 'common.room', { name: r.room.name })}
          </button>
        ))}
      </span>
    </div>
  )
}

function ConnectionBadge({ connection }: { connection: Connection }) {
  const live = connection === 'live'
  return (
    <span className={`caption ${live ? s.connLive : s.connDown}`} role="status">
      <span className={s.connDot} aria-hidden="true" />
      {t(L, live ? 'live.live' : 'live.reconnecting')}
    </span>
  )
}

function findingTitle(row: BoardRow): string {
  const title = t(L, `rule.${row.findings[0].ruleId}`)
  const rest = row.findings.length - 1
  return rest > 0 ? t(L, 'manager.moreFindings', { title, count: rest }) : title
}

/** 입실까지 "N분 남음", 지났으면 "N분 지남" */
const minutesText = (row: BoardRow, minutes: number) =>
  row.passed ? t(L, 'common.minutesPast', { minutes: Math.abs(minutes) }) : t(L, 'manager.minutesLeft', { minutes })

function arrivalLabel(row: BoardRow): string | undefined {
  if (!row.arrival || row.minutesToArrival === undefined) return undefined
  return row.minutesToArrival <= MINUTES_LEFT_WITHIN ? minutesText(row, row.minutesToArrival) : formatClock(row.arrival.checkIn)
}

function CalmRow({ row, current, onSelect, flashKey }: { row: BoardRow; current: boolean; onSelect(): void; flashKey?: number }) {
  return (
    <ListRow
      room={row.room.name}
      title={row.task ? t(L, `status.${row.task.status}`) : t(L, 'manager.noTask')}
      detail={row.worker?.name ?? t(L, 'manager.unassigned')}
      time={row.arrival && formatClock(row.arrival.checkIn)}
      current={current}
      onSelect={onSelect}
      flashKey={flashKey}
      calmDotClass={s.calmDot}
    />
  )
}

function Team({ live }: { live: LiveBoard }) {
  const states = Object.values(live.rooms)
  return (
    <section aria-labelledby="team-title">
      <h2 id="team-title" className={`label-sm ${s.groupTitle}`}>
        <span>{t(L, 'manager.team')}</span>
      </h2>
      {live.snapshot.workers.map((w) => {
        const mine = states.filter((st) => st.task?.workerId === w.id)
        const done = mine.filter((st) => st.task!.status === 'submitted' || st.task!.status === 'approved').length
        const active = mine.find((st) => st.task!.status === 'in_progress')
        return (
          <div key={w.id} className={s.mate}>
            <span className="rp-ava" aria-hidden="true">{w.name.slice(0, 1)}</span>
            <span className={s.mateBody}>
              <span className="label-sm">{w.name}</span>
              <span className={s.mateSub}>
                {t(L, 'manager.teamProgress', { done, total: mine.length })}
                {active && ` · ${t(L, 'common.room', { name: active.room.name })} ${t(L, 'status.in_progress')}`}
              </span>
            </span>
          </div>
        )
      })}
    </section>
  )
}

function Detail({ row, now, live, receive }: { row: BoardRow; now: Date; live: LiveBoard; receive(event: BoardEvent): void }) {
  const { room, task, worker, arrival, previous, findings, template } = row
  const { passed } = row
  const [reason, setReason] = useState<RedoReason>()
  const [note, setNote] = useState('')
  const [items, setItems] = useState<string[]>([]) // 다시 할 항목
  const [notice, setNotice] = useState<Notice>()
  const [pending, setPending] = useState<'approve' | 'redo' | 'guide'>()

  const roomLabel = t(L, 'common.room', { name: room.name })
  const summary = task && summarizeTask(task, room, live.snapshot.baselineMinutes)
  const canApprove = task?.status === 'submitted'
  const canRequestRedo = task?.status === 'submitted' || task?.status === 'approved'

  const send = async (kind: 'approve' | 'redo' | 'guide', call: () => Promise<BoardEvent>, done: string) => {
    setPending(kind)
    setNotice(undefined)
    try {
      receive(await call())
      if (kind !== 'guide') {
        setReason(undefined)
        setNote('')
        setItems([])
      }
      setNotice({ kind: 'done', text: done })
    } catch (error) {
      setNotice({ kind: 'error', text: failureText(error) })
    } finally {
      setPending(undefined)
    }
  }
  const onGuideSent = () => arrival && void send('guide', () => api.markGuideSent(arrival.id), t(L, 'manager.guideMarked', { room: roomLabel }))
  const onApprove = () => task && void send('approve', () => api.approve(task.id), t(L, 'manager.approved'))
  const onRedo = () => {
    if (!task || !reason) return
    if (items.length === 0) return setNotice({ kind: 'error', text: t(L, 'manager.itemsRequired') })
    if (reason === 'other' && !note.trim()) return setNotice({ kind: 'error', text: t(L, 'manager.noteRequired') })
    void send('redo', () => api.redo(task.id, reason, items, reason === 'other' ? note : undefined), t(L, 'manager.redoSent', { room: roomLabel }))
  }
  const pairs = task ? photoPairs(task, template) : []
  const toggleItem = (id: string) => setItems((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const decidable = canApprove || canRequestRedo
  const actions = actionKeys(row) // 같은 할 일은 한 번만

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
          {row.minutesToArrival !== undefined && ` · ${minutesText(row, row.minutesToArrival)}`}
        </span>
      </div>

      <div className={s.detailBody}>
        {findings.length > 0 && (
          <ul className={s.findings}>
            {findings.map((f, i) => ({ f, action: actions[i] })).map(({ f, action }, i) => (
              <li key={`${f.ruleId}-${i}`} className={s.findingItem}>
                <span className={`${s.findingDot} ${s[`dot_${f.severity}`]}`} aria-hidden="true" />
                <span className={s.findingText}>
                  <span className="label-md">
                    <span className="visually-hidden">{t(L, `severity.${f.severity}`)} · </span>
                    {t(L, `rule.${f.ruleId}`)} · <span style={{ fontWeight: 400 }}>{t(L, f.reasonKey, f.params)}</span>
                  </span>
                  {action && <span className={`body-md ${s.action}`}>{t(L, 'manager.whatToDo')}: {t(L, action)}</span>}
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
                <span className={s.rowKey}>{t(L, passed ? 'manager.passedCheckIn' : 'manager.nextCheckIn')}</span>
                <span className={passed ? s.rowWarn : undefined}>{arrival ? formatClock(arrival.checkIn) : t(L, 'manager.noCheckIn')}</span>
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
                    <>
                      <span className={new Date(arrival.guideDueAt) < now ? s.rowWarn : undefined}>
                        {t(L, 'manager.guideNotSent', { time: formatClock(arrival.guideDueAt) })}
                      </span>
                      <button type="button" className={`rp-btn rp-btn--secondary rp-btn--sm ${s.rowAction}`} disabled={pending !== undefined} onClick={onGuideSent}>
                        {pending === 'guide' ? t(L, 'common.sending') : t(L, 'manager.markGuideSent')}
                      </button>
                    </>
                  )}
                </li>
              )}
            </ul>
          </div>

          <div className={s.fact}>
            <h3 className={`label-sm ${s.factLabel}`} style={{ margin: 0 }}>{t(L, 'manager.timeline')}</h3>
            {task ? <Timeline task={task} itemLabel={(id) => itemLabel(pairs, id)} /> : <span className={`body-md ${s.muted}`}>{t(L, 'manager.noTask')}</span>}
            {summary?.minutes !== undefined && <DurationBar minutes={summary.minutes} baseline={summary.baseline} ratios={live.snapshot.durationRatios} />}
          </div>
        </div>

        {task && (
          <section aria-labelledby="compare-title" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <h3 id="compare-title" className="title-md" style={{ margin: 0 }}>{t(L, 'manager.compare')}</h3>
            <div className={s.photos}>
              {pairs.map(({ item, evidence: taken, previous, kept }) => {
                const label = t(L, item.labelKey)
                // 일부만 다시 한 재청소: 다시 하지 않은 항목은 지난 회차 사진을 그대로 쓴다
                const evidence = kept && !taken ? previous : taken
                const flagged = evidence?.capturedVia === 'file'
                return (
                  <figure key={item.id} className={s.slot}>
                    <figcaption className={s.slotHead}>
                      <span className="label-md">{label}</span>
                      <span className={`caption ${s.muted}`}>{t(L, `${item.labelKey}.hint`)}</span>
                    </figcaption>
                    <div className={s.pair}>
                      <div className="rp-ph">
                        <Photo src={item.referencePhotoUrl} alt={`${label} ${t(L, 'worker.reference')}`} />
                        <span className="rp-ph__tag">{t(L, 'worker.reference')}</span>
                      </div>
                      {evidence ? (
                        <div className={`rp-ph${flagged ? ' rp-ph--flagged' : ''}`}>
                          <Photo key={evidence.photoId} src={evidence.photoUrl} alt={`${label} ${t(L, 'manager.taken')}`} />
                          <span className="rp-ph__tag">{t(L, kept && !taken ? 'manager.kept' : 'manager.taken')}</span>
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
              <legend className="rp-reasons__label">{t(L, 'manager.pickItems')}</legend>
              <div className="rp-reasons__list">
                {pairs.map(({ item }) => (
                  <button key={item.id} type="button" role="checkbox" className="rp-chip" aria-checked={items.includes(item.id)} onClick={() => toggleItem(item.id)}>
                    {t(L, item.labelKey)}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="rp-reasons">
              <legend className="rp-reasons__label">{t(L, 'manager.pickReason')}</legend>
              <div className="rp-reasons__list" role="radiogroup">
                {REDO_REASONS.map((r) => (
                  <button key={r} type="button" role="radio" className="rp-chip" aria-checked={reason === r} onClick={() => setReason(reason === r ? undefined : r)}>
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
            <button type="button" className="rp-btn rp-btn--secondary rp-btn--md" disabled={pending !== undefined || !reason || items.length === 0} onClick={onRedo}>
              <Icon name="redo" size={18} /> {pending === 'redo' ? t(L, 'common.sending') : t(L, 'manager.requestRedo')}
            </button>
            {canApprove && (
              <button type="button" className="rp-btn rp-btn--primary rp-btn--md" disabled={pending !== undefined} onClick={onApprove}>
                <Icon name="check" size={18} /> {pending === 'approve' ? t(L, 'common.sending') : t(L, 'manager.approve')}
              </button>
            )}
          </div>
        </div>
      )}
      {!decidable && notice && (
        <div className={s.foot}><p className={`caption ${notice.kind === 'error' ? s.statusError : s.statusDone}`} role="status">{notice.text}</p></div>
      )}
    </section>
  )
}

function itemLabel(pairs: { item: { id: string; labelKey: string } }[], id: string): string {
  const item = pairs.find((p) => p.item.id === id)?.item
  return item ? t(L, item.labelKey) : id
}

function Timeline({ task, itemLabel }: { task: CleaningTask; itemLabel(id: string): string }) {
  const events: { at: string; text: string }[] = []
  if (task.scan) events.push({ at: task.scan.startedAt, text: t(L, 'manager.started') })
  const shots = task.evidence.filter((e) => e.current).sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt))
  if (shots.length > 0) events.push({ at: shots[0].capturedAt, text: t(L, 'manager.photosTaken', { count: shots.length }) })
  if (task.scan?.endedAt) events.push({ at: task.scan.endedAt, text: t(L, 'manager.submittedEvent') })
  if (task.approvedAt) events.push({ at: task.approvedAt, text: t(L, 'manager.approvedEvent') })
  // 재청소 요청은 모두 남긴다. 몇 번째 요청에서 어떤 항목을 다시 했는지 이력으로 본다
  for (const redo of task.redoHistory) {
    const reason = t(L, `redo.${redo.reason}`)
    const items = redo.itemIds.map(itemLabel).join(', ')
    events.push({ at: redo.requestedAt, text: t(L, 'manager.redoEvent', { reason: redo.note ? `${reason} "${redo.note}"` : reason, items }) })
  }
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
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
