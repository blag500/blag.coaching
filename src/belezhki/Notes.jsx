import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import { parseWhen, quick, whenLabel } from './when'
import { applyFilter, FILTERS, isLate } from './stats'
import { findArea, PALETTE, useAreas } from './areas'
import styles from './Notes.module.css'

/* Бележки (150, /belezhki/): личният план — отделно от таблото, което е за
 * работата. Записваш бързо, отмяташ, телефонът напомня.
 *
 * Тук са данните (useNotes) и частите, общи за трите изгледа: картата (с
 * плъзгане — надясно „готово“, наляво „утре“), листът с цялата бележка,
 * полето за записване и списъкът „Всички“. Таблото е в Dash.jsx, агендата —
 * в Agenda.jsx, рамката с долната лента — в App.jsx. Пише и Claude
 * (by_claude), когато в чата кажеш „запиши ми“. */

// Областите са в areas.js: седем вградени + добавените от теб.
export { BUILTIN as AREAS } from './areas'
export const QUICK = [
  { id: 'hour', label: 'След час' },
  { id: 'tonight', label: 'Довечера' },
  { id: 'tomorrow', label: 'Утре 9:00' },
  { id: 'week', label: 'След седмица' },
]
const VAPID = 'BCPm_aC-y7XxsFPGmfD3HitOSaQu8o7q7iWhKsB3iKMcNpBPFeX72JLD3v-P2EYeiWZFeLmmslC1fBS4PvDWbSc'
const buzz = () => { try { navigator.vibrate?.(12) } catch { /* няма */ } }

function b64(s) {
  const p = '='.repeat((4 - (s.length % 4)) % 4)
  return Uint8Array.from(atob((s + p).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}

/* ── Данните ────────────────────────────────────────────────────────────── */
export function useNotes() {
  const [notes, setNotes] = useState(null)
  const [msg, setMsg] = useState('')
  const [toast, setToast] = useState(null)   // { text, undo? }
  const timer = useRef(null)

  const say = useCallback((text, undo) => {
    clearTimeout(timer.current)
    setToast({ text, undo, key: Date.now() })
    timer.current = setTimeout(() => setToast(null), 5000)
  }, [])

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('tablo_notes').select('*')
      .order('updated_at', { ascending: false }).limit(500)
    if (error) { setMsg(error.message); return }
    setMsg('')
    setNotes(data)
  }, [])

  const save = useCallback(async (id, patch) => {
    const stamp = new Date().toISOString()
    setNotes((all) => (all || []).map((n) => {
      if (n.id !== id) return n
      const next = { ...n, ...patch, updated_at: stamp }
      // Като тригера в базата: отметнато → done_at сега; върнато → празно.
      if ('done' in patch) next.done_at = patch.done ? (n.done ? n.done_at : stamp) : null
      if ('remind_at' in patch && patch.remind_at !== n.remind_at) next.reminded_at = null
      return next
    }))
    const { error } = await supabase.from('tablo_notes').update({ ...patch, updated_at: stamp }).eq('id', id)
    if (error) { setMsg(`Не се записа: ${error.message}`); load() }
  }, [load])

  const add = useCallback(async (row) => {
    const stamp = new Date().toISOString()
    const tmp = { id: crypto.randomUUID(), body: '', checklist: [], pinned: false, done: false, by_claude: false, created_at: stamp, updated_at: stamp, ...row }
    setNotes((all) => [tmp, ...(all || [])])
    const { error } = await supabase.from('tablo_notes').insert({ id: tmp.id, ...row })
    if (error) { setMsg(`Не се записа: ${error.message}`); load(); return null }
    return tmp
  }, [load])

  const remove = useCallback(async (id) => {
    let gone = null
    setNotes((all) => (all || []).filter((n) => { if (n.id === id) gone = n; return n.id !== id }))
    const { error } = await supabase.from('tablo_notes').delete().eq('id', id)
    if (error) { setMsg(`Не се изтри: ${error.message}`); load(); return }
    if (gone) {
      const row = gone
      say('Изтрито', async () => {
        setNotes((all) => [row, ...(all || [])])
        const { id: rid, title, body, checklist, area, pinned, done, remind_at: remindAt, by_claude: byClaude, created_at: createdAt } = row
        const { error: e2 } = await supabase.from('tablo_notes').insert({ id: rid, title, body, checklist, area, pinned, done, remind_at: remindAt, by_claude: byClaude, created_at: createdAt })
        if (e2) { setMsg(`Не се върна: ${e2.message}`); load() }
      })
    }
  }, [load, say])

  // Отметка и отлагане — с „Върни“ в лентата долу.
  const setDone = useCallback((n, val) => {
    buzz()
    save(n.id, { done: val })
    say(val ? 'Готово' : 'Върнато', () => save(n.id, { done: !val }))
  }, [save, say])

  const snooze = useCallback((n, at, label) => {
    const prev = n.remind_at
    save(n.id, { remind_at: at.toISOString() })
    say(`Отложено: ${label || whenLabel(at)}`, () => save(n.id, { remind_at: prev }))
  }, [save, say])

  useEffect(() => { load() }, [load])
  useEffect(() => () => clearTimeout(timer.current), [])

  return { notes, msg, setMsg, load, save, add, remove, setDone, snooze, toast, setToast, say }
}

/* ── Известията ─────────────────────────────────────────────────────────── */
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

async function subscribe() {
  const reg = await navigator.serviceWorker.register('/belezhki/sw.js', { scope: '/belezhki/' })
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) })
  const { error } = await supabase.from('tablo_push').upsert({ endpoint: sub.endpoint, subscription: sub.toJSON() })
  if (error) throw error
}

export function usePush() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const [perm, setPerm] = useState(() => (supported ? Notification.permission : 'unsupported'))
  const [err, setErr] = useState('')
  useEffect(() => {
    if (supported && Notification.permission === 'granted') subscribe().catch((e) => setErr(e.message))
  }, [supported])
  async function enable() {
    setErr('')
    try {
      const p = await Notification.requestPermission()
      setPerm(p)
      if (p === 'granted') await subscribe()
    } catch (e) { setErr(e.message) }
  }
  return { supported, perm, enable, err }
}

export function PushHint({ push }) {
  if (push.perm === 'granted' && !push.err) return null
  if (push.perm === 'denied') return <p className={styles.hint}>Известията са спрени — пусни ги от Настройки → Бележки.</p>
  if (isIOS() && !standalone()) {
    return (
      <p className={styles.hint}>
        За напомняния на телефона: в Safari натисни <b>Сподели</b> → <b>Към началния екран</b>, отвори бележките оттам и натисни „Включи известията“.
      </p>
    )
  }
  if (!push.supported) return null
  return (
    <div className={styles.hint}>
      <span>Включи известията, за да ти напомня в часа.{push.err && ` (${push.err})`}</span>
      <button type="button" className={styles.save} onClick={push.enable}>Включи известията</button>
    </div>
  )
}

/* ── Връзките в текста ──────────────────────────────────────────────────── */
export const URL_RE = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g
function short(u) {
  try {
    const x = new URL(u)
    const p = x.pathname.split('/').filter(Boolean)
    return x.hostname.replace(/^www\./, '') + (p[0] ? `/${p[0]}` : '')
  } catch { return u }
}
export function Linked({ text }) {
  const parts = String(text).split(URL_RE)
  return parts.map((p, i) => (i % 2
    ? <a key={i} href={p} target="_blank" rel="noreferrer" className={styles.link} onClick={(e) => e.stopPropagation()}>{short(p)}</a>
    : <span key={i}>{p}</span>))
}

/* ── Полето за записване ────────────────────────────────────────────────── */
export function Capture({ onAdd, inputRef, onDone, autoArea = null, compact = false }) {
  const [text, setText] = useState('')
  const [area, setArea] = useState(autoArea)
  const [pick, setPick] = useState(null)     // ръчно избран час (Date) или 'off'
  const own = useRef(null)
  const ref = inputRef || own

  const first = text.split('\n')[0]
  const parsed = useMemo(() => parseWhen(first), [first])
  const at = pick === 'off' ? null : pick || parsed.at

  useEffect(() => {
    const el = ref.current
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` }
  }, [text, ref])
  useEffect(() => { setArea(autoArea) }, [autoArea])

  async function submit(e) {
    e?.preventDefault()
    const lines = text.split('\n')
    const head = (pick === null && parsed.at ? parsed.text : lines[0]).trim()
    if (!head) return
    const row = { title: head.slice(0, 300), body: lines.slice(1).join('\n').trim(), area, remind_at: at ? at.toISOString() : null }
    setText(''); setPick(null); setArea(autoArea)
    ref.current?.blur()
    onDone?.()
    await onAdd(row)
  }

  return (
    <form className={styles.capture} data-compact={compact || undefined} onSubmit={submit}>
      <textarea
        ref={ref}
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e) }}
        placeholder="Запиши… (утре в 9 обади се на …)"
        aria-label="Нова бележка"
        enterKeyHint="done"
      />
      <div className={styles.captureOpts}>
        <div className={styles.chipRow}>
          {at && (
            <button type="button" className={styles.whenOn} onClick={() => setPick('off')} aria-label="Махни напомнянето">
              <Clock />{whenLabel(at)}<span aria-hidden="true">×</span>
            </button>
          )}
          {!at && QUICK.map((q) => (
            <button key={q.id} type="button" className={styles.chip} onClick={() => setPick(quick(q.id))}>{q.label}</button>
          ))}
        </div>
        <AreaPicker value={area} onChange={setArea} />
        <button type="submit" className={styles.save} disabled={!text.trim()}>Запиши</button>
      </div>
    </form>
  )
}

/* ── Картата: докосване отваря, плъзгане отмята или отлага ──────────────── */
const SWIPE = 84

export function Card({ n, now, onOpen, onDone, onSnooze, hang }) {
  const { areas } = useAreas()
  const a = findArea(areas, n.area)
  const list = Array.isArray(n.checklist) ? n.checklist : []
  const doneN = list.filter((c) => c.done).length
  const late = isLate(n, now)
  const [dx, setDx] = useState(0)
  const g = useRef(null)      // { x, y, id, axis, moved }

  function down(e) {
    if (e.button && e.button !== 0) return
    g.current = { x: e.clientX, y: e.clientY, id: e.pointerId, axis: null, moved: false }
  }
  function move(e) {
    const s = g.current
    if (!s || s.id !== e.pointerId) return
    const ddx = e.clientX - s.x
    const ddy = e.clientY - s.y
    if (!s.axis) {
      if (Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy) * 1.3) {
        s.axis = 'x'
        e.currentTarget.setPointerCapture?.(e.pointerId)
      } else if (Math.abs(ddy) > 10) { s.axis = 'y' }
    }
    if (s.axis === 'x') {
      s.moved = true
      setDx(Math.max(-140, Math.min(140, ddx)))
    }
  }
  function up() {
    const s = g.current
    g.current = null
    if (!s || s.axis !== 'x') return
    if (dx > SWIPE) onDone(n, !n.done)
    else if (dx < -SWIPE && !n.done) onSnooze(n, quick('tomorrow'), 'утре 9:00')
    setDx(0)
    // кликът след плъзгане не отваря картата
    if (s.moved) { const stop = (ev) => { ev.stopPropagation(); ev.preventDefault() }; window.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 50) }
  }

  const reveal = dx > 0 ? 'done' : dx < 0 ? 'later' : null
  const armed = Math.abs(dx) > SWIPE

  return (
    <li className={styles.cardWrap} data-reveal={reveal || undefined} data-armed={armed || undefined}>
      <span className={styles.under} aria-hidden="true">
        <span>{n.done ? 'Върни' : 'Готово'}</span>
        <span>Утре 9:00</span>
      </span>
      <div
        className={styles.card}
        data-done={n.done || undefined}
        data-late={late || undefined}
        data-dragging={dx !== 0 || undefined}
        style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => { g.current = null; setDx(0) }}
      >
        {hang !== undefined && <span className={styles.hang} data-late={late || undefined}>{hang}</span>}
        <input type="checkbox" className={styles.check} checked={n.done} aria-label={`Готово: ${n.title}`}
          onChange={(e) => onDone(n, e.target.checked)} />
        <div className={styles.cardMain} role="button" tabIndex={0} onClick={() => onOpen(n.id)}
          onKeyDown={(e) => { if (e.key === 'Enter') onOpen(n.id) }}>
          <span className={styles.cardTitle}><Linked text={n.title} /></span>
          {n.body && <span className={styles.cardBody}><Linked text={n.body} /></span>}
          <span className={styles.meta}>
            {n.remind_at && hang === undefined && <span className={styles.when} data-late={late || undefined}><Clock />{whenLabel(n.remind_at, now)}</span>}
            {list.length > 0 && <span className={styles.tag}>{doneN}/{list.length}</span>}
            {a && <span className={styles.tag}><i style={{ background: a.color }} />{a.label}</span>}
            {n.pinned && <span className={styles.tag}>закачена</span>}
            {n.by_claude && <span className={styles.tag}>от Claude</span>}
          </span>
          {late && (
            <span className={styles.snooze}>
              <button type="button" onClick={(e) => { e.stopPropagation(); onSnooze(n, quick('hour'), 'след час') }}>+1 час</button>
              <button type="button" onClick={(e) => { e.stopPropagation(); onSnooze(n, quick('tomorrow'), 'утре 9:00') }}>Утре 9:00</button>
            </span>
          )}
        </div>
      </div>
    </li>
  )
}

export function Group({ title, rows, now, act, empty, tone }) {
  if (!rows.length) return empty ? <p className={styles.empty}>{empty}</p> : null
  return (
    <section className={styles.group} aria-label={title}>
      <h2 className={styles.groupH} data-tone={tone}>{title} <span>{rows.length}</span></h2>
      <ul className={styles.list}>
        {rows.map((n) => <Card key={n.id} n={n} now={now} {...act} />)}
      </ul>
    </section>
  )
}

/* ── Изгледът „Всички“: търсене, области, филтри ─────────────────────────── */
export function AllView({ notes, now, act, filter, setFilter, onReload }) {
  const [q, setQ] = useState('')
  const kind = filter.kind || 'all'
  const rows = useMemo(() => applyFilter(notes, filter, now, q), [notes, filter, now, q])
  const { areas } = useAreas()
  const [manage, setManage] = useState(false)
  const used = areas.filter((a) => (notes || []).some((n) => n.area === a.id))
  const title = filter.kind === 'day'
    ? new Date(`${filter.day}T12:00`).toLocaleDateString('bg-BG', { weekday: 'long', day: 'numeric', month: 'long' })
    : null

  const grouped = useMemo(() => {
    if (kind !== 'all') return null
    const live = rows.filter((n) => !n.done)
    return {
      late: live.filter((n) => isLate(n, now)).sort((a, b) => a.remind_at.localeCompare(b.remind_at)),
      remind: live.filter((n) => n.remind_at && !isLate(n, now)).sort((a, b) => a.remind_at.localeCompare(b.remind_at)),
      pinned: live.filter((n) => !n.remind_at && n.pinned),
      rest: live.filter((n) => !n.remind_at && !n.pinned),
      done: rows.filter((n) => n.done).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at))).slice(0, 40),
    }
  }, [rows, kind, now])

  return (
    <div className={styles.wrap}>
      <label className={styles.search}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търси в бележките" aria-label="Търси" enterKeyHint="search" />
      </label>

      <div className={styles.filters} role="tablist" aria-label="Филтър">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={kind === f.id && filter.area === undefined}
            onClick={() => setFilter({ kind: f.id })}>{f.label}</button>
        ))}
      </div>
      {(
        <div className={styles.filters} role="tablist" aria-label="Област">
          {used.map((a) => (
            <button key={a.id} type="button" role="tab" aria-selected={filter.area === a.id}
              onClick={() => setFilter(filter.area === a.id ? { kind } : { kind, area: a.id })}>
              <i style={{ background: a.color }} />{a.label}
            </button>
          ))}
          <button type="button" onClick={() => setManage(true)}>Области…</button>
        </div>
      )}
      {manage && <AreasSheet onClose={() => setManage(false)} onChanged={onReload} />}

      {title && (
        <div className={styles.dayHead}>
          <h2>{title}</h2>
          <button type="button" className={styles.ghost} onClick={() => setFilter({ kind: 'all' })}>Всички дни</button>
        </div>
      )}

      {notes === null ? <p className={styles.empty}>Зарежда…</p> : grouped ? (
        <>
          <Group title="Закъснели" tone="bad" rows={grouped.late} now={now} act={act} />
          <Group title="Напомняния" rows={grouped.remind} now={now} act={act} />
          <Group title="Закачени" rows={grouped.pinned} now={now} act={act} />
          <Group title="Бележки" rows={grouped.rest} now={now} act={act}
            empty={!grouped.late.length && !grouped.remind.length && !grouped.pinned.length
              ? (q ? 'Нищо не отговаря на търсенето.' : 'Още нищо. Натисни + долу — „утре в 9 …“ става напомняне.') : null} />
          {grouped.done.length > 0 && (
            <details className={styles.doneFold}>
              <summary>Готово <span>{grouped.done.length}</span></summary>
              <ul className={styles.list}>
                {grouped.done.map((n) => <Card key={n.id} n={n} now={now} {...act} />)}
              </ul>
            </details>
          )}
        </>
      ) : (
        <Group title={FILTERS.find((f) => f.id === kind)?.label || 'Бележки'} rows={rows} now={now} act={act}
          empty={q ? 'Нищо не отговаря на търсенето.' : 'Тук няма нищо.'} />
      )}
      <p className={styles.tip}>Плъзни карта надясно — готово, наляво — утре 9:00.</p>
    </div>
  )
}

/* ── Листът с цялата бележка ────────────────────────────────────────────── */
function localInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function Editor({ n, onSave, onDelete, onClose }) {
  const [title, setTitle] = useState(n.title)
  const [body, setBody] = useState(n.body || '')
  const [item, setItem] = useState('')
  const [sure, setSure] = useState(false)
  const bodyRef = useRef(null)
  const list = Array.isArray(n.checklist) ? n.checklist : []

  useEffect(() => {
    const el = bodyRef.current
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.max(96, el.scrollHeight)}px` }
  }, [body])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  })

  function flush() {
    const patch = {}
    if (title.trim() && title.trim() !== n.title) patch.title = title.trim().slice(0, 300)
    if (body !== (n.body || '')) patch.body = body
    if (Object.keys(patch).length) onSave(n.id, patch)
  }
  function close() { flush(); onClose() }
  const setList = (next) => onSave(n.id, { checklist: next })
  function addItem(e) {
    e.preventDefault()
    const t = item.trim()
    if (!t) return
    setList([...list, { t, done: false }]); setItem('')
  }
  const links = [...new Set(`${title}\n${body}`.match(URL_RE) || [])]

  return (
    <div className={styles.scrim} onClick={close}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Бележка" onClick={(e) => e.stopPropagation()}>
        <div className={styles.grab} aria-hidden="true" />
        <div className={styles.sheetTop}>
          <button type="button" className={styles.ghost} aria-pressed={n.pinned} onClick={() => onSave(n.id, { pinned: !n.pinned })}>
            {n.pinned ? 'Откачи' : 'Закачи'}
          </button>
          <button type="button" className={styles.ghost} onClick={() => onSave(n.id, { done: !n.done })}>
            {n.done ? 'Върни' : 'Готово'}
          </button>
          <button type="button" className={styles.save} onClick={close}>Затвори</button>
        </div>

        <input className={styles.titleIn} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={flush} aria-label="Заглавие" />
        <textarea ref={bodyRef} className={styles.bodyIn} value={body} onChange={(e) => setBody(e.target.value)} onBlur={flush}
          placeholder="Текст, връзки…" aria-label="Текст" />

        {links.length > 0 && (
          <div className={styles.links}>
            {links.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer" className={styles.linkBtn}>{short(u)} ↗</a>)}
          </div>
        )}

        <section className={styles.block} aria-label="Отметки">
          <h3>Отметки{list.length > 0 && <span> {list.filter((c) => c.done).length}/{list.length}</span>}</h3>
          {list.length > 0 && (
            <ul className={styles.checks}>
              {list.map((c, i) => (
                <li key={i}>
                  <input type="checkbox" className={styles.check} checked={!!c.done} aria-label={c.t}
                    onChange={() => setList(list.map((x, k) => (k === i ? { ...x, done: !x.done } : x)))} />
                  <span data-done={c.done || undefined}><Linked text={c.t} /></span>
                  <button type="button" className={styles.x} aria-label={`Махни ${c.t}`}
                    onClick={() => setList(list.filter((_, k) => k !== i))}>×</button>
                </li>
              ))}
            </ul>
          )}
          <form className={styles.addRow} onSubmit={addItem}>
            <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="Добави отметка" aria-label="Нова отметка" enterKeyHint="enter" />
          </form>
        </section>

        <section className={styles.block} aria-label="Напомняне">
          <h3>Напомняне</h3>
          <div className={styles.chipRow}>
            {QUICK.map((q) => (
              <button key={q.id} type="button" className={styles.chip} onClick={() => onSave(n.id, { remind_at: quick(q.id).toISOString() })}>{q.label}</button>
            ))}
          </div>
          <div className={styles.whenRow}>
            <input type="datetime-local" value={localInput(n.remind_at)} aria-label="Точен час"
              onChange={(e) => onSave(n.id, { remind_at: e.target.value ? new Date(e.target.value).toISOString() : null })} />
            {n.remind_at && <button type="button" className={styles.ghost} onClick={() => onSave(n.id, { remind_at: null })}>Махни</button>}
          </div>
          {n.remind_at && <p className={styles.small}>{whenLabel(n.remind_at)}{n.reminded_at ? ' · пратено' : ''}</p>}
        </section>

        <section className={styles.block} aria-label="Област">
          <h3>Област</h3>
          <AreaPicker wrap value={n.area} onChange={(id) => onSave(n.id, { area: id })} />
        </section>

        <div className={styles.sheetFoot}>
          <span className={styles.small}>
            Записано {new Date(n.created_at).toLocaleString('bg-BG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            {n.by_claude ? ' · от Claude' : ''}
          </span>
          <button type="button" className={styles.danger} onClick={() => (sure ? onDelete(n.id) : setSure(true))}>
            {sure ? 'Сигурно? Изтрий' : 'Изтрий'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ── Областите: избор, „+ Нова“ и листът за нагласяне ─────────────────── */
export function AreaPicker({ value, onChange, wrap }) {
  const { areas, add } = useAreas()
  const [making, setMaking] = useState(false)
  const unknown = value && !areas.some((a) => a.id === value) ? [findArea(areas, value)] : []
  if (making) {
    return <NewArea onCancel={() => setMaking(false)} onMake={(label, color) => { const r = add(label, color); onChange(r.id); setMaking(false) }} />
  }
  return (
    <div className={styles.chipRow} data-wrap={wrap || undefined}>
      {[...areas, ...unknown].map((a) => (
        <button key={a.id} type="button" className={styles.chip} aria-pressed={value === a.id}
          onClick={() => onChange(value === a.id ? null : a.id)}>
          <i style={{ background: a.color }} />{a.label}
        </button>
      ))}
      <button type="button" className={styles.chipAdd} onClick={() => setMaking(true)}>+ Нова</button>
    </div>
  )
}

function NewArea({ onMake, onCancel, initial }) {
  const { areas } = useAreas()
  const [label, setLabel] = useState(initial?.label || '')
  const free = PALETTE.find((c) => !areas.some((a) => a.color.toLowerCase() === c.toLowerCase())) || PALETTE[0]
  const [color, setColor] = useState(initial?.color || free)
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus() }, [])
  const clash = !initial && areas.some((a) => a.label.toLowerCase() === label.trim().toLowerCase())
  function submit(e) {
    e.preventDefault(); e.stopPropagation()
    if (!label.trim() || clash) return
    onMake(label, color)
  }
  return (
    <div className={styles.newArea} role="group" aria-label="Нова област">
      <div className={styles.newRow}>
        <i className={styles.newDot} style={{ background: color }} />
        <input ref={ref} value={label} maxLength={24} onChange={(e) => setLabel(e.target.value)} placeholder="Име на областта"
          aria-label="Име на областта" enterKeyHint="done"
          onKeyDown={(e) => { if (e.key === 'Enter') submit(e); if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }} />
      </div>
      <div className={styles.swatches} role="radiogroup" aria-label="Цвят">
        {PALETTE.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} style={{ background: c }} onClick={() => setColor(c)} />
        ))}
      </div>
      {clash && <p className={styles.small}>Вече има такава.</p>}
      <div className={styles.newRow}>
        <button type="button" className={styles.ghost} onClick={onCancel}>Отказ</button>
        <button type="button" className={styles.save} disabled={!label.trim() || clash} onClick={submit}>{initial ? 'Запази' : 'Добави'}</button>
      </div>
    </div>
  )
}

export function AreasSheet({ onClose, onChanged }) {
  const { areas, custom, add, update, remove, remote } = useAreas()
  const [edit, setEdit] = useState(null)   // id | 'new'
  const [sure, setSure] = useState(null)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className={styles.scrim} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Области" onClick={(e) => e.stopPropagation()}>
        <div className={styles.grab} aria-hidden="true" />
        <div className={styles.sheetTop}>
          <h2 className={styles.sheetH}>Области</h2>
          <button type="button" className={styles.save} onClick={onClose}>Готово</button>
        </div>
        <ul className={styles.areaList}>
          {areas.filter((a) => !custom.some((c) => c.id === a.id)).map((a) => (
            <li key={a.id}><i style={{ background: a.color }} /><span>{a.label}</span><em>вградена</em></li>
          ))}
          {custom.map((a) => (edit === a.id ? (
            <li key={a.id} className={styles.areaEdit}>
              <NewArea initial={a} onCancel={() => setEdit(null)} onMake={(label, color) => { update(a.id, { label: label.trim().slice(0, 24), color }); setEdit(null) }} />
            </li>
          ) : (
            <li key={a.id}>
              <i style={{ background: a.color }} /><span>{a.label}</span>
              <button type="button" className={styles.ghost} onClick={() => setEdit(a.id)}>Промени</button>
              <button type="button" className={styles.danger} onClick={async () => {
                if (sure !== a.id) { setSure(a.id); return }
                await remove(a.id); setSure(null); onChanged?.()
              }}>{sure === a.id ? 'Сигурно?' : 'Изтрий'}</button>
            </li>
          )))}
        </ul>
        {edit === 'new'
          ? <NewArea onCancel={() => setEdit(null)} onMake={(label, color) => { add(label, color); setEdit(null) }} />
          : <button type="button" className={styles.chipAdd} onClick={() => setEdit('new')}>+ Нова област</button>}
        <p className={styles.small}>
          Изтрита област оставя бележките си без област.
          {remote === false && ' Засега се пазят само на този телефон.'}
        </p>
      </div>
    </div>,
    document.body,
  )
}

export function Clock() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    </svg>
  )
}
