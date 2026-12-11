import { useMemo, useState } from 'react'
import { Ring } from '../tablo/Charts/Charts.jsx'
import { quick, whenLabel } from './when'
import { countdown, stats } from './stats'
import { AreasSheet, Card, Clock, Linked, PushHint } from './Notes.jsx'
import { findArea, useAreas } from './areas'
import styles from './Dash.module.css'

/* Таблото на бележките (11.12): какво е сега, какво идва, как вървиш.
 *
 * Отгоре — една голяма плочка „Сега“: закъснялото или следващото напомняне с
 * обратно броене и трите действия. После пръстените (днес, седмицата,
 * отметките), лентата на седмицата напред, областите и темпото за 14 дни.
 * Всяка плочка е и вход: докосване води в списъка, вече филтриран. */

const WD = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']

export default function Dash({ notes, now, act, go, push, onReload }) {
  const { areas } = useAreas()
  const [manage, setManage] = useState(false)
  const s = useMemo(() => stats(notes, areas, now), [notes, areas, now])
  if (notes === null) return <p className={styles.empty}>Зарежда…</p>

  const todayShare = s.today.total ? s.today.done / s.today.total : 0
  const trend = s.done7 - s.donePrev7
  const maxDay = Math.max(1, ...s.week.map((d) => d.rows.length))
  const maxHist = Math.max(1, ...s.history)

  return (
    <div className={styles.dash}>
      <PushHint push={push} />

      <Now s={s} now={now} act={act} go={go} />

      <div className={styles.rings}>
        <button type="button" className={styles.tile} onClick={() => go('all', { kind: 'today' })}>
          <Ring value={todayShare} label={s.today.total ? `${s.today.done}/${s.today.total}` : '0'}
            color={s.late.length ? 'var(--warn)' : 'var(--ok)'} size={64} title="Днес" />
          <span className={styles.tileLabel}>Днес</span>
        </button>
        <button type="button" className={styles.tile} onClick={() => go('all', { kind: 'done' })}>
          <span className={styles.big}>{s.done7}</span>
          <span className={styles.tileLabel}>
            Отметнато за 7 дни
            {(s.done7 || s.donePrev7) ? <em data-up={trend > 0 || undefined} data-down={trend < 0 || undefined}>{trend > 0 ? `+${trend}` : trend === 0 ? '±0' : trend} спрямо преди</em> : null}
          </span>
        </button>
        <button type="button" className={styles.tile} onClick={() => go('all', { kind: 'all' })}>
          <span className={styles.big}>{s.open}</span>
          <span className={styles.tileLabel}>Отворени{s.added7 ? <em>+{s.added7} за седмицата</em> : null}</span>
        </button>
        {s.check.total > 0 && (
          <button type="button" className={styles.tile} onClick={() => go('all', { kind: 'all' })}>
            <Ring value={s.check.done / s.check.total} label={`${Math.round((100 * s.check.done) / s.check.total)}`} unit="%"
              color="var(--series-1)" size={64} title="Отметки" />
            <span className={styles.tileLabel}>Отметки {s.check.done}/{s.check.total}</span>
          </button>
        )}
      </div>

      <section className={styles.panel} aria-label="Седмицата напред">
        <h2 className={styles.h}>Седмицата напред</h2>
        <div className={styles.week}>
          {s.week.map((d, i) => {
            const late = i === 0 && s.late.length
            return (
              <button key={d.key} type="button" className={styles.day} data-today={i === 0 || undefined}
                onClick={() => go('all', { kind: 'day', day: d.key })} aria-label={`${d.date.toLocaleDateString('bg-BG', { weekday: 'long', day: 'numeric', month: 'long' })}: ${d.rows.length}`}>
                <span className={styles.wd}>{i === 0 ? 'Днес' : WD[d.date.getDay()]}</span>
                <span className={styles.dn}>{d.date.getDate()}</span>
                <span className={styles.col}>
                  <i style={{ height: `${(100 * d.rows.length) / maxDay}%` }} data-done={d.rows.length && !d.open ? true : undefined} />
                </span>
                <span className={styles.cnt} data-late={late || undefined}>{d.rows.length || '·'}</span>
              </button>
            )
          })}
        </div>
      </section>

      {manage && <AreasSheet onClose={() => setManage(false)} onChanged={onReload} />}
      <section className={styles.panel} aria-label="Области">
          <div className={styles.hRow}>
            <h2 className={styles.h}>Области</h2>
            <button type="button" className={styles.hBtn} onClick={() => setManage(true)}>Нагласи</button>
          </div>
          {s.areas.length === 0 && <p className={styles.hNote}>Още няма бележки по области.</p>}
          {s.areas.length > 0 && <ul className={styles.areas}>
            {s.areas.map((a) => {
              const max = Math.max(...s.areas.map((x) => x.open), 1)
              return (
                <li key={a.id || 'none'}>
                  <button type="button" onClick={() => go('all', { kind: 'all', area: a.id })}>
                    <span className={styles.areaName}><i style={{ background: a.color }} />{a.label}</span>
                    <span className={styles.bar}><i style={{ width: `${(100 * a.open) / max}%`, background: a.color }} /></span>
                    <span className={styles.areaN}>
                      {a.open}
                      {a.late > 0 && <b> · {a.late} закъсн.</b>}
                      {a.done7 > 0 && <em> · ✓{a.done7}</em>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>}
      </section>

      <section className={styles.panel} aria-label="Темпо">
        <div className={styles.hRow}>
          <h2 className={styles.h}>Темпо · 14 дни</h2>
          <span className={styles.hNote}>{s.history.reduce((a, b) => a + b, 0)} отметнати</span>
        </div>
        <div className={styles.hist} role="img" aria-label={`Отметнати по дни: ${s.history.join(', ')}`}>
          {s.history.map((v, i) => (
            <span key={i} data-today={i === 13 || undefined}>
              <i style={{ height: v ? `${Math.max(8, (100 * v) / maxHist)}%` : 0 }} />
            </span>
          ))}
        </div>
        <div className={styles.histAxis}><span>преди 2 седм.</span><span>днес</span></div>
      </section>

      <div className={styles.minis}>
        <Mini label="Закачени" n={s.pinned.length} onClick={() => go('all', { kind: 'pinned' })} />
        <Mini label="От Claude" n={s.claude.length} onClick={() => go('all', { kind: 'claude' })} />
        <Mini label="Застояли" hint="без час, 14+ дни" n={s.stale.length} tone={s.stale.length ? 'warn' : null} onClick={() => go('all', { kind: 'stale' })} />
      </div>

      {s.pinned.length > 0 && (
        <section className={styles.group} aria-label="Закачени">
          <h2 className={styles.h}>Закачени</h2>
          <ul className={styles.list}>
            {s.pinned.slice(0, 4).map((n) => <Card key={n.id} n={n} now={now} {...act} />)}
          </ul>
        </section>
      )}

      {s.total === 0 && <p className={styles.empty}>Още нищо. Натисни + долу — „утре в 9 …“ става напомняне.</p>}
    </div>
  )
}

/* Голямата плочка: закъснялото първо, иначе следващото. */
function Now({ s, now, act, go }) {
  const { areas } = useAreas()
  const n = s.next
  if (!n) {
    return (
      <section className={styles.now} data-tone="ok" aria-label="Сега">
        <span className={styles.nowK}>Сега</span>
        <p className={styles.nowT}>Няма чакащи напомняния.</p>
        <span className={styles.nowSub}>{s.open ? `${s.open} отворени бележки без час` : 'Чисто.'}</span>
      </section>
    )
  }
  const late = new Date(n.remind_at) <= now
  const a = findArea(areas, n.area)
  return (
    <section className={styles.now} data-tone={late ? 'bad' : 'next'} aria-label="Сега">
      <div className={styles.nowTop}>
        <span className={styles.nowK}>{late ? (s.late.length > 1 ? `Закъснели · ${s.late.length}` : 'Закъсняло') : 'Следва'}</span>
        {a && <span className={styles.nowArea}><i style={{ background: a.color }} />{a.label}</span>}
      </div>
      <button type="button" className={styles.nowT} onClick={() => act.onOpen(n.id)}><Linked text={n.title} /></button>
      <span className={styles.nowSub}><Clock />{whenLabel(n.remind_at, now)} · {countdown(n.remind_at, now)}</span>
      <div className={styles.nowActs}>
        <button type="button" className={styles.primary} onClick={() => act.onDone(n, true)}>Готово</button>
        <button type="button" className={styles.ghost} onClick={() => act.onSnooze(n, quick('hour'), 'след час')}>+1 час</button>
        <button type="button" className={styles.ghost} onClick={() => act.onSnooze(n, quick('tomorrow'), 'утре 9:00')}>Утре</button>
      </div>
      {(s.late.length > 1 || (!late && s.upcoming.length > 1)) && (
        <button type="button" className={styles.nowMore} onClick={() => go(late ? 'all' : 'agenda', late ? { kind: 'late' } : undefined)}>
          {late ? `Виж всички ${s.late.length} закъснели` : `Още ${s.upcoming.length - 1} напред в агендата`} →
        </button>
      )}
    </section>
  )
}

function Mini({ label, hint, n, tone, onClick }) {
  return (
    <button type="button" className={styles.mini} data-tone={tone || undefined} onClick={onClick}>
      <span className={styles.miniN}>{n}</span>
      <span className={styles.tileLabel}>{label}{hint && <em>{hint}</em>}</span>
    </button>
  )
}
