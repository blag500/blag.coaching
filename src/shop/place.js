import { storeOnly } from './ui'

/* Двете страници на магазина (Р30): „online“ — това, което пътува с куриер, и
 * „obekt“ — това, което стои на рафта и в хладилната витрина. Отговорът на
 * въпроса се помни до затварянето на таба; следващото отваряне пита пак.
 * /shop/?m=obekt и /shop/?m=online прескачат въпроса — за QR кодове и линкове. */

const KEY = 'zs.place'
const valid = (v) => (v === 'online' || v === 'obekt' ? v : null)

export function readPlace() {
  const url = new URL(window.location.href)
  const asked = valid(url.searchParams.get('m'))
  if (asked) {
    url.searchParams.delete('m')
    history.replaceState(null, '', url)
    savePlace(asked)
    return asked
  }
  try { return valid(sessionStorage.getItem(KEY)) } catch { return null }
}

export function savePlace(place) {
  try { sessionStorage.setItem(KEY, place) } catch { /* без памет — пак ще попита */ }
}

/** Страницата, която самият адрес изисква; null — пита се или остава избраното. */
export function placeFor(route, product, current) {
  if (['cart', 'checkout', 'thanks'].includes(route.page)) return 'online'
  if (route.page === 'c' && route.args[0] === 'fresh') return 'obekt'
  if (route.page === 'p' && storeOnly(product)) return 'obekt'
  if (current) return current
  if (route.page === 'vhod') return 'obekt'
  if (route.page === 'c' || (route.page === 'p' && product)) return 'online'
  return null
}

/** Асортиментът: онлайн — без пресните; в обекта — всичко, на редовната цена
 *  (промоциите са за онлайн касата). */
export function assortment(products, place) {
  if (place !== 'obekt') return products.filter((p) => !storeOnly(p))
  return products.map((p) => (p.was_cents ? { ...p, price_cents: p.was_cents, was_cents: undefined, deal_ends: undefined } : p))
}

/** Колко продукта вижда човек — размерите на едно са една карта. */
export const countCards = (products) => new Set(products.map((p) => p.size_group || p.id)).size
