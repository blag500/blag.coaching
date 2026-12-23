import { useMemo } from 'react'
import { assortment, countCards } from './place'
import { Icon } from './ui'
import styles from './Place.module.css'

/* Въпросът при отваряне на /shop/ и превключвателят след него (Р30). */

const PLACES = [
  { id: 'online', label: 'Онлайн' },
  { id: 'obekt', label: 'В обекта' },
]
const SHOW = { online: ['protein', 'creatine', 'vitamins'], obekt: ['fresh', 'drinks', 'snacks'] }

export function PlaceGate({ products, onChoose }) {
  const info = useMemo(() => Object.fromEntries(PLACES.map(({ id }) => {
    const list = assortment(products ?? [], id)
    return [id, { n: countCards(list), imgs: SHOW[id].map((c) => list.find((p) => p.category === c)?.image).filter(Boolean) }]
  })), [products])
  const n = (id) => (info[id].n ? `${info[id].n} продукта` : ' ')

  return (
    <section className={styles.gate} aria-labelledby="gate-h">
      <h1 id="gate-h" className={styles.title}>Къде ще пазаруваш?</h1>
      <div className={styles.doors}>
        <button type="button" className={`${styles.door} ${styles.online}`} onClick={() => onChoose('online')}>
          <span className={styles.name}>Онлайн</span>
          <span className={styles.line}>Поръчваш и ти го носят: Еконт, Спиди или до вратата в София.</span>
          <Shots imgs={info.online.imgs} />
          <span className={styles.foot}><span>{n('online')}</span><Icon name="truck" size={24} stroke={2} /></span>
        </button>
        <button type="button" className={`${styles.door} ${styles.obekt}`} onClick={() => onChoose('obekt')}>
          <span className={styles.name}>В обекта <em>скоро</em></span>
          <span className={styles.line}>Денонощно, на самообслужване. Тук са и хладилната витрина, и напитките.</span>
          <Shots imgs={info.obekt.imgs} />
          <span className={styles.foot}><span>{n('obekt')}</span><Icon name="qr" size={24} stroke={2} /></span>
        </button>
      </div>
    </section>
  )
}

function Shots({ imgs }) {
  return (
    <span className={styles.shots} aria-hidden="true">
      {imgs.map((src) => <span key={src}><img src={src} alt="" width="300" height="300" /></span>)}
    </span>
  )
}

export function PlaceSwitch({ place, onChoose }) {
  return (
    <div className={styles.switch} role="group" aria-label="Кой магазин">
      {PLACES.map((p) => (
        <button key={p.id} type="button" aria-pressed={place === p.id} onClick={() => place !== p.id && onChoose(p.id)}>{p.label}</button>
      ))}
    </div>
  )
}
