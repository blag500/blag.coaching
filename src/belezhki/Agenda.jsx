import { Fragment, useMemo } from 'react'
import { addDays, dayKey, isLate, startOfDay } from './stats'
import { Card } from './Notes.jsx'
import styles from './Dash.module.css'

/* Агендата: всичко с час, по дни — закъснялото, днес (с червена линия „сега“),
 * утре, седмицата, после. Часът виси отляво на картата. Бележките без час са
 * един ред най-долу, към списъка. */

const hm = (iso) => new Date(iso).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })

export default function Agenda({ notes, now, act, go }) {
  const plan = useMemo(() => {
    const live = (notes || []).filter((n) => !n.done)
    const t0 = startOfDay(now)
    const timed = live.filter((n) => n.remind_at).sort((a, b) => a.remind_at.localeCompare(b.remind_at))
    const late = timed.filter((n) => isLate(n, now))
    const ahead = timed.filter((n) => !isLate(n, now))
    // днешното отметнато остава видимо, зачеркнато — за чувството, че денят върви
    const doneToday = (notes || []).filter((n) => n.done && n.remind_at && dayKey(n.remind_at) === dayKey(t0))
    const days = new Map()
    ahead.concat(doneToday).forEach((n) => {
      const k = dayKey(n.remind_at)
      if (!days.has(k)) days.set(k, [])
      days.get(k).push(n)
    })
    days.forEach((rows) => rows.sort((a, b) => a.remind_at.localeCompare(b.remind_at)))
    const weekEnd = dayKey(addDays(t0, 7))
    const near = [...days.keys()].filter((k) => k < weekEnd).sort()
    const later = [...days.keys()].filter((k) => k >= weekEnd).sort().flatMap((k) => days.get(k))
    return { late, days, near, later, loose: live.filter((n) => !n.remind_at).length, todayKey: dayKey(t0), tomorrowKey: dayKey(addDays(t0, 1)) }
  }, [notes, now])

  if (notes === null) return <p className={styles.empty}>Зарежда…</p>

  const title = (k) => {
    if (k === plan.todayKey) return 'Днес'
    if (k === plan.tomorrowKey) return 'Утре'
    return new Date(`${k}T12:00`).toLocaleDateString('bg-BG', { weekday: 'long', day: 'numeric', month: 'long' })
  }
  const nothing = !plan.late.length && !plan.near.length && !plan.later.length

  return (
    <div className={styles.agenda}>
      {plan.late.length > 0 && (
        <section className={styles.agDay} aria-label="Закъснели">
          <div className={styles.agHead}><h2 data-tone="bad">Закъснели</h2><span>{plan.late.length}</span></div>
          <ul className={styles.list}>
            {plan.late.map((n) => <Card key={n.id} n={n} now={now} hang={short(n.remind_at, now)} {...act} />)}
          </ul>
        </section>
      )}

      {plan.near.map((k) => {
        const rows = plan.days.get(k)
        const today = k === plan.todayKey
        const cut = today ? rows.findIndex((n) => new Date(n.remind_at) > now) : -1
        return (
          <section key={k} className={styles.agDay} aria-label={title(k)}>
            <div className={styles.agHead}><h2>{title(k)}</h2><span>{rows.filter((n) => !n.done).length} предстоят</span></div>
            <ul className={styles.list}>
              {rows.map((n, i) => (
                <Fragment key={n.id}>
                  {today && i === cut && <li className={styles.nowLine} aria-label="Сега">{hm(now.toISOString())}</li>}
                  <Card n={n} now={now} hang={hm(n.remind_at)} {...act} />
                </Fragment>
              ))}
              {today && cut === -1 && <li className={styles.nowLine} aria-label="Сега">{hm(now.toISOString())}</li>}
            </ul>
          </section>
        )
      })}

      {plan.later.length > 0 && (
        <section className={styles.agDay} aria-label="По-нататък">
          <div className={styles.agHead}><h2>По-нататък</h2><span>{plan.later.length}</span></div>
          <ul className={styles.list}>
            {plan.later.map((n) => <Card key={n.id} n={n} now={now} hang={dm(n.remind_at)} {...act} />)}
          </ul>
        </section>
      )}

      {nothing && <p className={styles.empty}>Нищо с час. Напиши „утре в 9 …“ и ще се появи тук.</p>}

      {plan.loose > 0 && (
        <button type="button" className={styles.loose} onClick={() => go('all', { kind: 'all' })}>
          <span>{plan.loose} {plan.loose === 1 ? 'бележка' : 'бележки'} без час</span><span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  )
}

function dm(iso) {
  const d = new Date(iso)
  return `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`
}
// закъснялото: час, ако е днес; иначе датата
function short(iso, now) {
  return dayKey(iso) === dayKey(now) ? hm(iso) : dm(iso)
}
