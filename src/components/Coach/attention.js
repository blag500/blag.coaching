/**
 * Кой клиент иска внимание — и защо.
 *
 * Списъкът беше подреден по „активен днес най-отгоре“: тоест най-видими бяха
 * хората, които нямат нужда от нищо, а този, който не е вписвал от пет дни,
 * беше на дъното. Треньорът отваря списъка, за да види на кого да пише —
 * затова редът е обърнат (10.12.2026, Р27).
 *
 * Сметка, не оценка: три факта и първият, който важи.
 *   0 — писал ти е и не си му отговорил
 *   1 — не е вписвал храна от три дни или повече (или никога)
 *   2 — вписвал е вчера или завчера
 *   3 — вписвал е днес
 *
 * Чиста функция, проверена в tests/coach.spec.js.
 */
export const QUIET_DAYS = 3

export function daysSince(date, today) {
  if (!date) return null
  return Math.round((new Date(today) - new Date(date)) / 86400000)
}

export function attention({ unread = 0, lastActive = null }, today) {
  if (unread > 0) return { rank: 0, why: 'wrote' }
  const d = daysSince(lastActive, today)
  if (d === null) return { rank: 1, why: 'never' }
  if (d >= QUIET_DAYS) return { rank: 1, why: 'quiet', days: d }
  if (d >= 1) return { rank: 2, why: null, days: d }
  return { rank: 3, why: null, days: 0 }
}

/** Подредба: по спешност, вътре в нея — най-дълго мълчалият пръв, после по име. */
export function byAttention(a, b) {
  if (a.att.rank !== b.att.rank) return a.att.rank - b.att.rank
  const da = a.att.days ?? 9999, db = b.att.days ?? 9999
  if (da !== db) return db - da
  return (a.name || '').localeCompare(b.name || '')
}
