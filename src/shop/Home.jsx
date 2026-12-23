import { useEffect, useMemo, useRef, useState } from 'react'
import { euro } from './cart'
import { CATEGORIES, GOALS, Icon, unitPrice } from './ui'
import { flyFrom, reveal } from './motion'
import styles from './Shop.module.css'

/* Началото. Най-горе — промоциите на седмицата с таймер (shop_deals, 140):
 * таймерът брои до истинския край, един за всички, и не се нулира; старата
 * цена е цената преди намалението. Отдолу — видовете, всеки със своя
 * страница (#/c/<вид>), и търсенето, което води във „Всички продукти“. Началото на обекта е без
 * промоции и доставка: отгоре е как се влиза, после рафтът (Р30). */

function left(ms) {
  if (ms <= 0) return null
  const s = Math.floor(ms / 1000)
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 }
}

function Countdown({ ends }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])
  const l = left(new Date(ends).getTime() - now)
  if (!l) return <span className={styles.clock}>свърши</span>
  const pad = (n) => String(n).padStart(2, '0')
  const end = new Date(ends).toLocaleString('bg-BG', { weekday: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Sofia' })
  const units = [
    l.d > 0 && { v: String(l.d), u: l.d === 1 ? 'ден' : 'дни' },
    { v: pad(l.h), u: 'ч' }, { v: pad(l.m), u: 'мин' }, { v: pad(l.s), u: 'сек', live: true },
  ].filter(Boolean)
  return (
    <span className={styles.clock} role="timer" aria-label={`Свършва ${end}`}>
      <AlarmClock tick={Math.floor(now / 1000)} />
      <span className={styles.tiles}>
        {units.map((x) => (
          <span key={x.u} className={`${styles.tile} ${x.live ? styles.tileLive : ''}`}>
            {/* Ключът е цифрата: сменената се монтира наново и се превърта отдолу. */}
            <span className={styles.digits}>{[...x.v].map((ch, i) => <b key={`${i}${ch}`}>{ch}</b>)}</span>
            <small>{x.u}</small>
          </span>
        ))}
      </span>
    </span>
  )
}

/* Часовничето: секундарникът прави крачка всяка секунда с лек отскок, а
 * цялото тяло се клати тик-так. Ъгълът расте от отварянето, без да се
 * връща към нула — така преходът никога не завърта стрелката обратно. */
function AlarmClock({ tick }) {
  // Броят се секундите от отварянето — ъгълът остава малко число.
  const base = useRef(tick - (tick % 60))
  const tock = tick % 2 === 0
  return (
    <svg className={styles.alarm} viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"
      style={{ transform: `rotate(${tock ? -5 : 5}deg)` }}>
      <path className={styles.bell} d="M7 11a6 6 0 0 1 8-6M33 11a6 6 0 0 0-8-6" />
      <path className={styles.leg} d="M11 34l-3 3M29 34l3 3" />
      <circle className={styles.face} cx="20" cy="22" r="13" />
      <path className={styles.hand} d="M20 22V14" />
      <path className={styles.hand} d="M20 22l5 3" />
      <g style={{ transform: `rotate(${(tick - base.current) * 6}deg)` }} className={styles.secHand}>
        <path d="M20 24V11" />
      </g>
      <circle cx="20" cy="22" r="1.8" className={styles.pin} />
    </svg>
  )
}

const WALK_IN = ['fresh', 'drinks', 'snacks']

export default function Home({ products, deals, onAdd, obekt }) {
  const [q, setQ] = useState('')
  const live = deals.filter((d) => new Date(d.ends_at) > new Date())
  const dealProducts = live.map((d) => products.find((p) => p.id === d.product_id)).filter(Boolean)
  const ends = live.reduce((a, d) => (!a || d.ends_at < a ? d.ends_at : a), null)

  const cats = useMemo(() => CATEGORIES.map((c) => {
    const list = products.filter((p) => p.category === c.id)
    return { ...c, n: new Set(list.map((p) => p.size_group || p.id)).size, img: list[0]?.image }
  }).filter((c) => c.n > 0)
    // В обекта първо е това, за което се влиза от улицата.
    .sort((a, b) => (obekt ? WALK_IN.includes(b.id) - WALK_IN.includes(a.id) : 0)), [products, obekt])

  const search = (e) => {
    e.preventDefault()
    window.location.hash = `#/c/all${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`
  }

  const all = new Set(products.map((p) => p.size_group || p.id)).size

  return (
    <>
      {dealProducts.length > 0 && (
        <section className={styles.deals} aria-labelledby="deals-h">
          <header className={styles.dealsHead}>
            <h1 id="deals-h" className={styles.dealsTitle}>Промоции на седмицата</h1>
            <p className={styles.dealsMeta}><span>до края</span> <Countdown ends={ends} /></p>
          </header>
          <ul className={styles.dealRow}>
            {dealProducts.map((p) => {
              const off = Math.round((1 - p.price_cents / p.was_cents) * 100)
              const need = p.flavors.length > 1
              return (
                <li key={p.id} className={styles.deal} data-fly ref={reveal}>
                  <a href={`#/p/${p.id}`} className={styles.dealLink}>
                    <span className={styles.dealStage}>
                      <img src={p.image} alt="" width="300" height="300" />
                      <span className={styles.off}>−{off} %</span>
                    </span>
                    <span className={styles.dealName}>{p.name}</span>
                    <span className={styles.cardSize}>{p.size_label}</span>
                    <span className={styles.dealPrice}>
                      <b>{euro(p.price_cents)}</b><s>{euro(p.was_cents)}</s>
                    </span>
                    {unitPrice(p) && <span className={styles.unit}>{unitPrice(p)}</span>}
                  </a>
                  <button type="button" className={styles.dealAdd}
                    onClick={(e) => {
                      if (need) { window.location.hash = `#/p/${p.id}`; return }
                      onAdd(p.id, p.flavors[0] ?? null)
                      flyFrom(e.currentTarget)
                    }}
                    aria-label={`Добави ${p.name} в количката`}>
                    <Icon name="plus" size={18} stroke={2.4} />{need ? 'Избери вкус' : 'Добави'}
                  </button>
                </li>
              )
            })}
          </ul>
          <p className={styles.dealsNote}>Старата цена е цената преди промоцията. Промоционалната важи и в касата до края на таймера.</p>
        </section>
      )}

      {obekt && <section className={styles.store} aria-labelledby="store-h" ref={reveal}>
        <span className={styles.storeBig} aria-hidden="true">24/7</span>
        <p className={styles.storeKicker}>Обектът · скоро</p>
        <h2 id="store-h" className={styles.storeTitle}>Денонощно, на самообслужване.</h2>
        <ul className={styles.storeFacts}>
          <li><Icon name="qr" size={22} stroke={2} /><span><b>Влизаш с QR</b> от телефона. Номерът се потвърждава веднъж.</span></li>
          <li><Icon name="cart" size={22} stroke={2} /><span><b>Плащаш на касата</b> с карта, сам.</span></li>
          <li><Icon name="clock" size={22} stroke={2} /><span><b>24 часа, 7 дни.</b> Хладилната витрина, напитките и готовата храна са само на място.</span></li>
        </ul>
        <a href="#/vhod" className={styles.storeCta}><Icon name="qr" size={20} stroke={2} />Влез с QR</a>
      </section>}

      <section className={styles.home}>
        <div className={styles.homeHead} ref={reveal}>
          <h2 className={styles.display}>{obekt ? 'На рафта.' : 'Добавки и храна.'}</h2>
          <p className={styles.lede}>{obekt && 'Всичко от онлайн магазина плюс хладилната витрина и напитките. '}Цената на доза и макросите на 100 г са до всеки продукт.</p>
        </div>

        <form className={styles.search} onSubmit={search} role="search" ref={reveal}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Креатин, грис, ванилия…" aria-label="Търси в магазина" enterKeyHint="search" />
        </form>

        <div className={styles.goals} role="group" aria-label="По цел">
          {GOALS.map((g) => (
            <a key={g.id} href={`#/c/all?goal=${g.id}`} className={styles.goal}><Icon name={g.id} size={18} />{g.label}</a>
          ))}
        </div>

        <ul className={styles.cats}>
          {cats.map((c) => (
            <li key={c.id} ref={reveal}>
              <a href={`#/c/${c.id}`} className={styles.cat}>
                <b>{c.label}</b><small>{c.n}</small>
                <span className={styles.catImg}>{c.img && <img src={c.img} alt="" loading="lazy" width="300" height="300" />}</span>
              </a>
            </li>
          ))}
        </ul>

        <a href="#/c/all" className={styles.allLink} ref={reveal}>
          <span>Всички {all} продукта</span>
          <span className={styles.allArrow} aria-hidden="true">→</span>
        </a>

        {!obekt && <ul className={styles.perks} ref={reveal}>
          <li><Icon name="clock" size={22} stroke={2} /><span><b>До 15:00 в делник</b> тръгва същия ден.</span></li>
          <li><Icon name="truck" size={22} stroke={2} /><span><b>Еконт, Спиди</b> или до вратата в София.</span></li>
          <li><Icon name="card" size={22} stroke={2} /><span><b>Плащане с карта</b> през Stripe.</span></li>
        </ul>}
      </section>
    </>
  )
}
