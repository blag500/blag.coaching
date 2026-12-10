import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../lib/supabase'
import { haptic } from '../../lib/haptics'
import { useExerciseLibrary } from '../../hooks/useExerciseLibrary'
import { useAuth } from '../../contexts/AuthContext'
import { useSettings } from '../../contexts/SettingsContext'
import { useExercisePhotos } from '../../hooks/useExercisePhotos'
import { useExerciseMap } from '../../hooks/useExerciseMap'
import { FINE_MUSCLES, guessMuscle } from '../../utils/recovery'
import { setPace, formatPace } from '../../utils/setPace'
import styles from './DayLog.module.css'

/** Blank row for a set that has not been entered yet. */
const EMPTY = { id: null, weight: '', reps: '', created_at: null }

/** Long enough that it does not fire mid-number, short enough that putting the
 *  phone down never loses a set. Blur commits sooner than this anyway. */
const AUTOSAVE_MS = 1200

/** What a row is worth saving as — two rows with the same signature are the
 *  same set, so nothing is written twice. */
const sig = r => `${r.weight}|${r.reps}`

/** One plate's worth of adjustment. The stepper moves the load, not the reps —
 *  reps get typed once and then mostly repeat. */
const STEP = 2.5

/** When the rest chip stops counting up quietly and says you are good to go —
 *  and buzzes once, for the eyes that are not on the phone. A middle default
 *  between a heavy triple and an isolation drop set. */
const REST_TARGET = 120

/** The set a new row most likely repeats: the nearest one above it with a
 *  weight in it. What "carry the last set" and the ghost placeholders read off. */
function prevSet(sets, i) {
  for (let j = i - 1; j >= 0; j--) {
    if (String(sets[j]?.weight).trim() !== '') return sets[j]
  }
  return null
}

/** What a finished exercise says on its one line, once it is folded away. */
function summarise(t, sets) {
  const done = sets.filter(s => s.id && s.weight !== '')
  if (!done.length) return ''
  const weights = [...new Set(done.map(s => String(s.weight)))]
  // The usual case is one load across the sets, and repeating it three times
  // says nothing three times.
  if (weights.length === 1) {
    return t('dl.topSet', { kg: weights[0], reps: done.map(s => s.reps || '?').join(', ') })
  }
  return done.map(s => `${s.weight}×${s.reps || '?'}`).join(' · ')
}

/**
 * A day's exercises, opened from the calendar and written to in place.
 *
 * One row per set, because a set of four is almost never four identical sets —
 * 80×10, 80×9, 80×7, 80×6 is what actually happens. The programme's prescribed
 * count decides how many rows appear, so the form already has the shape of the
 * session.
 *
 * The row itself is only the numbers. A save button and a delete button on
 * every row put thirty-six controls on a six-exercise day, nearly all of them
 * for something done rarely or not at all: typing a number and moving on is the
 * actual gesture, so that is what saves. Emptying a row deletes it, which is
 * what empty already means.
 */
/* Часовникът на почивката е отделна част, за да тиктака само той. Докато
   живееше в DayLog, всяка секунда прерисуваше целия дневник — всички
   упражнения и всички полета — заради едно число. Бръмва веднъж, щом стигне
   целта: единственият знак, който стига до теб, когато екранът е тъмен на
   пейката до теб. */
function RestClock({ since, onStop }) {
  const { t } = useSettings()
  const [now, setNow] = useState(Date.now())
  const buzzed = useRef(false)
  useEffect(() => {
    buzzed.current = false
    setNow(Date.now())
    const id = setInterval(() => {
      setNow(Date.now())
      if (!buzzed.current && (Date.now() - since) / 1000 >= REST_TARGET) {
        buzzed.current = true
        haptic('alarm')
      }
    }, 1000)
    return () => clearInterval(id)
  }, [since])
  const sec  = Math.max(0, Math.floor((now - since) / 1000))
  const over = sec >= REST_TARGET
  return (
    <button
      type="button"
      className={`${styles.rest} ${over ? styles.restDone : ''}`}
      onClick={onStop}
      title={t('dl.stopRest')}
    >
      {over ? t('dl.restOver', { time: formatPace(sec) }) : t('dl.resting', { time: formatPace(sec) })}
    </button>
  )
}

export default function DayLog({ date, blockLabels, blocks, onLogged, onComplete, completeOnLoad = false }) {
  const { t } = useSettings()
  const { user } = useAuth()
  const { restTimer } = useSettings()
  const [rows, setRows] = useState({})   // planned name → [{ id, weight, reps }]
  const [lastSess, setLastSess] = useState({}) // planned name → last session's sets
  const [rest, setRest] = useState(null) // { name, since } — the running rest clock
  const [saved, setSaved] = useState(null)
  /* Заместителят преживява излизането от страницата.
     Дотук той съществуваше само през логнатите сетове: редът в базата носи
     `replaces`, и оттам се възстановяваше при връщане. Но човек избира с какво
     ще замени преди да е вдигнал каквото и да било — а дотогава изборът му
     нямаше къде да живее и се губеше. Тук стои до деня, на който принадлежи,
     както и разгънатите упражнения точно отдолу. Базата остава по-силната
     дума: щом има логнат сет, той казва какво наистина е правено. */
  const swapKey = `blag_daylog_swap_${date}`
  const [swap, setSwap] = useState(() => {   // planned name → what stood in, today
    try { return JSON.parse(localStorage.getItem(swapKey) || '{}') }
    catch { return {} }
  })
  const [editing, setEditing] = useState(null)
  // Explicit fold state, overrides the default. Persisted per date in
  // localStorage so leaving the block for the split picker and coming back
  // keeps the exercises the user just folded folded, instead of unfolding
  // everything on remount.
  const openKey = `blag_daylog_open_${date}`
  const [open, setOpen] = useState(() => {
    try { return JSON.parse(localStorage.getItem(openKey) || '{}') }
    catch { return {} }
  })
  useEffect(() => {
    try { localStorage.setItem(openKey, JSON.stringify(open)) }
    catch { /* quota — the fold state is a nice-to-have */ }
  }, [open, openKey])
  useEffect(() => {
    try {
      const kept = Object.fromEntries(
        Object.entries(swap).filter(([, v]) => String(v).trim() !== ''),
      )
      if (Object.keys(kept).length) localStorage.setItem(swapKey, JSON.stringify(kept))
      else localStorage.removeItem(swapKey)
    } catch { /* quota — заместителят е удобство, не запис */ }
  }, [swap, swapKey])

  const { byName: photos } = useExercisePhotos()
  const { map: exerciseMap, setGroup: setExerciseGroup, clearGroup: clearExerciseGroup } = useExerciseMap()
  /* Заготовките — четат се веднъж за целия дневник, а не при всяко
     отваряне на молива: списъкът е един и същият за всички редове. */
  const { items: libItems, add: libAdd, update: libUpdate } = useExerciseLibrary()
  // Кой мускул е избран в панела за заместване, по планирано упражнение.
  const [swapMuscle, setSwapMuscle] = useState({})
  const [zoom, setZoom] = useState(null)

  // Autosave reads the newest values from a ref: a debounced call fired from a
  // closure would still be holding whatever was on screen when the timer was
  // set, and would save the number as it looked one keystroke ago.
  const rowsRef    = useRef(rows)
  const swapRef    = useRef(swap)
  const timers     = useRef({})
  const inflight   = useRef({})
  /* Редове, чието записване е било пропуснато, защото предишното още е било в
     полет. Без тази бележка пропуснатото не се връщаше никога. */
  const pending    = useRef({})
  const lastSaved  = useRef({})
  useEffect(() => { rowsRef.current = rows }, [rows])
  useEffect(() => { swapRef.current = swap }, [swap])

  const exercises = (blocks ?? [])
    .filter(b => blockLabels.includes(b.label))
    .flatMap(b => (b.exercises ?? []).map(e => ({ ...e, block: b.label })))

  /* Всичко, с което може да се замести: заготовките и упражненията от целия
     план, по едно на име. Заготовката печели при еднакво име — тя е изрично
     записана като заместител, с мускул, който човекът е избрал сам. */
  const swapPool = useMemo(() => {
    const out = new Map()
    for (const it of libItems) {
      const key = it.name.trim().toLowerCase()
      if (!out.has(key)) out.set(key, { key, name: it.name, muscle: it.muscle || exerciseMap[it.name] || guessMuscle(it.name), set: !!(it.muscle || exerciseMap[it.name]), from: 'lib' })
    }
    for (const b of blocks ?? []) {
      // Кардиото и подвижността от деня за почивка не са заместител на лежанка.
      if (b.isRest || /ПОЧИВК|\bREST\b/.test((b.label || '').toUpperCase())) continue
      for (const e of b.exercises ?? []) {
        const key = String(e.name || '').trim().toLowerCase()
        if (!key || out.has(key)) continue
        out.set(key, { key, name: e.name, muscle: e.muscle || exerciseMap[e.name] || guessMuscle(e.name), set: !!(e.muscle || exerciseMap[e.name]), from: 'plan', block: b.label })
      }
    }
    return [...out.values()]
  }, [libItems, blocks, exerciseMap])
  const knownMuscle = name => {
    const key = name.trim().toLowerCase()
    // Само изрично зададеното: догадката по име не бива да крие избора отдолу.
    return !!(exerciseMap[name] || swapPool.find(c => c.key === key)?.set)
  }

  const load = useCallback(() => {
    if (!user?.id) return
    supabase
      .from('exercise_logs')
      .select('id, exercise_name, weight, reps, sets, set_index, replaces, created_at')
      .eq('user_id', user.id)
      .eq('date', date)
      .then(({ data }) => {
        const m = {}
        const sw = {}
        for (const ex of exercises) {
          const planned = Math.max(1, parseInt(ex.sets) || 1)
          // Rows logged under the planned name, or under whatever stood in for
          // it that day — otherwise a substituted session reads as a skipped one.
          const mine = (data ?? [])
            .filter(r => r.exercise_name === ex.name || r.replaces === ex.name)
            .sort((a, b) => (a.set_index ?? 0) - (b.set_index ?? 0))

          const stood = mine.find(r => r.replaces === ex.name)
          if (stood) sw[ex.name] = stood.exercise_name

          const count = Math.max(planned, mine.length)
          m[ex.name] = Array.from({ length: count }, (_, i) => {
            const hit = mine[i]
            const row = hit
              ? { id: hit.id, weight: hit.weight ?? '', reps: hit.reps ?? '', created_at: hit.created_at }
              : { ...EMPTY }
            // Remembered as already stored, so simply focusing a loaded row and
            // leaving it does not write it back unchanged.
            lastSaved.current[`${ex.name}-${i}`] = sig(row)
            return row
          })
        }
        setRows(m)
        /* Базата отгоре, не вместо: логнатият сет казва какво наистина е
           правено и бие всичко, но упражнение, което човек е заместил и още
           не е започнал, няма ред в базата и трябва да оцелее презареждането. */
        setSwap(prev => ({ ...prev, ...sw }))
      })
  }, [user?.id, date, JSON.stringify(exercises.map(e => e.name + e.sets))])

  useEffect(() => { load() }, [load])

  /* Последната серия затваря тренировката. Дотук редът в списъка оставаше
     „В ход" и след като всичко е вписано — чакаше натискане на бутон, за който
     човек, приключил в залата, вече не мисли. Броят се записаните серии срещу
     планираните; казва се веднъж, и пак само ако някоя серия бъде изтрита и
     после допълнена. При отваряне (без записване) — само ако родителят каже,
     иначе нарочно махнатата отметка би се връщала при всяко влизане. */
  const touched  = useRef(false)
  const reported = useRef(false)
  useEffect(() => {
    if (!exercises.length || !(touched.current || completeOnLoad)) return
    const complete = exercises.every(ex => {
      const planned = Math.max(1, parseInt(ex.sets) || 1)
      return (rows[ex.name] ?? []).filter(r => r.id).length >= planned
    })
    if (complete && !reported.current) { reported.current = true; onComplete?.() }
    if (!complete) reported.current = false
  }, [rows])

  // The last time each of these lifts was trained, set for set. It seeds the
  // ghost on a fresh row: the first set of the day opens on last session's
  // numbers, so repeating is one tap and progressing is one press of +.
  useEffect(() => {
    if (!user?.id || !exercises.length) return
    supabase
      .from('exercise_logs')
      .select('exercise_name, replaces, weight, reps, date, set_index')
      .eq('user_id', user.id)
      .lt('date', date)
      .order('date', { ascending: false })
      .order('set_index', { ascending: true })
      .limit(300)
      .then(({ data }) => {
        const byName = {}
        for (const ex of exercises) {
          const rows = (data ?? []).filter(
            r => r.exercise_name === ex.name || r.replaces === ex.name
          )
          if (!rows.length) continue
          // Newest row first, so its date is the session to echo — and only
          // that session's sets, in order.
          const day = rows[0].date
          byName[ex.name] = rows
            .filter(r => r.date === day)
            .sort((a, b) => (a.set_index ?? 0) - (b.set_index ?? 0))
            .map(r => ({ weight: r.weight, reps: r.reps }))
        }
        setLastSess(byName)
      })
  }, [user?.id, date, JSON.stringify(exercises.map(e => e.name))])

  /** What an empty row echoes: the set above it today if there is one, else the
   *  matching set from last session (its last set if the counts differ). */
  const echo = (sets, i, name) =>
    prevSet(sets, i) ?? lastSess[name]?.[i] ?? lastSess[name]?.at(-1) ?? null


  /** A finished set starts the clock over — unless the user turned the rest
   *  timer off in Profile, in which case saved sets stay quiet. */
  function startRest(name) {
    if (!restTimer) return
    setRest({ name, since: Date.now() })
  }

  /** Every pending timer fires before the panel goes, so a set typed and then
   *  closed straight away is still on record.
   *
   *  Through a ref, not the closure: this runs once at unmount and would
   *  otherwise be holding the first render's `date`, writing the last set of a
   *  session to whichever day the panel was first opened on. */
  const commitRef = useRef(null)
  useEffect(() => {
    commitRef.current = commit
  })
  useEffect(() => () => {
    for (const key of Object.keys(timers.current)) {
      clearTimeout(timers.current[key])
      const cut = key.lastIndexOf('-')
      commitRef.current?.(key.slice(0, cut), +key.slice(cut + 1))
    }
  }, [])

  /** Праща наново реда, чието записване е било пропуснато, докато предишното е
   *  било в полет. Не веднага, а след кадър: иначе двата записа се редят един
   *  след друг толкова бързо, че сървърът вижда втория преди края на първия. */
  function drain(name, i) {
    const key = `${name}-${i}`
    if (!pending.current[key]) return
    pending.current[key] = false
    setTimeout(() => commit(name, i), 60)
  }

  /**
   * Write the row if it has changed. Emptied rows are deleted: a set with no
   * numbers in it is a set that did not happen, and that is what clearing it
   * has always looked like.
   */
  async function commit(name, i) {
    const r = rowsRef.current[name]?.[i]
    if (!user || !r) return
    const key = `${name}-${i}`
    /* Тук се губеха повторенията.
     *
     * Пишеш тежестта, минаваш на повторенията — напускането на полето записва
     * реда още тогава, само с тежестта. На телефон в зала този запис пътува
     * половин секунда. Междувременно повторенията са написани и техният запис
     * пада точно в този прозорец: заварва предишния в полет и се отказва. И
     * тъй като никой не го праща наново, повторенията остават само на екрана.
     *
     * Оттам идва и оплакването „всичко изглежда наред, но накрая не е
     * записано" — и „трябва едно по едно упражнение", защото бавното писане
     * разминава двата записа.
     *
     * Сега пропуснатото се отбелязва и тръгва, щом предишното се върне. */
    if (inflight.current[key]) { pending.current[key] = true; return }
    if (lastSaved.current[key] === sig(r)) return

    const blank = String(r.weight).trim() === '' && String(r.reps).trim() === ''

    if (blank) {
      if (!r.id) { lastSaved.current[key] = sig(r); return }
      inflight.current[key] = true
      await supabase.from('exercise_logs').delete().eq('id', r.id)
      inflight.current[key] = false
      drain(name, i)
      lastSaved.current[key] = sig(EMPTY)
      touched.current = true
      setRows(prev => ({
        ...prev,
        [name]: prev[name].map((x, j) => (j === i ? { ...EMPTY } : x)),
      }))
      onLogged?.()
      return
    }

    // Reps alone are not a set yet — the weight is what is being recorded.
    if (String(r.weight).trim() === '') return

    // A fresh row, not an edit to one already saved — this is the moment a set
    // is actually finished, so it is the moment rest starts.
    const isNew = !r.id
    inflight.current[key] = true
    // Logged under whatever was actually done, with a note of what it replaced —
    // so the substitute builds its own history and the planned lift knows why
    // it has a gap that week.
    const done = swapRef.current[name] || name
    // Bulgarian iOS decimal keys deliver a comma; parseFloat treats "60,5" as
    // 60. Normalising before parsing is what lets a half plate save.
    const parsedWeight = parseFloat(String(r.weight).replace(',', '.')) || 0
    const payload = {
      user_id: user.id,
      date,
      exercise_name: done,
      weight: parsedWeight,
      reps:   parseInt(r.reps) || null,
      sets:   1,
      set_index: i,
      replaces: done === name ? null : name,
    }

    const { data, error } = r.id
      ? await supabase.from('exercise_logs').update(payload).eq('id', r.id).select().single()
      : await supabase.from('exercise_logs').insert(payload).select().single()

    inflight.current[key] = false
    drain(name, i)
    if (error) return

    lastSaved.current[key] = sig(r)
    touched.current = true
    setRows(prev => ({
      ...prev,
      [name]: prev[name].map((x, j) => (j === i ? { ...x, id: data.id, created_at: data.created_at } : x)),
    }))
    setSaved(key)
    /* Записаната серия се потвърждава и с пръст, не само с отметка на екрана:
       телефонът често е оставен настрани, а погледът е на щангата. */
    haptic('success')
    setTimeout(() => setSaved(s => (s === key ? null : s)), 1400)
    if (isNew) startRest(name)
    if (done !== name) keepSubstitute(name, done)
    onLogged?.()
  }

  /* Написаното на ръка от молива влиза в заготовките.
     Името, мускулът и схемата вече са известни — да се пише второ път на
     страницата със заготовките е труд без нова информация. Влиза едва при
     първата записана серия, не при писане: недописано или размислено име не
     е упражнение. Каквото вече е в списъка за заместване — заготовка или
     упражнение от плана — не се добавя. */
  const keptRef = useRef(new Set())
  function keepSubstitute(planned, done) {
    const key = done.trim().toLowerCase()
    if (!key || keptRef.current.has(key)) return
    keptRef.current.add(key)
    if (swapPool.some(c => c.key === key)) return
    const ex = exercises.find(e => e.name === planned)
    const scheme = ex?.sets && ex?.reps ? `${ex.sets} × ${ex.reps}`.slice(0, 40) : ''
    libAdd({ name: done.trim(), scheme, muscle: exerciseMap[done.trim()] || guessMuscle(done) || null })
  }

  /* Името се сменя след първата серия, не само преди нея.
     В залата човек вдига, записва, и чак тогава вижда, че машината е друга.
     Дотук смяната важеше само за следващите серии: вече записаните оставаха
     под планираното име, без `replaces` — заместител, който базата не знае,
     и затова и не влизаше в заготовките. Тук днешните серии на упражнението
     се пренаписват на казаното сега, а отмяната ги връща. */
  async function relabel(planned, typed) {
    const done = String(typed ?? '').trim() ? typed : planned
    const ids = (rowsRef.current[planned] ?? []).filter(r => r.id).map(r => r.id)
    if (!ids.length) return
    const patch = { exercise_name: done, replaces: done === planned ? null : planned }
    const results = await Promise.all(ids.map(id =>
      supabase.from('exercise_logs').update(patch).eq('id', id)))
    if (results.some(r => r.error)) return
    if (done !== planned) keepSubstitute(planned, done)
    onLogged?.()
  }

  function edit(name, i, field, value) {
    setRows(prev => ({
      ...prev,
      [name]: prev[name].map((r, j) => (j === i ? { ...r, [field]: value } : r)),
    }))
    const key = `${name}-${i}`
    clearTimeout(timers.current[key])
    timers.current[key] = setTimeout(() => commit(name, i), AUTOSAVE_MS)
  }

  /** Same debounce as a keystroke: a filled row schedules its own save. */
  function schedule(name, i) {
    const key = `${name}-${i}`
    clearTimeout(timers.current[key])
    timers.current[key] = setTimeout(() => commit(name, i), AUTOSAVE_MS)
  }

  /**
   * Nudge the load by one plate. On an empty row this is also where the last
   * set carries over — the weight starts from the one above and the reps come
   * with it — so bumping a fresh row is one gesture: repeat, then correct.
   */
  function bump(name, i, dir) {
    setRows(prev => {
      const sets = prev[name]
      const r = sets[i]
      const prevR = echo(sets, i, name)
      const norm = v => parseFloat(String(v ?? '').replace(',', '.')) || 0
      const empty = String(r.weight).trim() === ''
      const base = empty ? norm(prevR?.weight) : norm(r.weight)
      const next = Math.max(0, Math.round((base + dir * STEP) * 2) / 2)
      const reps = empty && String(r.reps).trim() === '' ? (prevR?.reps ?? r.reps) : r.reps
      return {
        ...prev,
        [name]: sets.map((x, j) => (j === i ? { ...x, weight: String(next), reps } : x)),
      }
    })
    schedule(name, i)
  }

  /** Half plate on and off. iOS numpads in the app do not carry a comma or a
   *  dot, so decimals cannot be typed at all — a tap does what the keyboard
   *  will not, and toggles instead of adding so it never gets stuck at 62.5. */
  function toggleHalf(name, i) {
    setRows(prev => {
      const sets = prev[name]
      const r = sets[i]
      const prevR = echo(sets, i, name)
      const norm = v => parseFloat(String(v ?? '').replace(',', '.')) || 0
      const empty = String(r.weight).trim() === ''
      const base = empty ? norm(prevR?.weight) : norm(r.weight)
      const hasHalf = Math.abs(base - Math.floor(base) - 0.5) < 0.01
      const next = hasHalf ? Math.floor(base) : base + 0.5
      const reps = empty && String(r.reps).trim() === '' ? (prevR?.reps ?? r.reps) : r.reps
      return {
        ...prev,
        [name]: sets.map((x, j) => (j === i ? { ...x, weight: String(next), reps } : x)),
      }
    })
    schedule(name, i)
  }

  /** Carry the last set here whole — the same load and reps, no change. The
   *  stepper is for when there is a change; this is for when there is not. */
  function repeat(name, i) {
    let done = false
    setRows(prev => {
      const sets = prev[name]
      const p = echo(sets, i, name)
      if (!p) return prev
      done = true
      return {
        ...prev,
        [name]: sets.map((x, j) => (j === i ? { ...x, weight: String(p.weight), reps: p.reps } : x)),
      }
    })
    if (done) schedule(name, i)
  }

  /** Leaving a field is the clearest sign the number is finished. */
  function blur(name, i) {
    const key = `${name}-${i}`
    clearTimeout(timers.current[key])
    commit(name, i)
  }

  /** An extra set beyond the programme — it happened, so it can be recorded. */
  function addSet(name) {
    setRows(prev => ({ ...prev, [name]: [...prev[name], { ...EMPTY }] }))
  }

  if (!exercises.length) {
    return <p className={styles.empty}>{t('dl.noExercises')}</p>
  }

  return (
    <div className={styles.wrap}>
      {/* A framed card over a blurred screen, dismissed by tapping anywhere.
          Rendered into <body>: the tab panes carry a transform for the swipe,
          and a transformed ancestor becomes the containing block for everything
          fixed inside it, so "inset: 0" would mean the height of the scrolled
          page rather than the screen. */}
      {zoom && createPortal(
        <div className={styles.lightbox} onClick={() => setZoom(null)} role="dialog" aria-modal="true">
          <div className={styles.lightboxCard}>
            <img src={zoom.url} alt={zoom.name} className={styles.lightboxImg} />
            <span className={styles.lightboxName}>{zoom.name}</span>
          </div>
        </div>,
        document.body,
      )}

      {exercises.map(ex => {
        const sets = rows[ex.name] ?? []
        const doneCount = sets.filter(s => s.id).length
        const complete = sets.length > 0 && doneCount === sets.length
        // Stay open by default. Auto-folding on "complete" was firing on the
        // first set whenever the plan only prescribed one, and hiding rows
        // the user still wanted to add — a fold has to be their decision, not
        // the app's guess.
        const isOpen = open[ex.name] ?? true
        const shown  = swap[ex.name] || ex.name
        const pace   = setPace(sets.filter(s => s.id))

        // Photo attached in the editor, if any — quiet thumbnail that opens
        // into a lightbox on tap. No upload UI here; that lives with the plan.
        const photoUrl = photos[shown]
        const thumb = photoUrl ? (
          <button
            type="button"
            className={styles.thumb}
            onClick={() => setZoom({ url: photoUrl, name: shown })}
            aria-label={t('dl.viewAria', { name: shown })}
          >
            <img src={photoUrl} alt="" className={styles.thumbImg} />
          </button>
        ) : null

        if (!isOpen) {
          return (
            <div key={`${ex.block}-${ex.name}`} className={styles.folded}>
              {thumb}
              <button
                type="button"
                className={styles.foldedMain}
                onClick={() => setOpen(p => ({ ...p, [ex.name]: true }))}
              >
                <span className={styles.foldedTick}>✓</span>
                <span className={styles.foldedName}>{shown}</span>
                <span className={styles.foldedSum}>{summarise(t, sets)}</span>
              </button>
            </div>
          )
        }

        return (
          <div key={`${ex.block}-${ex.name}`} className={styles.exercise}>
            <div className={styles.head}>
              {thumb}
              <span className={styles.nameWrap}>
                <span className={styles.name}>{shown}</span>
                <button
                  type="button"
                  className={styles.swapBtn}
                  onClick={() => setEditing(editing === ex.name ? null : ex.name)}
                  aria-label={t('dl.swapAria', { name: ex.name })}
                >✎</button>
              </span>
              <span className={styles.target}>
                {doneCount}/{sets.length} × {ex.reps}
              </span>
              {complete && (
                <button
                  type="button"
                  className={styles.fold}
                  onClick={() => setOpen(p => ({ ...p, [ex.name]: false }))}
                  aria-label={t('dl.collapse')}
                >▴</button>
              )}
            </div>

            {/* Today only. The programme is untouched, so next session comes
                back to it on its own. */}
            {swap[ex.name] && (
              <span className={styles.swapNote}>{t('dl.swapNote', { name: ex.name })}</span>
            )}

            {editing === ex.name && (() => {
              // The name whose group tag we're editing — the substitute if the
              // user typed one, otherwise the planned lift. Group chips beneath
              // let them tell the app "this belongs to ГОРНА / ГРЪБ / ДОЛНА /
              // ЕКСТРА" so the mannequin and per-group stats stay right even
              // when the exercise name isn't recognised or drifts spellings.
              const tagName = (swap[ex.name] || ex.name).trim()
              const currentGroup = exerciseMap[tagName]
              return (
                <div className={styles.swapPanel}>
                  <div className={styles.swapRow}>
                    <input
                      className={styles.swapInput}
                      value={swap[ex.name] ?? ''}
                      placeholder={ex.name}
                      onChange={e => setSwap(p => ({ ...p, [ex.name]: e.target.value }))}
                      aria-label={t('dl.swapInput')}
                      autoFocus
                    />
                    <button type="button" className={styles.swapDone} onClick={() => { relabel(ex.name, swap[ex.name]); setEditing(null) }}>
                      {t('dl.swapDone')}
                    </button>
                    {swap[ex.name] && (
                      <button
                        type="button"
                        className={styles.swapReset}
                        onClick={() => { setSwap(p => ({ ...p, [ex.name]: '' })); relabel(ex.name, ''); setEditing(null) }}
                      >{t('dl.swapUndo')}</button>
                    )}
                  </div>

                  {/* Заместители по мускул.
                      Полето отгоре остава — винаги има упражнение, което го няма
                      в никакъв списък. Но честият случай е друг: заменяш RDL и
                      търсиш друго за задно бедро. Мускулът тръгва от планираното
                      упражнение; сменяш го и списъкът става за другия. Влизат и
                      заготовките, и упражненията от целия план — „Гребане" от
                      Upper A е заместител на гръб, без да е писано втори път. */}
                  {(() => {
                    const plannedMuscle = ex.muscle || exerciseMap[ex.name] || guessMuscle(ex.name) || ''
                    const m = swapMuscle[ex.name] ?? plannedMuscle
                    const pool = swapPool.filter(c => c.key !== ex.name.trim().toLowerCase())
                    const counts = {}
                    for (const c of pool) if (c.muscle) counts[c.muscle] = (counts[c.muscle] ?? 0) + 1
                    /* Написаното в полето отгоре пресява списъка: „calf" оставя
                       само прасците. Избран вече заместител не пресява — иначе
                       след избора в списъка остава само той. */
                    const typed = (swap[ex.name] ?? '').trim().toLowerCase()
                    const q = pool.some(c => c.key === typed) ? '' : typed
                    const list = pool.filter(c =>
                      (!m || q || c.muscle === m) && (!q || c.key.includes(q)))
                    /* „Всички" на секции по мускул — иначе е стена от бутони. */
                    const sections = m && !q
                      ? [{ id: m, list }]
                      : [...FINE_MUSCLES.map(fm => fm.id), null]
                          .map(id => ({ id, list: list.filter(c => (c.muscle ?? null) === id) }))
                          .filter(sec => sec.list.length)
                    if (!pool.length) return null
                    return (
                      <div className={styles.swapLib}>
                        <div className={styles.swapLibHead}>
                          <span className={styles.swapLibLabel}>{t('dl.swapFor')}</span>
                          <select
                            className={styles.swapGroupSelect}
                            value={m}
                            onChange={e => setSwapMuscle(p => ({ ...p, [ex.name]: e.target.value }))}
                            aria-label={t('dl.swapForAria')}
                          >
                            <option value="">{t('dl.swapAll', { n: pool.length })}</option>
                            {FINE_MUSCLES.map(fm => (
                              <option key={fm.id} value={fm.id}>
                                {t(fm.labelKey)}{counts[fm.id] ? ` (${counts[fm.id]})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                        {list.length ? sections.map(sec => (
                          <div key={sec.id ?? 'none'} className={styles.swapLibSection}>
                          {sections.length > 1 && (
                            <span className={styles.swapLibSectionTitle}>
                              {sec.id ? t(FINE_MUSCLES.find(fm => fm.id === sec.id)?.labelKey ?? '') : t('dl.swapOther')}
                            </span>
                          )}
                          <div className={styles.swapLibChips}>
                            {sec.list.map(c => (
                              <button
                                key={c.key}
                                type="button"
                                className={`${styles.swapLibChip} ${swap[ex.name] === c.name ? styles.swapLibChipHit : ''}`}
                                onClick={() => {
                                  haptic('toggle')
                                  setSwap(p => ({ ...p, [ex.name]: c.name }))
                                  // Мускулът на заместителя е известен — статистиката
                                  // не бива да чака той да се избере втори път отдолу.
                                  if (c.muscle && !exerciseMap[c.name]) setExerciseGroup(c.name, c.muscle)
                                  relabel(ex.name, c.name)
                                  setEditing(null)
                                }}
                              >
                                {c.name}
                                {c.from === 'plan' && <span className={styles.swapLibFrom}>{c.block}</span>}
                              </button>
                            ))}
                          </div>
                          </div>
                        )) : (
                          <span className={styles.swapLibEmpty}>{t('dl.swapNone')}</span>
                        )}
                      </div>
                    )
                  })()}

                  {!knownMuscle(tagName) && <div className={styles.swapGroups}>
                    <span className={styles.swapGroupsLabel}>{t('dl.muscleOf', { name: tagName })}</span>
                    <select
                      className={styles.swapGroupSelect}
                      value={currentGroup ?? ''}
                      onChange={e => {
                        const v = e.target.value
                        if (!v) clearExerciseGroup(tagName)
                        else setExerciseGroup(tagName, v)
                        // Влязлото в заготовките без мускул го получава оттук.
                        const lib = libItems.find(it => it.name.trim().toLowerCase() === tagName.toLowerCase())
                        if (v && lib && !lib.muscle) libUpdate(lib.id, { muscle: v })
                      }}
                      aria-label={t('dl.muscleAria')}
                    >
                      <option value="">{t('dl.choose')}</option>
                      {FINE_MUSCLES.map(m => (
                        <option key={m.id} value={m.id}>{t(m.labelKey)}</option>
                      ))}
                    </select>
                  </div>}
                </div>
              )
            })()}

            {sets.length > 0 && (
              <div className={styles.gridHead} aria-hidden="true">
                <span className={styles.hSet}>#</span>
                <span className={styles.hPrev}>{t('dl.hPrev')}</span>
                <span className={styles.hVal}>{t('dl.hWeight')}</span>
                <span className={styles.hVal}>{t('dl.hReps')}</span>
                <span className={styles.hCheck}>✓</span>
              </div>
            )}

            {sets.map((r, i) => {
              const key = `${ex.name}-${i}`
              const empty = String(r.weight).trim() === ''
              // The set we would echo — either the row above today, or last
              // session's. Shown as a chip in the "Пред." column; tapping it on
              // an empty row copies the numbers over in one move.
              const prev = empty ? echo(sets, i, ex.name) : null
              const prevLabel = prev
                ? `${prev.weight}${prev.reps != null ? ` × ${prev.reps}` : ''}`
                : '−'
              return (
                <div key={i} className={`${styles.setRow} ${r.id ? styles.setDone : ''}`}>
                  <span className={styles.setNo}>{i + 1}</span>

                  <button
                    type="button"
                    className={styles.prevChip}
                    onClick={prev ? () => repeat(ex.name, i) : undefined}
                    disabled={!prev}
                    tabIndex={-1}
                    title={prev ? t('dl.repeatPrev') : ''}
                  >
                    {prevLabel}
                  </button>

                  <div className={styles.field}>
                    <input
                      className={styles.input}
                      type="number"
                      step="0.5"
                      min="0"
                      inputMode="decimal"
                      value={r.weight}
                      placeholder={prev ? String(prev.weight) : ''}
                      onChange={e => edit(ex.name, i, 'weight', e.target.value)}
                      onBlur={() => blur(ex.name, i)}
                      aria-label={t('dl.kgAria', { name: ex.name, n: i + 1 })}
                    />
                  </div>

                  <div className={styles.field}>
                    <input
                      className={styles.input}
                      type="number" min="0" step="1" inputMode="numeric"
                      value={r.reps}
                      placeholder={prev ? String(prev.reps ?? ex.reps ?? '') : String(ex.reps ?? '')}
                      onChange={e => edit(ex.name, i, 'reps', e.target.value)}
                      onBlur={() => blur(ex.name, i)}
                      aria-label={t('dl.repsAria', { name: ex.name, n: i + 1 })}
                    />
                  </div>

                  {/* Per-set tick: reads the state (green when the row is on
                      record). Tap commits whatever is in the fields — a
                      keyboard-shy pattern the auto-save already covers on blur,
                      but a visible action anchors the row for people who like
                      to press something. */}
                  <button
                    type="button"
                    className={`${styles.checkBtn} ${r.id ? styles.checkOn : ''} ${saved === key ? styles.checkFlash : ''}`}
                    onClick={() => blur(ex.name, i)}
                    aria-label={r.id ? t('dl.saved') : t('dl.markSet')}
                    tabIndex={-1}
                  >
                    {r.id ? '✓' : ''}
                  </button>
                </div>
              )
            })}

            <div className={styles.footRow}>
              <button type="button" className={styles.addSet} onClick={() => addSet(ex.name)}>
                {t('dl.addSet')}
              </button>

              {/* While the clock is running it is the loud thing on the row;
                  tapping it stops it. Otherwise the quiet retrospective pace,
                  read off the save times, takes the slot back. */}
              {rest?.name === ex.name ? (
                <RestClock since={rest.since} onStop={() => setRest(null)} />
              ) : pace != null ? (
                <span className={styles.pace} title={t('dl.paceTitle')}>
                  {t('dl.pace', { time: formatPace(pace) })}
                </span>
              ) : null}

            </div>
          </div>
        )
      })}
    </div>
  )
}
