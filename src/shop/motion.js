import { useEffect, useRef } from 'react'

/* Движението на магазина — на едно място, без библиотека.
 *
 * Три неща: появяване при скрол (reveal), полетът на снимката към количката
 * (flyToCart) и наклонът на снимката на продукта под мишката (useTilt).
 * Всичко е добавка: при „по-малко движение“, в тестовете (navigator.webdriver,
 * както сплашът) и без IntersectionObserver нищо не се скрива и нищо не се
 * движи — страницата е същата, само неподвижна. Скритото начално състояние
 * важи единствено под html[data-motion] (shop.css), което се слага оттук. */

function canMove() {
  try {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return false
    if (navigator.webdriver) return false
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export const MOTION = canMove()
if (MOTION) document.documentElement.dataset.motion = ''

/* Един наблюдател за цялата страница. Каквото влезе в екрана в един и същи
 * миг, тръгва на стълбица (45 ms, най-много осем стъпки) — редът карти се
 * нарежда, вместо да светне наведнъж. Показаното не се крие повече. */
let io = null
function observer() {
  if (io) return io
  io = new IntersectionObserver((entries) => {
    let step = 0
    for (const e of entries) {
      const el = e.target
      // Подминатото със скок (връщане на мястото в списъка, „до края“) се
      // показва веднага — при връщане нагоре не бива да изплува тепърва.
      if (!e.isIntersecting && e.boundingClientRect.bottom < 0) {
        io.unobserve(el)
        el.dataset.reveal = 'in'
        continue
      }
      if (!e.isIntersecting) continue
      io.unobserve(el)
      el.style.transitionDelay = `${Math.min(step, 8) * 45}ms`
      step += 1
      el.dataset.reveal = 'in'
      // Закъснението е само за влизането — после би бавило всеки следващ преход.
      window.setTimeout(() => { el.style.transitionDelay = '' }, 1200)
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 })
  return io
}

/** ref={reveal} — елементът изплува, когато влезе в екрана. */
export function reveal(el) {
  if (!MOTION || !el || el.dataset.reveal != null) return
  el.dataset.reveal = ''
  observer().observe(el)
}

/* Снимката лети към количката по дъга: навън се мести хоризонтално (равномерно
 * забавяне), вътре — вертикално (ускорява накрая). Двете заедно правят крива
 * без offset-path. Клонингът не хваща докосвания и се маха сам. */
export function flyToCart(from) {
  if (!MOTION || !from?.getBoundingClientRect) return
  const target = [...document.querySelectorAll('[data-cart-target]')].find((el) => el.getClientRects().length)
  if (!target) return
  const a = from.getBoundingClientRect()
  const b = target.getBoundingClientRect()
  if (!a.width || !b.width) return
  const size = Math.min(a.width, 112)
  const x0 = a.left + (a.width - size) / 2
  const y0 = a.top + (a.height - size) / 2
  const dx = b.left + b.width / 2 - (x0 + size / 2)
  const dy = b.top + b.height / 2 - (y0 + size / 2)

  const outer = document.createElement('div')
  const inner = document.createElement('img')
  outer.className = 'zs-fly'
  outer.style.cssText = `left:${x0}px;top:${y0}px;width:${size}px;height:${size}px`
  inner.src = from.currentSrc || from.src
  inner.alt = ''
  outer.appendChild(inner)
  document.body.appendChild(outer)

  const ms = Math.min(760, 460 + Math.hypot(dx, dy) * 0.28)
  outer.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${dx}px)` }],
    { duration: ms, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', fill: 'forwards' })
  inner.animate([
    { transform: 'translateY(0) scale(1)', opacity: 1 },
    { transform: `translateY(${dy * 0.2 - 26}px) scale(0.82)`, opacity: 1, offset: 0.4 },
    { transform: `translateY(${dy}px) scale(0.16)`, opacity: 0.25 },
  ], { duration: ms, easing: 'cubic-bezier(0.5, 0, 0.75, 0.4)', fill: 'forwards' })
    .finished.catch(() => {}).then(() => outer.remove())
}

/** Снимката, от която тръгва полетът: най-близката до натиснатия бутон. */
export function flyFrom(el, selector = 'img') {
  flyToCart(el?.closest?.('[data-fly]')?.querySelector(selector))
}

/* Наклон под мишката — само с истинска мишка. Стойността гони целта си с
 * малка инерция (не скача с курсора) и се връща в покой, щом той излезе. */
export function useTilt(max = 7) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!MOTION || !el || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return undefined
    let tx = 0, ty = 0, x = 0, y = 0, frame = 0
    const tick = () => {
      x += (tx - x) * 0.12
      y += (ty - y) * 0.12
      el.style.setProperty('--rx', `${(-y * max).toFixed(2)}deg`)
      el.style.setProperty('--ry', `${(x * max).toFixed(2)}deg`)
      frame = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(tick) : 0
    }
    const kick = () => { if (!frame) frame = requestAnimationFrame(tick) }
    const move = (e) => {
      const r = el.getBoundingClientRect()
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2
      kick()
    }
    const leave = () => { tx = 0; ty = 0; kick() }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [max])
  return ref
}
