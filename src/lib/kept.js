import { useState, useCallback, useRef } from 'react'

/**
 * Каквото вече е дошло от мрежата, пази се, докато приложението е отворено.
 *
 * Всеки раздел се маха от екрана при смяна и се качва наново при връщане —
 * със празно състояние. Значи всяко връщане към „Днес“ започваше с нула вода,
 * неотметнати навици и празна тежест за половин секунда, докато заявките се
 * върнат. Данните бяха същите като преди десет секунди.
 *
 * Тук няма диск: само паметта на отворената страница. Презареждане започва
 * на чисто, смяна на акаунт изтрива всичко (`forgetAll`), а ключът носи кой е
 * човекът и — където има значение — кой е денят, за да не се покаже вчера
 * след полунощ. Заявката пак тръгва при всяко качване; това е какво се вижда,
 * докато тя пътува, не замяна на отговора ѝ.
 */
const store = new Map()

export const hasKept   = key => !!key && store.has(key)
export const forgetAll = () => store.clear()

/** useState, което помни. `key` може да е null, докато човекът не е известен. */
export function useKept(key, initial) {
  const [value, setValue] = useState(() => (hasKept(key) ? store.get(key) : initial))
  const keyRef = useRef(key)
  keyRef.current = key
  const set = useCallback(next => {
    setValue(prev => {
      const val = typeof next === 'function' ? next(prev) : next
      if (keyRef.current) store.set(keyRef.current, val)
      return val
    })
  }, [])
  return [value, set]
}
