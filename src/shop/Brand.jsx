import { useEffect, useState } from 'react'
import styles from './Brand.module.css'
import { MARK, MARK_BOLD, VIEWBOX } from './markPaths.js'

/* Знакът на здраве и сила: сърце, чиято дясна половина е стегната ръка —
 * юмрук, бицепс, предмишница. Чертежът е проследен 1:1 от образеца
 * (shop/brand/logo/v5/), пътищата идват от scripts/build-shop-mark.mjs.
 * Под 18 px се рисува версията с по-дебели линии; над това пълната —
 * на ретина екран тънките линии на ръката стоят чисто, а дебелата
 * изглеждаше размита (28.10). Правилата — shop/brand/RULES.md. */

export function Mark({ size = 32, mono = false, className = '', title }) {
  return (
    <svg viewBox={VIEWBOX} width={size || undefined} height={size || undefined} className={`${styles.mark} ${mono ? styles.mono : ''} ${className}`}
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <path fillRule="evenodd" d={size && size < 18 ? MARK_BOLD : MARK} />
    </svg>
  )
}

/** Челото (Р23, 07.12): знакът на кръгла табела отделно, до него само името —
 *  „ЗДРАВЕ & СИЛА“ в наклонен Fira Sans Extra Condensed, „&“ тънък курсив.
 *  Овес върху зелено, както на фасадата. Ползва се в хедъра. */
export function Fascia({ size = 22, className = '' }) {
  return (
    <span className={`${styles.fascia} ${className}`} style={{ fontSize: size }}>
      <span className={styles.disc}><Mark size={Math.round(size * 1.05)} /></span>
      <span className={styles.name}>ЗДРАВЕ <i>&amp;</i> СИЛА</span>
    </span>
  )
}

/** „ЗДРАВЕ [знак] СИЛА“ — като на табелата: главни букви, знакът между думите,
 *  центриран по височината на главните. */
export function Wordmark({ size = 20, className = '' }) {
  return (
    <span className={`${styles.word} ${className}`} style={{ fontSize: size }}>
      <span>ЗДРАВЕ</span>
      <Mark size={Math.round(size * 1.3)} className={styles.inline} />
      <span>СИЛА</span>
    </span>
  )
}

/* Сплашът: веднъж на устройство, под секунда и половина. Стъкленият знак
 * изплува и удря като сърце — записан е като видео (scripts/build-shop-splash.mjs),
 * защото живият иска three.js и на телефон не смогва да тръгне навреме.
 * Докосване го пропуска; при „по-малко движение“ и в тестовете го няма. */
const SEEN = 'zs.splash'

function shouldShow() {
  try {
    if (navigator.webdriver) return false
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    if (localStorage.getItem(SEEN)) return false
    localStorage.setItem(SEEN, '1')
    return true
  } catch {
    return false
  }
}

export function Splash() {
  const [phase, setPhase] = useState(() => (shouldShow() ? 'in' : 'gone'))
  useEffect(() => {
    if (phase === 'gone') return undefined
    const t1 = window.setTimeout(() => setPhase('out'), 1350)
    const t2 = window.setTimeout(() => setPhase('gone'), 1350 + 520)
    return () => { window.clearTimeout(t1); window.clearTimeout(t2) }
  }, [phase === 'gone']) // eslint-disable-line react-hooks/exhaustive-deps
  if (phase === 'gone') return null
  return (
    <div className={`${styles.splash} ${phase === 'out' ? styles.splashOut : ''}`} onClick={() => setPhase('out')} aria-hidden="true">
      <div className={styles.splashInner}>
        <video className={styles.splashVideo} src="/shop/brand/splash.mp4" poster="/shop/brand/splash-poster.png"
          width={180} height={180} autoPlay muted playsInline />
        <p className={styles.splashName}>ЗДРАВЕ И СИЛА</p>
        <p className={styles.splashLine}>добавки и храна</p>
      </div>
    </div>
  )
}
