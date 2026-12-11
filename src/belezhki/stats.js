/* Числата на таблото в бележките — чисти функции, без React и без мрежа.
 *
 * Всичко се смята от редовете в tablo_notes и от „сега“: какво е закъсняло,
 * какво е днес, седмицата напред, темпото назад (done_at), областите,
 * застоялите. Денят е местният ден на телефона. */

export const DAY = 864e5
const pad = (x) => String(x).padStart(2, '0')

export function startOfDay(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}
export function addDays(d, n) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
export const dayKey = (d) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}
export const isLate = (n, now) => !n.done && !!n.remind_at && new Date(n.remind_at) <= now
const byRemind = (a, b) => a.remind_at.localeCompare(b.remind_at)

/* Колко бележка е стояла без движение, за да се брои за „застояла“. */
export const STALE_DAYS = 14

export function stats(notes, areas, now = new Date()) {
  const all = notes || []
  const live = all.filter((n) => !n.done)
  const t0 = startOfDay(now)
  const t1 = addDays(t0, 1)
  const inDay = (iso, a, b) => { if (!iso) return false; const d = new Date(iso); return d >= a && d < b }

  const late = live.filter((n) => isLate(n, now)).sort(byRemind)
  const upcoming = live.filter((n) => n.remind_at && new Date(n.remind_at) > now).sort(byRemind)

  // Днес: напомнянията за днес (отметнати или не) и отметнатото днес.
  const todayIds = new Set()
  all.forEach((n) => { if (inDay(n.remind_at, t0, t1) || (n.done && inDay(n.done_at, t0, t1))) todayIds.add(n.id) })
  const today = all.filter((n) => todayIds.has(n.id))
  const todayDone = today.filter((n) => n.done).length

  // Седмицата напред: от днес, седем дни.
  const week = Array.from({ length: 7 }, (_, i) => {
    const a = addDays(t0, i)
    const b = addDays(a, 1)
    const rows = all.filter((n) => inDay(n.remind_at, a, b)).sort(byRemind)
    return { key: dayKey(a), date: a, rows, open: rows.filter((n) => !n.done).length }
  })

  // Темпото: отметнатото по дни за последните 14 дни (най-старият ден първи).
  const history = Array.from({ length: 14 }, (_, i) => {
    const a = addDays(t0, i - 13)
    const b = addDays(a, 1)
    return all.filter((n) => n.done && inDay(n.done_at, a, b)).length
  })
  const done7 = history.slice(7).reduce((s, x) => s + x, 0)
  const donePrev7 = history.slice(0, 7).reduce((s, x) => s + x, 0)
  const added7 = all.filter((n) => inDay(n.created_at, addDays(t0, -6), t1)).length

  const weekAgo = addDays(t0, -6)
  // стойност в area, която не е сред областите (писал я е Claude) — със своето име
  const known = new Set(areas.map((a) => a.id))
  const extra = [...new Set(all.map((n) => n.area).filter((id) => id && !known.has(id)))]
    .map((id) => ({ id, label: id, color: '#8A90A0' }))
  const areaRows = [...areas, ...extra, { id: null, label: 'Без област', color: 'var(--ink-3)' }].map((a) => ({
    ...a,
    open: live.filter((n) => (n.area || null) === a.id).length,
    late: late.filter((n) => (n.area || null) === a.id).length,
    done7: all.filter((n) => n.done && (n.area || null) === a.id && inDay(n.done_at, weekAgo, t1)).length,
  })).filter((a) => a.open || a.done7)

  let checkTotal = 0
  let checkDone = 0
  live.forEach((n) => {
    const list = Array.isArray(n.checklist) ? n.checklist : []
    checkTotal += list.length
    checkDone += list.filter((c) => c.done).length
  })

  const staleBefore = addDays(now, -STALE_DAYS)
  const stale = live
    .filter((n) => !n.remind_at && !n.pinned && new Date(n.updated_at || n.created_at) < staleBefore)
    .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))

  return {
    total: all.length,
    open: live.length,
    late,
    upcoming,
    next: late[0] || upcoming[0] || null,
    today: { rows: today, done: todayDone, total: today.length },
    week,
    history,
    done7,
    donePrev7,
    added7,
    areas: areaRows,
    check: { total: checkTotal, done: checkDone },
    stale,
    pinned: live.filter((n) => n.pinned),
    claude: live.filter((n) => n.by_claude),
  }
}

/* Филтрите на списъка „Всички“ — същите, към които водят плочките. */
export const FILTERS = [
  { id: 'all', label: 'Всички' },
  { id: 'late', label: 'Закъснели' },
  { id: 'today', label: 'Днес' },
  { id: 'pinned', label: 'Закачени' },
  { id: 'stale', label: 'Застояли' },
  { id: 'claude', label: 'От Claude' },
  { id: 'done', label: 'Готови' },
]

export function applyFilter(notes, f, now = new Date(), q = '') {
  const t0 = startOfDay(now)
  const t1 = addDays(t0, 1)
  const staleBefore = addDays(now, -STALE_DAYS)
  const needle = q.trim().toLowerCase()
  return (notes || []).filter((n) => {
    if (needle) {
      const hay = `${n.title}\n${n.body || ''}\n${(Array.isArray(n.checklist) ? n.checklist : []).map((c) => c.t).join('\n')}`.toLowerCase()
      if (!hay.includes(needle)) return false
    }
    if (f.area !== undefined && (n.area || null) !== f.area) return false
    switch (f.kind) {
      case 'late': return isLate(n, now)
      case 'today': {
        const d = n.remind_at && new Date(n.remind_at)
        const doneToday = n.done && n.done_at && new Date(n.done_at) >= t0
        return (d && d >= t0 && d < t1) || doneToday
      }
      case 'day': {
        const d = n.remind_at && new Date(n.remind_at)
        return !!d && dayKey(d) === f.day
      }
      case 'pinned': return !n.done && n.pinned
      case 'stale': return !n.done && !n.remind_at && !n.pinned && new Date(n.updated_at || n.created_at) < staleBefore
      case 'claude': return !n.done && n.by_claude
      case 'done': return n.done
      default: return true
    }
  })
}

/* „след 2 ч 15 мин“, „след 3 дни“, „преди 40 мин“ — за голямата плочка. */
export function countdown(at, now = new Date()) {
  const ms = new Date(at) - now
  const past = ms < 0
  let m = Math.round(Math.abs(ms) / 60e3)
  let s
  if (m < 1) s = 'сега'
  else if (m < 60) s = `${m} мин`
  else if (m < 60 * 24) {
    const h = Math.floor(m / 60)
    m %= 60
    s = m ? `${h} ч ${m} мин` : `${h} ч`
  } else {
    const d = Math.round(Math.abs(ms) / DAY)
    s = d === 1 ? '1 ден' : `${d} дни`
  }
  if (s === 'сега') return s
  return past ? `закъсняло с ${s}` : `след ${s}`
}
