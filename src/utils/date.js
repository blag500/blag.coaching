/* Денят по часовника на телефона, като 'YYYY-MM-DD'.
 *
 * `new Date().toISOString().slice(0, 10)` дава деня по UTC. В София това е
 * вчера между полунощ и 02:00 (03:00 лятно време): храна, записана в 00:30,
 * отиваше във вчерашния ден, а навиците на новия ден се отваряха отметнати.
 * Всичко, което пита „кой ден е“ или „кой ден беше преди N дни“, минава оттук.
 *
 * Не е за дати, построени от низ ('2026-12-10' → new Date(...) е полунощ по
 * UTC): те се смятат и се четат обратно в UTC, иначе на запад от Гринуич
 * излиза предишният ден. */
export function localISO(d = new Date()) {
  // Чист ден като низ остава какъвто е — не минава през полунощ по UTC.
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d
  const x = d instanceof Date ? d : new Date(d)
  const p = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`
}

/** Денят преди (отрицателно) или след (положително) N дни, по същия часовник. */
export function localISOOffset(days, from = new Date()) {
  const x = new Date(from)
  x.setDate(x.getDate() + days)
  return localISO(x)
}
