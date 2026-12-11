import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import { AllView, Capture, Editor, useNotes, usePush } from './Notes.jsx'
import { isLate } from './stats'
import { AreasContext, useAreaStore } from './areas'
import Dash from './Dash.jsx'
import Agenda from './Agenda.jsx'
import Floaters from './Floaters.jsx'
import Recipes, { useRecipes } from './Recipes.jsx'
import Money from '../tablo/TabloApp/Money.jsx'
import styles from './App.module.css'
import d from './Dash.module.css'

/* Бележките като табло за телефона (11.12.2026).
 *
 * Пет изгледа под долната лента — Табло (какво е сега и как вървиш), Агенда
 * (всичко с час, по дни), Всички (търсене и филтри), Рецепти (идеи какво да
 * ядем, Recipes.jsx) и Пари (разделът от таблото, Money.jsx) — и „+“ по
 * средата: в рецептите отваря нова рецепта, другаде полето за записване над
 * клавиатурата. Изгледът се помни; отворената бележка е в адреса
 * (#notes/<id>), за да я отваря известието. */

function greeting(t) {
  const h = t.getHours()
  return h >= 4 && h < 11 ? 'Добро утро' : h >= 11 && h < 18 ? 'Добър ден' : 'Добър вечер'
}
const TABS = [
  { id: 'dash', label: 'Табло', icon: 'M4 13h6V4H4zm10 7h6v-9h-6zM4 20h6v-4H4zm10-11h6V4h-6z' },
  { id: 'agenda', label: 'Агенда', icon: 'M7 3v3m10-3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm3 7h3m-3 4h6' },
  { id: 'all', label: 'Всички', icon: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01' },
  null, // „+“
  { id: 'recipes', label: 'Рецепти', icon: 'M5 11h14a7 7 0 0 1-14 0zm3-4c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5M9 21h6' },
  { id: 'money', label: 'Пари', icon: 'M3 7h18v10H3zm9 2.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 10v4m12-4v4' },
]
const TITLES = { dash: 'Днес', agenda: 'Агенда', all: 'Бележки', recipes: 'Рецепти', money: 'Пари' }
const noteFromHash = () => (location.hash.match(/^#notes\/(.+)$/) || [])[1] || null

export default function App() {
  const [state, setState] = useState('loading') // loading | signedOut | denied | ready | error
  const [note, setNote] = useState('')

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { setState('signedOut'); return }
      const { data: owner, error } = await supabase.rpc('is_tablo_owner')
      if (error) { setState('error'); setNote(error.message); return }
      setState(owner ? 'ready' : 'denied')
    })()
  }, [])

  if (state !== 'ready') {
    return (
      <main className={styles.page}>
        <div className={styles.center}>
          {state === 'loading' && <p>Зарежда…</p>}
          {state === 'signedOut' && (<><p>Бележките са зад входа на Blag.</p><a className={styles.primary} href="/?next=/belezhki/">Влез</a></>)}
          {state === 'denied' && <p>Нямаш достъп.</p>}
          {state === 'error' && <p>Грешка: {note}</p>}
        </div>
      </main>
    )
  }
  return <Board />
}

function Board() {
  const data = useNotes()
  const { notes, msg, load, save, remove, setDone, snooze, toast, setToast } = data
  const push = usePush()
  const areaStore = useAreaStore()
  const [tab, setTab] = useState(() => localStorage.getItem('belezhki_tab') || 'dash')
  const [filter, setFilter] = useState({ kind: 'all' })
  const [openId, setOpenId] = useState(noteFromHash)
  const [adding, setAdding] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const capRef = useRef(null)
  const recipes = useRecipes(data.say)
  const [recipeId, setRecipeId] = useState(null)
  const [editingRecipe, setEditingRecipe] = useState(null)

  useEffect(() => { localStorage.setItem('belezhki_tab', tab) }, [tab])
  // при връщане в приложението — свежо (Claude може да е писал) и часовете се преброяват
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') { load(); setNow(new Date()) } }
    const onHash = () => setOpenId(noteFromHash())
    const t = setInterval(() => setNow(new Date()), 30000)
    const r = setInterval(() => { if (document.visibilityState === 'visible' && !/^#notes\/./.test(location.hash)) load() }, 60000)
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('hashchange', onHash)
    return () => { clearInterval(t); clearInterval(r); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('hashchange', onHash) }
  }, [load])
  useEffect(() => {
    if (!adding) return undefined
    // фокус в същия жест — иначе iOS не вдига клавиатурата
    capRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') setAdding(false) }
    document.addEventListener('keydown', onKey)
    // видимата част над клавиатурата — листът не става по-висок от нея
    const vv = window.visualViewport
    const fit = () => {
      document.documentElement.style.setProperty('--vvh', `${vv ? vv.height : window.innerHeight}px`)
    }
    fit()
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
      document.body.style.overflow = prev
    }
  }, [adding])

  const open = useCallback((id) => { setOpenId(id); history.replaceState(null, '', id ? `#notes/${id}` : location.pathname) }, [])
  const go = useCallback((t, f) => {
    if (f) setFilter(f)
    setTab(t)
    window.scrollTo({ top: 0 })
  }, [])
  const act = { onOpen: open, onDone: setDone, onSnooze: snooze }
  const current = (notes || []).find((n) => n.id === openId)
  const late = (notes || []).filter((n) => isLate(n, now)).length

  function pressTab(id) {
    if (id === 'recipes' && tab === 'recipes') recipes.load()
    if (id === 'all' && tab !== 'all') setFilter({ kind: 'all' })
    if (id === tab) window.scrollTo({ top: 0, behavior: 'smooth' })
    setTab(id)
  }

  return (
    <AreasContext.Provider value={areaStore}>
      <Floaters />
      <main className={styles.page}>
        <header className={styles.header}>
          <div>
            <p className={styles.greet}>{greeting(now)}</p>
            <h1 className={styles.title}>{TITLES[tab] || 'Днес'}</h1>
          </div>
          <div className={styles.headR}>
            <span className={styles.date}>
              {now.toLocaleDateString('bg-BG', { weekday: 'long', day: 'numeric', month: 'long' })}
            </span>
            <button type="button" className={styles.reload} aria-label="Опресни" title="Опресни" onClick={() => location.reload()}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
            </button>
          </div>
        </header>

        {msg && <p className={styles.msg} role="status">{msg}</p>}

        {tab === 'dash' && <Dash notes={notes} now={now} act={act} go={go} push={push} onReload={load} />}
        {tab === 'agenda' && <Agenda notes={notes} now={now} act={act} go={go} />}
        {tab === 'all' && <AllView notes={notes} now={now} act={act} filter={filter} setFilter={setFilter} onReload={load} />}
        {tab === 'recipes' && (
          <Recipes store={recipes} now={now} addNote={data.add} say={data.say}
            openId={recipeId} setOpenId={setRecipeId} editing={editingRecipe} setEditing={setEditingRecipe} />
        )}
        {tab === 'money' && <div className={styles.money}><Money /></div>}
      </main>

      <nav className={d.nav} aria-label="Изгледи">
        <div className={d.navIn}>
          {TABS.map((t) => (t ? (
            <button key={t.id} type="button" className={d.tab} aria-current={tab === t.id ? 'page' : undefined} onClick={() => pressTab(t.id)}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.icon} /></svg>
              {t.label}
              {t.id === 'agenda' && late > 0 && <span className={d.badge}>{late}</span>}
            </button>
          ) : (
            <button key="add" type="button" className={d.fab} aria-label={tab === 'recipes' ? 'Нова рецепта' : 'Нова бележка'}
              onClick={() => (tab === 'recipes' ? setEditingRecipe('new') : setAdding(true))}>
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          )))}
        </div>
      </nav>

      {toast && (
        <div key={toast.key} className={d.toast} role="status">
          <span>{toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo(); setToast(null) }}>Върни</button>}
        </div>
      )}

      {adding && createPortal(
        <div className={d.capScrim} onClick={() => setAdding(false)}>
          <div className={d.capSheet} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Нова бележка">
            <Capture compact inputRef={capRef} onAdd={data.add}
              onDone={() => { setAdding(false); data.say('Записано') }}
              autoArea={tab === 'all' && filter.area ? filter.area : tab === 'money' ? 'money' : null} />
          </div>
        </div>,
        document.body,
      )}

      {current && createPortal(
        <Editor key={current.id} n={current} onSave={save} onDelete={(id) => { open(null); remove(id) }} onClose={() => open(null)} />,
        document.body,
      )}
    </AreasContext.Provider>
  )
}
