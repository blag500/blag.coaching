import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { haptic } from '../lib/haptics'
import { useAuth } from '../contexts/AuthContext'
import { enqueue } from '../lib/outbox'
import { localISO } from '../utils/date'

export function todayStr() {
  return localISO()
}

// A tiny per-day, per-user cache so re-opening the tab does not flash an empty
// log while the network round-trips. The initial state is seeded from it, and
// every successful fetch writes back — stale-while-revalidate for one screen.
//
// The AuthProvider resolves `user` asynchronously, so on first mount uid is
// undefined and the cache key would miss. We stamp the last-known uid on every
// successful write and fall back to it on read, which lets the very first paint
// after cold boot still show yesterday's meals instead of an empty page.
const CACHE_KEY = (uid, date) => `blag_food_log_${uid || 'anon'}_${date}`
const LAST_UID_KEY = 'blag_food_log_last_uid'
function resolveUid(uid) {
  if (uid) return uid
  try { return localStorage.getItem(LAST_UID_KEY) || null } catch { return null }
}
function readCache(uid, date) {
  const key = resolveUid(uid)
  if (!key) return []
  try { return JSON.parse(localStorage.getItem(CACHE_KEY(key, date)) || '[]') }
  catch { return [] }
}
function writeCache(uid, date, log) {
  if (!uid) return
  try {
    localStorage.setItem(CACHE_KEY(uid, date), JSON.stringify(log))
    localStorage.setItem(LAST_UID_KEY, uid)
  } catch { /* quota / private mode — silent, cache is a nice-to-have */ }
}

/** Вписване на готови редове отвън — оттам, където няма достъп до дневника.
 *
 *  Ботът разчита изречение в редове и човекът ги потвърждава, а дневникът е
 *  друга страница с друг екземпляр на този похват. Затова: един запис в базата
 *  и едно известие, което казва на всички отворени дневници, че денят е стар.
 *  Иначе вписаното с думи се вижда чак при следващото отваряне на ХРАНЕНЕ —
 *  и човекът го вписва втори път.
 */
export async function logFoodRows(userId, items, date = todayStr()) {
  if (!userId || !items?.length) return { error: 'nothing' }
  const rows = items.map(i => ({
    user_id: userId,
    date,
    name:    String(i.name).slice(0, 120),
    grams:   Math.max(0, Math.round(Number(i.grams) || 0)),
    kcal:    Math.round(Number(i.kcal) || 0),
    protein: Math.round((Number(i.protein) || 0) * 10) / 10,
    carbs:   Math.round((Number(i.carbs)   || 0) * 10) / 10,
    fat:     Math.round((Number(i.fat)     || 0) * 10) / 10,
    /* Разчетеното от изречение е догадка, докато не съвпадне с негова храна.
       Стои в реда, за да може денят да се чете честно после.
       Булево, не низ: колоната е boolean и низът „bot" се отхвърляше от базата.
       Записът падаше, отиваше в опашката и се губеше, а на екрана пишеше
       „Вписано в дневника" — най-лошият вид грешка, защото човекът я научава
       чак вечерта, когато сборът не излиза. */
    estimated: i.approx ? true : null,
    meal_type: i.meal ?? null,
  }))
  const { error } = await supabase.from('food_logs').insert(rows)
  if (error) {
    /* Мрежата я няма — редът чака в опашката и ще замине. Но базата, която
       отказва реда, е друго: тя ще го отказва и на стотния опит. Затова
       грешката се връща, вместо да се преглътне: екран, който казва „вписано"
       за нещо, което никога няма да се впише, е по-лош от екран, който казва
       „не стана". */
    for (const row of rows) enqueue({ table: 'food_logs', op: 'insert', row })
    window.dispatchEvent(new CustomEvent('blag:food-log'))
    return { error, queued: true }
  }
  window.dispatchEvent(new CustomEvent('blag:food-log'))
  return { error: null }
}

export function useFoodLog() {
  const { user } = useAuth()
  const [selectedDate, setSelectedDate] = useState(todayStr())
  const [log, setLog] = useState(() => readCache(user?.id, todayStr()))
  /* Кешът рисува деня веднага, но той може да е празен или вчерашен. Докато
     мрежата не отговори, „нула калории" не е факт, а незнание — а награда,
     раздадена върху незнание, изскача при всяко отваряне. */
  const [loading, setLoading] = useState(true)

  const isToday = selectedDate === todayStr()

  // When user or date changes, re-seed from cache immediately so the screen
  // never blanks — the network fetch that follows will replace with fresh data.
  useEffect(() => {
    setLog(readCache(user?.id, selectedDate))
    setLoading(true)
  }, [user?.id, selectedDate])

  const fetchLog = useCallback(async () => {
    if (!user) return
    const { data } = await supabase
      .from('food_logs')
      .select('*')
      .eq('user_id', user.id)
      .eq('date', selectedDate)
      .order('added_at')
    if (data) setLog(prev => {
      const temps = prev.filter(e => String(e.id).startsWith('temp-'))
      const next = temps.length ? [...data, ...temps] : data
      writeCache(user.id, selectedDate, data)
      return next
    })
    setLoading(false)
  }, [user?.id, selectedDate])

  useEffect(() => { fetchLog() }, [fetchLog])

  /* Щом опашката е изпратила нещо, денят на екрана е стар. */
  useEffect(() => {
    const again = () => fetchLog()
    window.addEventListener('blag:outbox-sent', again)
    /* И щом нещо е вписано отвън — ботът разчита изречение на своя страница. */
    window.addEventListener('blag:food-log', again)
    return () => {
      window.removeEventListener('blag:outbox-sent', again)
      window.removeEventListener('blag:food-log', again)
    }
  }, [fetchLog])

  /** `food.estimated` is set by whichever route produced it — a model's reading
   *  is carried into the row so the day can still be read honestly later. */
  async function addEntry(food, grams, mealType = null) {
    if (!user) return
    const ratio = grams / 100
    const entry = {
      user_id: user.id,
      date:    selectedDate,
      name:    food.name,
      grams,
      kcal:    Math.round(food.per100g.kcal    * ratio),
      protein: Math.round(food.per100g.protein * ratio * 10) / 10,
      carbs:   Math.round(food.per100g.carbs   * ratio * 10) / 10,
      fat:     Math.round(food.per100g.fat     * ratio * 10) / 10,
      estimated: food.estimated ?? null,
      meal_type: mealType,
    }
    const tempId = `temp-${Date.now()}`
    /* Потвърждението е тук, при оптимистичното вписване, а не след отговора на
       сървъра: редът вече е на екрана, и вибрация, която идва след мрежата, би
       се усетила като закъсняло ехо на нещо, което вече е станало. */
    setLog(prev => [...prev, { ...entry, id: tempId }])
    haptic('success')
    const { data, error } = await supabase.from('food_logs').insert(entry).select().single()
    if (data) {
      setLog(prev => prev.map(e => e.id === tempId ? data : e))
    } else {
      /* Дотук редът просто изчезваше и телефонът вибрираше. Сега остава на
         екрана и чака мрежата: храна, вписана в асансьора, е вписана. */
      console.warn('food_logs insert отложен:', error)
      enqueue({ table: 'food_logs', op: 'insert', row: entry, tempId })
    }
  }

  async function addRawEntry({ name, grams, kcal, protein, carbs, fat, estimated, mealType = null }) {
    if (!user) return
    const entry = {
      user_id: user.id,
      date:    selectedDate,
      name,
      grams:   grams   || 0,
      kcal:    Math.round(kcal),
      protein: Math.round(protein * 10) / 10,
      carbs:   Math.round(carbs   * 10) / 10,
      fat:     Math.round(fat     * 10) / 10,
      estimated: estimated ?? null,
      meal_type: mealType,
    }
    const tempId = `temp-${Date.now()}`
    setLog(prev => [...prev, { ...entry, id: tempId }])
    haptic('success')
    const { data, error } = await supabase.from('food_logs').insert(entry).select().single()
    if (data) {
      setLog(prev => prev.map(e => e.id === tempId ? data : e))
    } else {
      console.warn('food_logs insert отложен:', error)
      enqueue({ table: 'food_logs', op: 'insert', row: entry, tempId })
    }
  }

  async function updateEntry(id, updates) {
    setLog(prev => prev.map(e => e.id === id ? { ...e, ...updates } : e))
    /* Ред, който сървърът още не познава, не се поправя през мрежата —
       поправката влиза в чакащото добавяне. Виж enqueue. */
    if (String(id).startsWith('temp-')) {
      enqueue({ table: 'food_logs', op: 'update', row: updates, match: { id } })
      return
    }
    const { data, error } = await supabase
      .from('food_logs')
      .update(updates)
      .eq('id', id)
      .select()
    if (error || !data?.length) {
      console.warn('food_logs update отложен:', error)
      enqueue({ table: 'food_logs', op: 'update', row: updates, match: { id } })
    }
  }

  async function removeEntry(id) {
    haptic('tap')
    setLog(prev => prev.filter(e => e.id !== id))
    if (String(id).startsWith('temp-')) {
      // Махнато, преди изобщо да е заминало: и двете отпадат.
      enqueue({ table: 'food_logs', op: 'delete', match: { id } })
      return
    }
    const { error } = await supabase.from('food_logs').delete().eq('id', id)
    if (error) {
      console.warn('food_logs delete отложен:', error)
      enqueue({ table: 'food_logs', op: 'delete', match: { id } })
    }
  }

  async function clearLog() {
    if (!user) return
    setLog([])
    await supabase.from('food_logs').delete().eq('user_id', user.id).eq('date', selectedDate)
  }

  async function uploadMealPhoto(entryId, file) {
    if (!user) return
    const ext  = file.name.split('.').pop() || 'jpg'
    const path = `${user.id}/${entryId}.${ext}`
    const { error } = await supabase.storage
      .from('meal-photos')
      .upload(path, file, { upsert: true, contentType: file.type })
    if (error) return
    const { data: urlData } = supabase.storage.from('meal-photos').getPublicUrl(path)
    await updateEntry(entryId, { photo_url: urlData.publicUrl })
  }

  async function removeMealPhoto(entryId, photoUrl) {
    if (!user || !photoUrl) return
    const afterBucket = photoUrl.split('/meal-photos/')[1]
    if (afterBucket) await supabase.storage.from('meal-photos').remove([afterBucket])
    await updateEntry(entryId, { photo_url: null })
  }

  const totals = log.reduce((acc, e) => ({
    kcal:    Math.round(acc.kcal    + (Number(e.kcal)    || 0)),
    protein: Math.round((acc.protein + (Number(e.protein) || 0)) * 10) / 10,
    carbs:   Math.round((acc.carbs   + (Number(e.carbs)   || 0)) * 10) / 10,
    fat:     Math.round((acc.fat     + (Number(e.fat)     || 0)) * 10) / 10,
  }), { kcal: 0, protein: 0, carbs: 0, fat: 0 })

  return {
    log, totals, loading, selectedDate, setSelectedDate, isToday,
    addEntry, addRawEntry, updateEntry, removeEntry, clearLog,
    uploadMealPhoto, removeMealPhoto,
    refresh: fetchLog,
  }
}
