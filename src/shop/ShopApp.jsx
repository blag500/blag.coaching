import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { addLine, euro, lineKey, readCart, setQty, writeCart } from './cart'
import Catalog from './Catalog.jsx'
import Home from './Home.jsx'
import Product from './Product.jsx'
import { Cart, Checkout, Thanks } from './Checkout.jsx'
import { Fascia, Splash, Wordmark } from './Brand.jsx'
import { NavDrawer, NavRail, TabBar } from './Nav.jsx'
import { useHideOnScroll } from '../hooks/useHideOnScroll'
import { Icon, storeOnly } from './ui'
import { PlaceGate, PlaceSwitch } from './Place.jsx'
import { assortment, placeFor, readPlace, savePlace, storeOnlyKind } from './place'
import { Door } from '../vrata/App.jsx'
import '../vrata/vrata.css'
import styles from './Shop.module.css'

/* Онлайн магазинът здраве&сила (/shop/).
 *
 * Без акаунт. Пет екрана по адреса след #: каталогът (#/?филтри), продуктът
 * (#/p/<id>), количката (#/cart), касата (#/checkout) и благодарността
 * (#/thanks/<поръчка>/<сесия>). Каталогът и доставката се четат направо от
 * базата; цената на поръчката я смята функцията shop-checkout, не браузърът.
 * Отварянето на началото пита „онлайн или в обекта“ (Place.jsx, Р30): двете
 * страници делят каталога, но имат различен асортимент, лента и начало.
 * Видът е гамата на марката (shop.css върху src/plain.css); защо е подредено
 * така — бележките „Магазин — проучване на UX“ и „Магазин — вид“ в трезора. */

function parseRoute() {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [path, query = ''] = raw.split('?')
  const parts = path.split('/').filter(Boolean)
  return { page: parts[0] || 'catalog', args: parts.slice(1).map(decodeURIComponent), query }
}

export default function ShopApp() {
  const [route, setRoute] = useState(parseRoute)
  const [chosen, setChosen] = useState(readPlace)
  const [products, setProducts] = useState(null)
  const [delivery, setDelivery] = useState([])
  const [deals, setDeals] = useState([])
  const [notices, setNotices] = useState([])
  const [error, setError] = useState('')
  const [cart, setCart] = useState(readCart)
  const [toast, setToast] = useState(null)
  const [bump, setBump] = useState(0)
  const [scrolled, setScrolled] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const closeNav = useCallback(() => setNavOpen(false), [])
  const toastTimer = useRef(0)

  useEffect(() => {
    const on = () => {
      const next = parseRoute()
      setNavOpen(false)
      setRoute((prev) => {
        if (next.page !== 'catalog' || prev.page !== 'catalog') window.scrollTo({ top: 0 })
        return next
      })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  useEffect(() => {
    (async () => {
      const now = new Date().toISOString()
      supabase.from('shop_notices').select('id, title, body, tone').lte('starts_at', now)
        .or(`ends_at.is.null,ends_at.gt.${now}`).order('sort')
        .then(({ data }) => setNotices(data ?? []))
      const [p, d, x] = await Promise.all([
        supabase.from('shop_products').select('*').eq('active', true).order('sort'),
        supabase.from('shop_delivery').select('*').eq('active', true).order('sort'),
        supabase.from('shop_deals').select('*').lte('starts_at', now).gt('ends_at', now).order('sort'),
      ])
      if (p.error || d.error) { setError('Каталогът не се зареди. Опитай пак след малко.'); return }
      // Промоцията сменя цената навсякъде — карта, продукт, количка; касата я
      // смята пак от базата. was_cents е цената преди нея.
      const live = new Map((x.data ?? []).map((r) => [r.product_id, r]))
      setDeals(x.data ?? [])
      setProducts((p.data ?? []).map((r) => (live.has(r.id)
        ? { ...r, was_cents: live.get(r.id).was_cents, price_cents: live.get(r.id).deal_price_cents, deal_ends: live.get(r.id).ends_at }
        : r)))
      setDelivery(d.data ?? [])
    })()
  }, [])

  const update = useCallback((next) => { setCart(next); writeCart(next) }, [])
  const clear = useCallback(() => update([]), [update])
  const add = useCallback((id, flavor, qty = 1) => {
    update(addLine(readCart(), id, flavor, qty))
    setToast(qty > 1 ? `Добавени ${qty} бр.` : 'Добавено в количката')
    setBump((n) => n + 1)
    try { navigator.vibrate?.(12) } catch { /* няма вибрация */ }
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2400)
  }, [update])

  const byId = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products])
  // Адресът може сам да изисква страница: касата е онлайн, пресните и напитките са в обекта.
  const place = placeFor(route, byId.get(route.args[0]), chosen, products)
  useEffect(() => { if (place && place !== chosen) { savePlace(place); setChosen(place) } }, [place, chosen])
  const obekt = place === 'obekt'
  const shelf = useMemo(() => (products ? assortment(products, place) : null), [products, place])
  const shelfDeals = obekt ? [] : deals
  const choose = useCallback((next) => {
    savePlace(next)
    setChosen(next)
    // Списък, който го има и на двете места, остава отворен; всичко друго — в началото.
    if (route.page !== 'c' || storeOnlyKind(route.args[0], products)) {
      setRoute({ page: 'catalog', args: [], query: '' })
      window.location.hash = '#/'
    }
    setNavOpen(false)
    window.scrollTo({ top: 0 })
  }, [route, products])
  const lines = cart.map((r) => ({ ...r, key: lineKey(r), product: byId.get(r.id) })).filter((l) => l.product && !storeOnly(l.product))
  const count = lines.reduce((s, l) => s + l.qty, 0)
  const subtotal = lines.reduce((s, l) => s + l.qty * l.product.price_cents, 0)

  let body
  if (route.page === 'vhod') body = <Door compact />
  else if (!place && route.page === 'catalog') body = <PlaceGate products={products} onChoose={choose} />
  else if (error) body = <p className={styles.empty}>{error}</p>
  else if (!products) body = <Skeleton />
  else if (route.page === 'p') body = <Product key={route.args[0]} product={shelf.find((p) => p.id === route.args[0])} products={shelf} delivery={delivery} onAdd={add} obekt={obekt} onOnline={() => { savePlace('online'); setChosen('online') }} />
  else if (route.page === 'cart') body = <Cart lines={lines} subtotal={subtotal} delivery={delivery} onQty={(k, q) => update(setQty(cart, k, q))} />
  else if (route.page === 'checkout') body = <Checkout lines={lines} subtotal={subtotal} delivery={delivery} onPaid={clear} />
  else if (route.page === 'thanks') body = <Thanks order={route.args[0]} session={route.args[1]} onDone={clear} />
  else if (route.page === 'c') {
    body = (
      <div className={styles.withRail}>
        <NavRail products={shelf} deals={shelfDeals} obekt={obekt} current={`#/c/${route.args[0] || 'all'}`} />
        <div><Catalog key={`${place}-${route.args[0] || 'all'}`} obekt={obekt} products={shelf} cat={route.args[0] || 'all'} query={route.query} onAdd={add} /></div>
      </div>
    )
  }
  else body = <><Notices list={notices} /><Home key={place} products={shelf} deals={shelfDeals} onAdd={add} obekt={obekt} /></>

  // Долната лента е на началото, продуктите и количката. Продуктът и касата си
  // имат своя лента долу („Добави“, „Плащане“) — там тя би стояла върху нея.
  const asking = !place && route.page === 'catalog'
  const tabs = asking ? null : { catalog: 'home', c: 'catalog', cart: 'cart', vhod: 'vhod' }[route.page] || null
  useHideOnScroll(Boolean(tabs))

  return (
    <>
      <Splash />
      {!obekt && <div className={styles.testBar} role="note">Тестов режим — плащането е пробно</div>}
      <header className={`${styles.top} ${scrolled ? styles.scrolled : ''} ${route.page === 'c' ? styles.wide : ''}`}>
        <div className={styles.topIn}>
          <button type="button" className={styles.menuBtn} onClick={() => setNavOpen(true)} aria-label="Меню" aria-expanded={navOpen}>
            <Icon name="menu" size={22} stroke={2} />
          </button>
          <a href="#/" className={styles.brand} aria-label="здраве и сила — към началото">
            <Fascia size={19} className={bump ? 'zs-beat' : ''} key={bump} />
          </a>
          {/* Влизането в обекта се вижда на всеки екран и на всяка ширина (08.12). */}
          <a href="#/vhod" className={styles.doorBtn} aria-current={route.page === 'vhod' ? 'page' : undefined} aria-label="Влез с QR">
            <Icon name="qr" size={20} stroke={2} /><span>Влез с QR</span>
          </a>
          {!obekt && !asking && <a href="#/cart" data-cart-target className={`${styles.cartBtn} ${count ? styles.cartFull : ''}`} aria-label={`Количка, ${count} продукта`}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" /><circle cx="10" cy="20" r="1.2" /><circle cx="17" cy="20" r="1.2" />
            </svg>
            {count > 0 ? <><span aria-hidden="true">{toast ? 'Добавено' : euro(subtotal)}</span><span key={count} className={styles.badge}>{count}</span></> : <span>Количка</span>}
          </a>}
        </div>
      </header>
      {/* Ключът е екранът: при смяна съдържанието влиза наново (styles.view). */}
      <main key={asking ? 'gate' : route.page} className={`${styles.page} ${styles.view} ${route.page === 'c' ? styles.wide : ''}`}>
        {place && (route.page === 'catalog' || route.page === 'c') && <PlaceSwitch place={place} onChoose={choose} />}
        {body}
      </main>
      <NavDrawer open={navOpen} onClose={closeNav} products={shelf ?? []} deals={shelfDeals} place={place} onPlace={choose}
        current={route.page === 'c' ? `#/c/${route.args[0] || 'all'}` : route.page === 'cart' ? '#/cart' : route.page === 'catalog' ? '#/' : ''} />
      <p role="status" className={styles.srOnly}>{toast || ''}</p>
      <footer className={styles.foot}>
        <div className={styles.footIn}>
          <div className={styles.footMark}><Wordmark size={20} /></div>
          <nav className={styles.footNav} aria-label="Долу">
            <a href="#/">Начало</a>
            <a href="#/c/all">Всички продукти</a>
            <a href="#/vhod">Влез с QR</a>
            {!obekt && <a href="#/cart">Количка</a>}
          </nav>
          <div className={styles.footLegal}>
            <p>Благ Холдинг ЕООД · ЕИК 208845685 · София</p>
            <p>Подбрано от Николай Благьов — натурален културист.</p>
          </div>
        </div>
        <p className={styles.footBig} aria-hidden="true">ЗДРАВЕ <i>&amp;</i> СИЛА</p>
      </footer>
      {tabs && <TabBar active={tabs} count={count} obekt={obekt} onMenu={() => setNavOpen(true)} />}
    </>
  )
}

/** Съобщенията от shop_notices — едно изречение, най-горе на началото. */
function Notices({ list }) {
  if (!list.length) return null
  return (
    <div className={styles.notices}>
      {list.map((n) => (
        <p key={n.id} className={`${styles.notice} ${styles['n_' + n.tone] || ''}`} role={n.tone === 'warn' ? 'alert' : undefined}>
          <Icon name={n.tone === 'warn' ? 'alert' : n.tone === 'good' ? 'check' : 'clock'} size={20} stroke={2} />
          <span><b>{n.title}</b>{n.body && <> {n.body}</>}</span>
        </p>
      ))}
    </div>
  )
}

/** Сиви карти, докато каталогът се зарежда — страницата не подскача. */
function Skeleton() {
  return (
    <ul className={styles.grid} aria-hidden="true" style={{ marginTop: 24 }}>
      {Array.from({ length: 6 }, (_, i) => <li key={i} className={`${styles.card} ${styles.skel}`} />)}
    </ul>
  )
}
