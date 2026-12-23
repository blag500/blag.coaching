import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import { shrinkToJpeg } from '../components/Posing/shrink'
import styles from './Recipes.module.css'

/* Рецептурникът (11.12.2026): идеи какво да ядем.
 *
 * Книгата е tablo_recipes (161) — неговите рецепти, тези от Чийт Код и
 * чуждите, които праща. Отгоре „Какво да ядем?“ предлага едно ястие според
 * часа (закуска сутрин, основно обед и вечер), като дърпа любимите и това,
 * което отдавна не е готвено. Рецептата се отваря в лист: порции, които
 * мерят съставките и макросите, отметки по съставките и стъпките, и три
 * връзки към бележките — „За пазара“ (списък), „Планирай“ (напомняне) и
 * „Сготвих го“ (брои се).
 *
 * „За пробване“ (164) е отделен раздел: видяното някъде, още неправено. Не
 * влиза в предложенията. „Копирай в моите“ отваря редактора с копие — там се
 * сменят снимката и каквото е направено иначе; оригиналът остава. */

export const KINDS = [
  { id: 'breakfast', label: 'Закуска', color: '#F2B45A' },
  { id: 'main', label: 'Основно', color: '#4CC38A' },
  { id: 'dessert', label: 'Десерт', color: '#E58BD0' },
  { id: 'snack', label: 'Снак', color: '#5AB8FF' },
  { id: 'drink', label: 'Напитка', color: '#7FD3D3' },
]
const SOURCES = [
  { id: 'all', label: 'Всички' },
  { id: 'own', label: 'Мои' },
  { id: 'cheatcode', label: 'Чийт Код' },
  { id: 'other', label: 'Чужди' },
]
const kindOf = (id) => KINDS.find((k) => k.id === id) || KINDS[1]
const sourceLabel = (id) => (SOURCES.find((s) => s.id === id) || SOURCES[1]).label
const originOf = (r) => (r.source === 'own' && r.author ? `Мои · по ${r.author}` : `${sourceLabel(r.source)}${r.author ? ` · ${r.author}` : ''}`)
const MEASURED = ['г', 'мл']
const DAY = 864e5

/* ── Сметките ─────────────────────────────────────────────────────────── */

// Макросите на ЕДНА порция: от съставките, ако всяка мерима има per100; иначе от macros.
export function perServing(r) {
  const ing = (r.ingredients || []).filter((i) => MEASURED.includes(i.unit) && Number(i.qty) > 0)
  if (ing.length && ing.every((i) => i.per100)) {
    const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 }
    for (const i of ing) for (const k of Object.keys(t)) t[k] += (Number(i.qty) / 100) * (Number(i.per100[k]) || 0)
    const n = Number(r.servings) || 1
    for (const k of Object.keys(t)) t[k] /= n
    return t
  }
  const m = r.macros
  if (m && (m.kcal || m.protein)) return { kcal: +m.kcal || 0, protein: +m.protein || 0, carbs: +m.carbs || 0, fat: +m.fat || 0 }
  return null
}
const round = (v) => Math.round(v)
function qtyText(q, f) {
  const n = Number(q)
  if (!n) return ''
  const v = n * f
  return v >= 20 ? String(Math.round(v / 5) * 5) : String(Math.round(v * 10) / 10).replace('.', ',')
}

export function mealNow(now) {
  const h = now.getHours()
  if (h >= 4 && h < 11) return { kinds: ['breakfast'], label: 'за закуска' }
  if (h < 16 && h >= 11) return { kinds: ['main'], label: 'за обяд' }
  if (h >= 16 && h < 22) return { kinds: ['main'], label: 'за вечеря' }
  return { kinds: ['snack', 'dessert'], label: 'за късно' }
}

// Предложението: подходящо за часа, любимо, отдавна не готвено. Шумът идва от seed,
// за да дава „Друго“ ново, а при презареждане — същото.
export function suggest(list, now, seed = 0, skip = []) {
  if (!list?.length) return null
  const meal = mealNow(now)
  let best = null
  for (const r of list) {
    if (skip.includes(r.id)) continue
    let s = 0
    if (meal.kinds.includes(r.kind)) s += 3
    if (r.fav) s += 2
    if (!r.cooked_at) s += 1.2
    else s += Math.min(30, (now - new Date(r.cooked_at)) / DAY) / 10
    s += rand(`${r.id}:${seed}:${now.toDateString()}`) * 2.2
    if (!best || s > best.s) best = { r, s }
  }
  return best?.r || null
}
function rand(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return ((h >>> 0) % 10000) / 10000
}

// „200 г кайма, сурова“ → {qty, unit, name, note}
const UNIT = { г: 'г', гр: 'г', кг: 'кг', мл: 'мл', л: 'л', бр: 'бр', 'ч.л': 'ч.л.', 'с.л': 'с.л.', щипка: 'щипка', 'ч.ч': 'ч.ч.' }
export function parseLine(line) {
  const s = line.trim().replace(/^[-•*·]\s*/, '')
  if (!s) return null
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(кг|гр|г|мл|л|бр|ч\.л|с\.л|ч\.ч|щипка)?\.?\s+(.+)$/i)
  let qty = 0; let unit = 'на вкус'; let rest = s
  if (m) {
    qty = Number(m[1].replace(',', '.'))
    unit = UNIT[(m[2] || '').toLowerCase()] || 'бр'
    if (unit === 'кг') { qty *= 1000; unit = 'г' }
    if (unit === 'л') { qty *= 1000; unit = 'мл' }
    rest = m[3]
  }
  const [name, ...note] = rest.split(/\s*[,(—–]\s*/)
  const n = note.join(', ').replace(/\)$/, '').trim()
  return { name: name.trim(), qty, unit, ...(n ? { note: n } : {}) }
}
export function lineOf(i) {
  const q = Number(i.qty) ? `${String(i.qty).replace('.', ',')} ${i.unit} ` : ''
  return `${q}${i.name}${i.note ? `, ${i.note}` : ''}`
}

/* ── Данните ──────────────────────────────────────────────────────────── */

export function useRecipes(say) {
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('tablo_recipes').select('*').order('title')
    if (error) { setErr(error.message); setList((l) => l || []); return }
    setErr(''); setList(data)
  }, [])
  useEffect(() => { load() }, [load])

  const save = useCallback(async (id, patch) => {
    const stamp = new Date().toISOString()
    setList((all) => (all || []).map((r) => (r.id === id ? { ...r, ...patch, updated_at: stamp } : r)))
    const { error } = await supabase.from('tablo_recipes').update({ ...patch, updated_at: stamp }).eq('id', id)
    if (error) { setErr(`Не се записа: ${error.message}`); load() }
  }, [load])

  const add = useCallback(async (row) => {
    const stamp = new Date().toISOString()
    const r = { id: crypto.randomUUID(), fav: false, cooked: 0, cooked_at: null, tags: [], steps: [], ingredients: [], servings: 1, kind: 'main', source: 'own', created_at: stamp, updated_at: stamp, ...row }
    setList((all) => [...(all || []), r].sort((a, b) => a.title.localeCompare(b.title, 'bg')))
    const { created_at: _c, updated_at: _u, ...ins } = r
    const { error } = await supabase.from('tablo_recipes').insert(ins)
    if (error) { setErr(`Не се записа: ${error.message}`); load(); return null }
    return r
  }, [load])

  const remove = useCallback(async (r) => {
    setList((all) => (all || []).filter((x) => x.id !== r.id))
    const { error } = await supabase.from('tablo_recipes').delete().eq('id', r.id)
    if (error) { setErr(`Не се изтри: ${error.message}`); load(); return }
    say?.('Рецептата е изтрита', async () => {
      const { created_at: _c, updated_at: _u, ...ins } = r
      setList((all) => [...(all || []), r].sort((a, b) => a.title.localeCompare(b.title, 'bg')))
      const { error: e2 } = await supabase.from('tablo_recipes').insert(ins)
      if (e2) { setErr(`Не се върна: ${e2.message}`); load() }
    })
  }, [load, say])

  return { list, err, load, save, add, remove }
}

// Снимката от телефона: смалена, в папката на собственика (120).
async function uploadPhoto(file) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('няма вход')
  const blob = await shrinkToJpeg(file, 1400, 0.86)
  const path = `${session.user.id}/belezhki-${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from('recipe-photos').upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw error
  return supabase.storage.from('recipe-photos').getPublicUrl(path).data.publicUrl
}

/* ── Изгледът ─────────────────────────────────────────────────────────── */

export default function Recipes({ store, now, addNote, say, openId, setOpenId, editing, setEditing }) {
  const { list: all, err, save, add, remove } = store
  const [trying, setTrying] = useState(false)
  const list = useMemo(() => all && all.filter((r) => !!r.to_try === trying), [all, trying])
  const tryCount = (all || []).filter((r) => r.to_try).length
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('all')
  const [source, setSource] = useState('all')
  const [flags, setFlags] = useState({ fav: false, quick: false, protein: false })
  const [seed, setSeed] = useState(0)
  const [skip, setSkip] = useState([])
  const [zoom, setZoom] = useState(null)

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (list || []).filter((r) => {
      if (kind !== 'all' && r.kind !== kind) return false
      if (!trying && source !== 'all' && r.source !== source) return false
      if (flags.fav && !r.fav) return false
      if (flags.quick && !(r.prep_min && r.prep_min <= 15)) return false
      if (flags.protein && !((perServing(r)?.protein || 0) >= 30)) return false
      if (!words.length) return true
      const hay = [r.title, r.author, r.notes, ...(r.tags || []), ...(r.ingredients || []).map((i) => i.name)].join(' ').toLowerCase()
      return words.every((w) => hay.includes(w))
    }).sort((a, b) => (b.fav - a.fav) || a.title.localeCompare(b.title, 'bg'))
  }, [list, q, kind, source, flags, trying])

  const pick = useMemo(() => (trying ? null : suggest(list, now, seed, skip)), [list, now, seed, skip, trying])
  const meal = mealNow(now)
  const current = (all || []).find((r) => r.id === openId)
  const counts = useMemo(() => {
    const c = {}
    for (const r of list || []) c[r.kind] = (c[r.kind] || 0) + 1
    return c
  }, [list])

  if (list === null) return <p className={styles.empty}>Зарежда…</p>

  return (
    <div className={styles.wrap}>
      {err && <p className={styles.err} role="status">{err}</p>}

      <div className={styles.seg} role="group" aria-label="Книга">
        <button type="button" aria-pressed={!trying} onClick={() => { setTrying(false); setKind('all') }}>Рецепти</button>
        <button type="button" aria-pressed={trying} onClick={() => { setTrying(true); setKind('all') }}>За пробване{tryCount ? ` · ${tryCount}` : ''}</button>
      </div>

      {pick && (
        <section className={styles.pick} aria-label="Какво да ядем">
          <button type="button" className={styles.pickPhoto} onClick={() => (pick.photo ? setZoom(pick) : setOpenId(pick.id))} aria-label={pick.photo ? `Снимката на ${pick.title}` : `Отвори ${pick.title}`}>
            <Photo r={pick} big />
          </button>
          <div className={styles.pickBody}>
            <p className={styles.pickK}>Какво да ядем {meal.label}?</p>
            <button type="button" className={styles.pickT} onClick={() => setOpenId(pick.id)}>{pick.title}</button>
            <Meta r={pick} />
            <p className={styles.pickWhy}>{why(pick, now)}</p>
            <div className={styles.pickBtns}>
              <button type="button" className={styles.primary} onClick={() => setOpenId(pick.id)}>Отвори</button>
              <button type="button" className={styles.ghost} onClick={() => { setSkip((s) => [...s.slice(-6), pick.id]); setSeed((x) => x + 1) }}>Друго</button>
            </div>
          </div>
        </section>
      )}

      <div className={styles.search}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търси ястие или съставка — „яйца“, „ориз“…" aria-label="Търси рецепта" />
      </div>

      <div className={styles.chips} role="group" aria-label="Вид">
        <button type="button" className={styles.chip} aria-pressed={kind === 'all'} onClick={() => setKind('all')}>Всичко <b>{list.length}</b></button>
        {KINDS.filter((k) => counts[k.id]).map((k) => (
          <button key={k.id} type="button" className={styles.chip} aria-pressed={kind === k.id} onClick={() => setKind(kind === k.id ? 'all' : k.id)}>
            <i style={{ background: k.color }} />{k.label} <b>{counts[k.id]}</b>
          </button>
        ))}
      </div>
      {!trying && <div className={styles.row}>
        <div className={styles.seg} role="group" aria-label="Откъде">
          {SOURCES.map((s) => (
            <button key={s.id} type="button" aria-pressed={source === s.id} onClick={() => setSource(s.id)}>{s.label}</button>
          ))}
        </div>
      </div>}
      <div className={styles.chips} role="group" aria-label="Още">
        <button type="button" className={styles.chip} aria-pressed={flags.fav} onClick={() => setFlags((f) => ({ ...f, fav: !f.fav }))}>★ Любими</button>
        <button type="button" className={styles.chip} aria-pressed={flags.quick} onClick={() => setFlags((f) => ({ ...f, quick: !f.quick }))}>До 15 мин</button>
        <button type="button" className={styles.chip} aria-pressed={flags.protein} onClick={() => setFlags((f) => ({ ...f, protein: !f.protein }))}>30+ г протеин</button>
      </div>

      {shown.length ? (
        <ul className={styles.grid}>
          {shown.map((r) => (
            <li key={r.id}>
              <article className={styles.card}>
                <button type="button" className={styles.cardBtn} onClick={(e) => (e.target.tagName === 'IMG' ? setZoom(r) : setOpenId(r.id))}>
                  <Photo r={r} />
                  <span className={styles.cardT}>{r.title}</span>
                  <Meta r={r} small />
                </button>
                <button type="button" className={styles.star} aria-pressed={!!r.fav} aria-label={r.fav ? 'Махни от любими' : 'Към любими'} onClick={() => save(r.id, { fav: !r.fav })}>★</button>
              </article>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>{list.length ? 'Нищо не отговаря на филтрите.' : trying ? 'Нищо за пробване. Видиш ли нещо, добави го с „+“.' : 'Още няма рецепти. Добави с „+“.'}</p>
      )}

      {current && createPortal(
        <RecipeSheet key={current.id} r={current} now={now} onClose={() => setOpenId(null)}
          onSave={(patch) => save(current.id, patch)}
          onEdit={() => setEditing(current)}
          onCopy={() => setEditing({ copyOf: current })}
          onDelete={() => { setOpenId(null); remove(current) }}
          addNote={addNote} say={say} />,
        document.body,
      )}
      {zoom && <Zoom r={zoom} onClose={() => setZoom(null)} onOpen={() => { setZoom(null); setOpenId(zoom.id) }} />}
      {editing && createPortal(
        <RecipeEditor r={editing === 'new' ? null : editing.copyOf ? { ...editing.copyOf, source: 'own', to_try: false } : editing}
          copy={!!editing.copyOf} startTry={trying} onClose={() => setEditing(null)}
          onSave={async (row) => {
            if (editing.copyOf) {
              const { cooked, cooked_at, variants } = editing.copyOf
              const r = await add({ ...row, cooked, cooked_at, variants: variants || [] })
              setEditing(null)
              if (r) { setTrying(!!r.to_try); setKind('all'); setSource('all'); setOpenId(r.id); say?.('Копирана в моите') }
            } else if (editing === 'new') { const r = await add(row); setEditing(null); if (r) { setTrying(!!r.to_try); setOpenId(r.id); say?.('Рецептата е добавена') } }
            else { save(editing.id, row); setEditing(null); say?.('Записано') }
          }} />,
        document.body,
      )}
    </div>
  )
}

function why(r, now) {
  if (r.cooked_at) {
    const d = Math.floor((now - new Date(r.cooked_at)) / DAY)
    const ago = d <= 0 ? 'днес' : d === 1 ? 'вчера' : `преди ${d} дни`
    return `${r.fav ? 'Любимо. ' : ''}Последно ${ago}${r.cooked > 1 ? `, общо ${r.cooked} пъти` : ''}.`
  }
  return r.fav ? 'Любимо, още не е готвено оттук.' : 'Още не е готвено оттук.'
}

/* Снимката на цял екран (13.12): докосване на снимката в решетката, в
 * „Какво да ядем?“ или в листа. Затваря се с докосване, × или Esc. */
function Zoom({ r, onClose, onOpen }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return createPortal(
    <div className={styles.zoom} role="dialog" aria-modal="true" aria-label={`Снимката на ${r.title}`} onClick={onClose}>
      <img src={r.photo} alt={r.title} />
      <button type="button" className={styles.close} onClick={onClose} aria-label="Затвори снимката">×</button>
      <div className={styles.zoomBar} onClick={(e) => e.stopPropagation()}>
        <span>{r.title}</span>
        {onOpen && <button type="button" className={styles.primary} onClick={onOpen}>Рецептата</button>}
      </div>
    </div>,
    document.body,
  )
}

function Photo({ r, big }) {
  const k = kindOf(r.kind)
  const [bad, setBad] = useState(false)
  if (r.photo && !bad) return <img className={big ? styles.photoBig : styles.photo} src={r.photo} alt="" loading="lazy" onError={() => setBad(true)} />
  return (
    <span className={big ? styles.photoBig : styles.photo} data-empty style={{ '--k': k.color }} aria-hidden="true">
      <span>{r.title.slice(0, 1)}</span>
    </span>
  )
}

function Meta({ r, small }) {
  const m = perServing(r)
  const k = kindOf(r.kind)
  return (
    <span className={small ? styles.metaS : styles.meta}>
      <span className={styles.kind}><i style={{ background: k.color }} />{k.label}</span>
      {r.prep_min ? <span>{r.prep_min} мин</span> : null}
      {m ? <span>{round(m.kcal)} ккал</span> : null}
      {m ? <span className={styles.prot}>{round(m.protein)} г П</span> : null}
    </span>
  )
}

/* ── Листът на рецептата ──────────────────────────────────────────────── */

const PLAN = [
  { id: 'tonight', label: 'Довечера', at: (n) => at(n, 0, 19, 0) },
  { id: 'lunch', label: 'Утре обед', at: (n) => at(n, 1, 12, 30) },
  { id: 'dinner', label: 'Утре вечер', at: (n) => at(n, 1, 19, 0) },
  { id: 'sat', label: 'Събота', at: (n) => { const d = (6 - n.getDay() + 7) % 7 || 7; return at(n, d, 12, 0) } },
]
function at(n, days, h, m) { const x = new Date(n); x.setDate(x.getDate() + days); x.setHours(h, m, 0, 0); return x }

function RecipeSheet({ r, now, onClose, onSave, onEdit, onCopy, onDelete, addNote, say }) {
  const [portions, setPortions] = useState(Number(r.servings) || 1)
  const [have, setHave] = useState({})
  const [doneSteps, setDoneSteps] = useState({})
  const [planOpen, setPlanOpen] = useState(false)
  const [view, setView] = useState('recipe')
  const [zoomed, setZoomed] = useState(false)
  const [draft, setDraft] = useState('')
  const variants = Array.isArray(r.variants) ? r.variants : []
  const base = Number(r.servings) || 1
  const f = portions / base
  const m = perServing(r)
  const k = kindOf(r.kind)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  function cooked() {
    const prev = { cooked: r.cooked, cooked_at: r.cooked_at }
    onSave({ cooked: (r.cooked || 0) + 1, cooked_at: new Date().toISOString() })
    say?.('Отбелязано: сготвено', () => onSave(prev))
  }
  async function shop() {
    const items = (r.ingredients || []).filter((_, ix) => !have[ix])
      .map((i) => ({ t: Number(i.qty) ? `${i.name} — ${qtyText(i.qty, f)} ${i.unit}` : i.name, done: false }))
    if (!items.length) { say?.('Всичко го имаш'); return }
    await addNote({ title: `Пазар: ${r.title}`, area: 'home', checklist: items })
    say?.(`В бележките: ${items.length} за пазара`)
  }
  async function plan(p) {
    const when = p.at(now)
    await addNote({ title: `Готви: ${r.title}`, area: 'home', remind_at: when.toISOString(), body: portions !== base ? `${portions} порции` : '' })
    setPlanOpen(false)
    say?.(`Напомняне: ${p.label.toLowerCase()}, ${when.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })}`)
  }

  function addVariant(e) {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    onSave({ variants: [...variants, { text, at: new Date().toISOString() }] })
    setDraft('')
  }
  function dropVariant(ix) {
    const prev = variants
    onSave({ variants: variants.filter((_, j) => j !== ix) })
    say?.('Махнато', () => onSave({ variants: prev }))
  }
  function triedVariant(ix) {
    onSave({ variants: variants.map((v, j) => (j === ix ? { ...v, tried: (v.tried || 0) + 1, tried_at: new Date().toISOString() } : v)) })
    say?.('Отбелязано: пробвано')
  }

  const steps = (r.steps || []).map((s) => (typeof s === 'string' ? s : s.text)).filter(Boolean)
  const total = m ? { kcal: m.kcal * portions, protein: m.protein * portions, carbs: m.carbs * portions, fat: m.fat * portions } : null
  const kc = total ? total.protein * 4 + total.carbs * 4 + total.fat * 9 || 1 : 1

  return (
    <div className={styles.scrim} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={r.title} onClick={(e) => e.stopPropagation()}>
        <div className={styles.hero}>
          {r.photo
            ? <button type="button" className={styles.heroBtn} onClick={() => setZoomed(true)} aria-label="Снимката на цял екран"><Photo r={r} big /></button>
            : <Photo r={r} big />}
          <button type="button" className={styles.close} onClick={onClose} aria-label="Затвори">×</button>
        </div>
        {zoomed && <Zoom r={r} onClose={() => setZoomed(false)} />}

        <div className={styles.sheetIn}>
          <div className={styles.titleRow}>
            <h2 className={styles.h2}>{r.title}</h2>
            <button type="button" className={styles.starBig} aria-pressed={!!r.fav} aria-label={r.fav ? 'Махни от любими' : 'Към любими'} onClick={() => onSave({ fav: !r.fav })}>★</button>
          </div>
          <div className={styles.tags}>
            <span className={styles.kind}><i style={{ background: k.color }} />{k.label}</span>
            {r.to_try && <span className={styles.tryTag}>За пробване</span>}
            <span>{originOf(r)}</span>
            {r.prep_min ? <span>{r.prep_min} мин</span> : null}
            {(r.tags || []).map((t) => <span key={t}>{t}</span>)}
            {r.url && <a href={r.url} target="_blank" rel="noreferrer">Източник ↗</a>}
          </div>

          <div className={styles.seg} role="group" aria-label="Изглед">
            <button type="button" aria-pressed={view === 'recipe'} onClick={() => setView('recipe')}>Рецепта</button>
            <button type="button" aria-pressed={view === 'custom'} onClick={() => setView('custom')}>Къстъм{variants.length ? ` · ${variants.length}` : ''}</button>
          </div>

          {view === 'recipe' ? (<>
          {total && (
            <section className={styles.macros} aria-label="Макроси">
              <div className={styles.kcal}><b>{round(total.kcal)}</b> ккал{portions !== 1 ? ` за ${String(portions).replace('.', ',')} порции` : ''}</div>
              <div className={styles.bar} aria-hidden="true">
                <span style={{ width: `${(total.protein * 4 / kc) * 100}%`, background: 'var(--series-1)' }} />
                <span style={{ width: `${(total.carbs * 4 / kc) * 100}%`, background: 'var(--warn)' }} />
                <span style={{ width: `${(total.fat * 9 / kc) * 100}%`, background: 'var(--cat-clothes)' }} />
              </div>
              <dl className={styles.mx}>
                <div><dt><i style={{ background: 'var(--series-1)' }} />Протеин</dt><dd>{round(total.protein)} г</dd></div>
                <div><dt><i style={{ background: 'var(--warn)' }} />Въглехидр.</dt><dd>{round(total.carbs)} г</dd></div>
                <div><dt><i style={{ background: 'var(--cat-clothes)' }} />Мазнини</dt><dd>{round(total.fat)} г</dd></div>
              </dl>
            </section>
          )}

          <section className={styles.sec}>
            <div className={styles.secHead}>
              <h3 className={styles.h3}>Съставки</h3>
              <div className={styles.stepper} aria-label="Порции">
                <button type="button" onClick={() => setPortions((p) => Math.max(0.5, p - (p <= 1 ? 0.5 : 1)))} aria-label="По-малко порции">−</button>
                <span>{String(portions).replace('.', ',')} {portions === 1 ? 'порция' : 'порции'}</span>
                <button type="button" onClick={() => setPortions((p) => (p < 1 ? p + 0.5 : p + 1))} aria-label="Повече порции">+</button>
              </div>
            </div>
            {(r.ingredients || []).length ? (
              <ul className={styles.ing}>
                {r.ingredients.map((i, ix) => (
                  <li key={ix}>
                    <button type="button" aria-pressed={!!have[ix]} onClick={() => setHave((h) => ({ ...h, [ix]: !h[ix] }))}>
                      <span className={styles.box} aria-hidden="true" />
                      <span className={styles.ingN}>{i.name}{i.note ? <em>, {i.note}</em> : null}</span>
                      <span className={styles.ingQ}>{Number(i.qty) ? `${qtyText(i.qty, f)} ${i.unit}` : i.unit}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className={styles.muted}>Съставките не са записани.</p>}
            <p className={styles.hint}>Отметни каквото имаш — „За пазара“ взима само останалото.</p>
          </section>

          {steps.length > 0 && (
            <section className={styles.sec}>
              <h3 className={styles.h3}>Как</h3>
              <ol className={styles.steps}>
                {steps.map((s, ix) => (
                  <li key={ix}>
                    <button type="button" aria-pressed={!!doneSteps[ix]} onClick={() => setDoneSteps((d) => ({ ...d, [ix]: !d[ix] }))}>
                      <span className={styles.num}>{ix + 1}</span><span>{s}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {r.notes && (
            <section className={styles.sec}>
              <h3 className={styles.h3}>Бележки</h3>
              <p className={styles.notes}>{r.notes}</p>
            </section>
          )}

          </>) : (
            <section className={styles.sec} aria-label="Къстъм">
              <p className={styles.hint}>Как да го направиш някой път — друго месо, друга гарнитура, повече протеин, за Си.</p>
              {variants.length ? (
                <ul className={styles.vars}>
                  {variants.map((v, ix) => (
                    <li key={ix}>
                      <p>{v.text}</p>
                      <div className={styles.varFoot}>
                        <span>{v.tried ? `Пробвано ${v.tried} ${v.tried === 1 ? 'път' : 'пъти'}` : 'Непробвано'}</span>
                        <button type="button" className={styles.link} onClick={() => triedVariant(ix)}>Пробвах го</button>
                        <button type="button" className={styles.linkBad} onClick={() => dropVariant(ix)} aria-label={`Махни: ${v.text}`}>Махни</button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className={styles.muted}>Още няма варианти.</p>}
              <form className={styles.varAdd} onSubmit={addVariant}>
                <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Напр. с пуешко вместо пиле" aria-label="Нов вариант" />
                <button type="submit" className={styles.primary} disabled={!draft.trim()}>Добави</button>
              </form>
            </section>
          )}

          <p className={styles.cookedLine}>{r.cooked ? `Сготвено ${r.cooked} ${r.cooked === 1 ? 'път' : 'пъти'} · ${why(r, now).replace(/^Любимо\.\s*/, '')}` : r.to_try ? 'Не съм я правил още.' : 'Още не е отбелязвано като сготвено.'}</p>

          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={cooked}>Сготвих го</button>
            <button type="button" className={styles.ghost} onClick={shop}>За пазара</button>
            <button type="button" className={styles.ghost} aria-expanded={planOpen} onClick={() => setPlanOpen((o) => !o)}>Планирай</button>
          </div>
          {planOpen && (
            <div className={styles.planRow} role="group" aria-label="Кога">
              {PLAN.map((p) => <button key={p.id} type="button" className={styles.chip} onClick={() => plan(p)}>{p.label}</button>)}
            </div>
          )}
          {(r.to_try || r.source !== 'own') && (
            <button type="button" className={styles.copy} onClick={onCopy}>
              <b>Копирай в моите</b>
              <span>Сменяш снимката с твоя и каквото си направил иначе. Тази остава.</span>
            </button>
          )}
          <div className={styles.foot}>
            <button type="button" className={styles.link} onClick={onEdit}>Редактирай</button>
            <button type="button" className={styles.linkBad} onClick={onDelete}>Изтрий</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ── Редакторът ───────────────────────────────────────────────────────── */

function RecipeEditor({ r, copy, startTry, onClose, onSave }) {
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState('')
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const [f, setF] = useState(() => ({
    title: r?.title || '',
    kind: r?.kind || 'main',
    source: r?.source || (startTry ? 'other' : 'own'),
    to_try: r ? !!r.to_try : !!startTry,
    author: r?.author || '',
    url: r?.url || '',
    photo: r?.photo || '',
    prep_min: r?.prep_min ?? '',
    servings: r?.servings ?? 1,
    ing: (r?.ingredients || []).map(lineOf).join('\n'),
    steps: (r?.steps || []).map((s) => (typeof s === 'string' ? s : s.text)).join('\n'),
    tags: (r?.tags || []).join(', '),
    notes: r?.notes || '',
    kcal: r?.macros?.kcal ?? '', protein: r?.macros?.protein ?? '', carbs: r?.macros?.carbs ?? '', fat: r?.macros?.fat ?? '',
  }))
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const parsed = useMemo(() => f.ing.split('\n').map(parseLine).filter(Boolean), [f.ing])
  // старите per100 остават към съставката със същото име
  const ingredients = useMemo(() => parsed.map((p) => {
    const old = (r?.ingredients || []).find((i) => i.name.toLowerCase() === p.name.toLowerCase())
    return old?.per100 ? { ...p, per100: old.per100 } : p
  }), [parsed, r])
  const auto = perServing({ ingredients, servings: f.servings })

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit(e) {
    e.preventDefault()
    const title = f.title.trim()
    if (!title || busy) return
    setBusy(true); setBad('')
    let photo = f.photo.trim() || null
    if (file) {
      try { photo = await uploadPhoto(file) } catch (x) { setBad(`Снимката не се качи: ${x?.message || 'не се чете'}`); setBusy(false); return }
    }
    const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')))
    const macros = [f.kcal, f.protein, f.carbs, f.fat].some((v) => v !== '' && v != null)
      ? { kcal: num(f.kcal) || 0, protein: num(f.protein) || 0, carbs: num(f.carbs) || 0, fat: num(f.fat) || 0 } : null
    await onSave({
      title,
      to_try: f.to_try,
      kind: f.kind,
      source: f.source,
      author: f.author.trim() || null,
      url: f.url.trim() || null,
      photo,
      prep_min: num(f.prep_min),
      servings: num(f.servings) || 1,
      ingredients,
      steps: f.steps.split('\n').map((s) => s.trim().replace(/^\d+[.)]\s*/, '')).filter(Boolean),
      tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
      notes: f.notes.trim() || null,
      macros,
    })
  }

  return (
    <div className={styles.scrim} onClick={onClose}>
      <form className={styles.sheet} onSubmit={submit} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={copy ? 'Копие в моите' : r ? 'Редактирай рецепта' : 'Нова рецепта'}>
        <div className={styles.sheetIn}>
          <div className={styles.editTop}>
            <h2 className={styles.h2}>{copy ? 'Копие в моите' : r ? 'Редактирай' : 'Нова рецепта'}</h2>
            <button type="button" className={styles.ghost} onClick={onClose}>Откажи</button>
            <button type="submit" className={styles.primary} disabled={!f.title.trim() || busy}>{busy ? 'Записва…' : 'Запиши'}</button>
          </div>
          {bad && <p className={styles.err} role="alert">{bad}</p>}

          <div className={styles.shot}>
            {preview || f.photo ? <img src={preview || f.photo} alt="Снимката на рецептата" /> : <span aria-hidden="true" />}
            <label className={styles.shotBtn}>
              <input type="file" accept="image/*" onChange={(e) => { const x = e.target.files?.[0]; if (x) setFile(x) }} />
              {preview || f.photo ? 'Смени снимката' : 'Добави снимка'}
            </label>
          </div>

          <label className={styles.field}><span>Име</span>
            <input value={f.title} onChange={set('title')} placeholder="Напр. Овесена каша с ябълка" autoFocus={!r} />
          </label>
          <div className={styles.field}><span>Вид</span>
            <div className={styles.chips}>
              {KINDS.map((k) => (
                <button key={k.id} type="button" className={styles.chip} aria-pressed={f.kind === k.id} onClick={() => setF((x) => ({ ...x, kind: k.id }))}>
                  <i style={{ background: k.color }} />{k.label}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.field}><span>Къде</span>
            <div className={styles.seg}>
              <button type="button" aria-pressed={!f.to_try} onClick={() => setF((x) => ({ ...x, to_try: false }))}>В рецептите</button>
              <button type="button" aria-pressed={f.to_try} onClick={() => setF((x) => ({ ...x, to_try: true }))}>За пробване</button>
            </div>
          </div>
          <div className={styles.field}><span>Чия е</span>
            <div className={styles.seg}>
              {SOURCES.slice(1).map((s) => (
                <button key={s.id} type="button" aria-pressed={f.source === s.id} onClick={() => setF((x) => ({ ...x, source: s.id }))}>{s.label}</button>
              ))}
            </div>
          </div>
          {f.source === 'other' && (
            <label className={styles.field}><span>От кого / откъде</span><input value={f.author} onChange={set('author')} placeholder="Напр. мама, @профил в Instagram" /></label>
          )}
          <div className={styles.two}>
            <label className={styles.field}><span>Минути</span><input inputMode="numeric" value={f.prep_min} onChange={set('prep_min')} placeholder="20" /></label>
            <label className={styles.field}><span>Порции</span><input inputMode="decimal" value={f.servings} onChange={set('servings')} /></label>
          </div>
          <label className={styles.field}><span>Съставки — по една на ред</span>
            <textarea rows={6} value={f.ing} onChange={set('ing')} placeholder={'200 г пилешко филе, сурово\n100 г ориз\n2 бр яйца\nсол'} />
          </label>
          {parsed.length > 0 && (
            <p className={styles.hint}>Разчетох {parsed.length}: {parsed.slice(0, 4).map((p) => (Number(p.qty) ? `${p.qty} ${p.unit} ${p.name}` : p.name)).join(' · ')}{parsed.length > 4 ? ' …' : ''}</p>
          )}
          <label className={styles.field}><span>Как — по една стъпка на ред</span>
            <textarea rows={5} value={f.steps} onChange={set('steps')} placeholder={'Сваряваш ориза.\nЗапичаш пилето без олио.'} />
          </label>
          <div className={styles.field}><span>Макроси на порция {auto ? '(смятат се от съставките)' : '(по желание)'}</span>
            {auto ? (
              <p className={styles.hint}>{round(auto.kcal)} ккал · {round(auto.protein)} г П · {round(auto.carbs)} г В · {round(auto.fat)} г М</p>
            ) : (
              <div className={styles.four}>
                <input inputMode="decimal" value={f.kcal} onChange={set('kcal')} placeholder="ккал" aria-label="Калории" />
                <input inputMode="decimal" value={f.protein} onChange={set('protein')} placeholder="П" aria-label="Протеин" />
                <input inputMode="decimal" value={f.carbs} onChange={set('carbs')} placeholder="В" aria-label="Въглехидрати" />
                <input inputMode="decimal" value={f.fat} onChange={set('fat')} placeholder="М" aria-label="Мазнини" />
              </div>
            )}
          </div>
          <label className={styles.field}><span>Етикети, със запетая</span><input value={f.tags} onChange={set('tags')} placeholder="бързо, много протеин" /></label>
          <label className={styles.field}><span>Бележки</span><textarea rows={3} value={f.notes} onChange={set('notes')} placeholder="Варианти, замени, какво да внимаваш" /></label>
          <label className={styles.field}><span>Снимка от адрес</span><input value={f.photo} onChange={(e) => { setFile(null); set('photo')(e) }} placeholder="https://…" inputMode="url" /></label>
          <label className={styles.field}><span>Източник (линк)</span><input value={f.url} onChange={set('url')} placeholder="https://…" inputMode="url" /></label>
        </div>
      </form>
    </div>
  )
}
