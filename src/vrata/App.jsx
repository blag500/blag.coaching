import { useEffect, useState } from 'react'
import { payload, qrPath, windowNow, WINDOW_MS } from './qr.js'
import { MARK_BOLD, VIEWBOX } from '../shop/markPaths.js'

const URL_ = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/zs-access`
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
const TOKEN = 'zs_door_token'

async function call(action, body = {}) {
  try {
    const r = await fetch(URL_, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ action, ...body }),
    })
    const data = await r.json().catch(() => ({}))
    return r.ok ? data : { error: data.error || 'Нещо се обърка. Опитай пак.', mode: data.mode }
  } catch {
    return { error: 'Няма връзка. Провери интернета.' }
  }
}

const QRID = 'zs_qr_id'
const get = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const put = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch { /* */ } }
const read = () => get(TOKEN)
const save = (t, q) => { put(TOKEN, t); put(QRID, t ? q : null) }

/** Личният QR — сменя се с всеки 30-секунден прозорец; лентата отдолу показва колко остава. */
function MyQr({ token, qrId }) {
  const [qr, setQr] = useState(null)
  const [left, setLeft] = useState(1)
  useEffect(() => {
    let w = -1, alive = true
    const tick = async () => {
      const now = windowNow()
      setLeft(1 - (Date.now() % WINDOW_MS) / WINDOW_MS)
      if (now === w) return
      w = now
      const text = await payload(token, qrId, now)
      if (alive) setQr(qrPath(text))
    }
    tick()
    const id = setInterval(tick, 250)
    return () => { alive = false; clearInterval(id) }
  }, [token, qrId])
  return (
    <div className="v-qr">
      {qr ? (
        <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="QR за вратата" shapeRendering="crispEdges">
          <rect width={qr.size} height={qr.size} fill="#fff" />
          <path d={qr.d} fill="#000" />
          {/* Знакът в средата — водният знак на магазина; модулите под него ги няма (ниво H). */}
          <svg x={qr.hole.x + 0.4} y={qr.hole.x + 0.4} width={qr.hole.size - 0.8} height={qr.hole.size - 0.8} viewBox={VIEWBOX}>
            <path fillRule="evenodd" d={MARK_BOLD} fill="#173F2E" />
          </svg>
        </svg>
      ) : <div className="v-qr-empty" />}
      <div className="v-qr-bar"><span style={{ transform: `scaleX(${left})` }} /></div>
    </div>
  )
}

/** Кодът за клавиатурата при вратата: 6 цифри, 2 минути, отваря веднъж. */
function KeypadPin({ token, onError }) {
  const [pin, setPin] = useState(null)
  const [until, setUntil] = useState(0)
  const [left, setLeft] = useState(0)
  const [busy, setBusy] = useState(false)

  const ask = async () => {
    setBusy(true)
    const d = await call('pin', { token })
    setBusy(false)
    if (d.error) return onError(d.error)
    onError(''); setPin(d.pin); setUntil(new Date(d.expires_at).getTime())
  }
  useEffect(() => { ask() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!until) return
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)))
    tick()
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [until])

  const live = pin && left > 0
  return (
    <div className="v-pin">
      <p className="v-pin-code" aria-live="polite">{live ? `${pin.slice(0, 3)} ${pin.slice(3)}` : '••• •••'}</p>
      <p className="v-note">
        {live
          ? `Въведи го на клавиатурата до вратата и натисни #. Важи още ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} и отваря веднъж.`
          : busy ? 'Взимам код…' : 'Кодът изтече.'}
      </p>
      {!live && !busy && <button className="v-btn" onClick={ask}>Нов код</button>}
    </div>
  )
}

/** Целият вход: телефон → код → личният QR. Ползват го /vrata/ и таб „Влез“ в /shop/. */
export function Door({ compact = false }) {
  const [token, setToken] = useState(read)
  const [qrId, setQrId] = useState(() => get(QRID))
  const [mode, setMode] = useState(null)
  const [step, setStep] = useState(token ? 'ready' : 'phone')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [terms, setTerms] = useState(false)
  const [code, setCode] = useState('')
  const [testCode, setTestCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [how, setHow] = useState('qr') // qr | pin — с какво влиза на вратата

  useEffect(() => { call('status').then((d) => d.mode && setMode(d.mode)) }, [])
  // Още ли е разпознат този телефон? (нова регистрация от друг телефон го гаси)
  useEffect(() => {
    if (!token) return
    call('me', { token }).then((d) => {
      if (d.qr_id) { setQrId(d.qr_id); put(QRID, d.qr_id) }
      else if (d.error && /не е разпознат|спрян/.test(d.error)) { save(null); setToken(null); setStep('phone'); setErr(d.error) }
    })
  }, [token])

  const run = async (fn) => { setBusy(true); setErr(''); try { await fn() } finally { setBusy(false) } }

  const sendCode = () => run(async () => {
    const d = await call('start', { phone, terms, ...(byEmail ? { email } : {}) })
    if (d.mode) setMode(d.mode)
    if (d.error) return setErr(d.error)
    setPhone(d.phone); setSentTo(d.email || d.phone); setTestCode(d.test_code || ''); setCode(''); setStep('code')
  })

  const checkCode = () => run(async () => {
    const d = await call('verify', { phone, code })
    if (d.error) return setErr(d.error)
    save(d.token, d.qr_id); setToken(d.token); setQrId(d.qr_id); setStep('ready')
  })

  const forget = () => run(async () => {
    await call('forget', { token })
    save(null); setToken(null); setQrId(null); setStep('phone'); setPhone(''); setTerms(false)
  })

  const byEmail = mode?.sms === 'email'
  const testing = mode && (mode.sms === 'test' || mode.door === 'sim')

  return (
    <div className={`v-door ${compact ? 'v-compact' : ''}`}>
      {testing && (
        <p className="v-test">
          Тестов режим: {mode.sms === 'test' ? 'кодът се показва тук, не идва SMS' : byEmail ? 'кодът идва по имейл' : 'SMS-ите са истински'} ·{' '}
          {mode.door === 'sim' ? 'вратата е симулация' : 'вратата е истинска'}
        </p>
      )}

      <header className="v-head">
        <h1>{step === 'ready' ? (how === 'pin' ? 'Твоят код' : 'Твоят QR') : 'Влез в магазина'}</h1>
        <p className="v-sub">Здраве и Сила · Брадистилов 10 · денонощно</p>
      </header>

      {step === 'phone' && (
        <form className="v-card" onSubmit={(e) => { e.preventDefault(); sendCode() }}>
          <label className="v-label" htmlFor="ph">Телефон</label>
          <input
            id="ph" className="v-input" type="tel" inputMode="tel" autoComplete="tel"
            placeholder="0888 123 456" value={phone} onChange={(e) => setPhone(e.target.value)} required
          />
          {byEmail && (
            <>
              <label className="v-label" htmlFor="em">Имейл</label>
              <input
                id="em" className="v-input" type="email" inputMode="email" autoComplete="email"
                placeholder="ime@primer.bg" value={email} onChange={(e) => setEmail(e.target.value)} required
              />
            </>
          )}
          <p className="v-note">{byEmail
            ? 'Пращаме код на имейла веднъж. После този телефон показва твоя QR за вратата.'
            : 'Пращаме код веднъж. После този телефон показва твоя QR за вратата.'}</p>
          <label className="v-check">
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
            <span>Приемам правилата на магазина и записа от камерите при влизане.</span>
          </label>
          <button className="v-btn" disabled={busy || !terms || !phone || (byEmail && !email)}>{busy ? 'Пращам…' : 'Прати код'}</button>
        </form>
      )}

      {step === 'code' && (
        <form className="v-card" onSubmit={(e) => { e.preventDefault(); checkCode() }}>
          <label className="v-label" htmlFor="cd">{byEmail ? 'Кодът от имейла' : 'Кодът от SMS-а'}</label>
          {testCode && <p className="v-testcode">Тестов код: <b>{testCode}</b></p>}
          <input
            id="cd" className="v-input v-code" inputMode="numeric" autoComplete="one-time-code"
            maxLength={6} placeholder="••••••" value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus required
          />
          <p className="v-note">Пратен на {sentTo || phone}. Важи 10 минути.{byEmail && ' Провери и „Спам“.'}</p>
          <button className="v-btn" disabled={busy || code.length !== 6}>{busy ? 'Проверявам…' : 'Потвърди'}</button>
          <button type="button" className="v-link" onClick={() => { setStep('phone'); setErr('') }}>Друг номер</button>
        </form>
      )}

      {step === 'ready' && (
        <section className="v-card v-ready">
          {how === 'pin' ? (
            <KeypadPin token={token} onError={setErr} />
          ) : (
            <>
              {qrId ? <MyQr token={token} qrId={qrId} /> : <div className="v-qr"><div className="v-qr-empty" /></div>}
              <p className="v-note">Покажи го на четеца до вратата. Сменя се на 30 секунди, затова снимка на екрана не отваря.</p>
              {qrId && <p className="v-qrid">Номер {qrId}</p>}
            </>
          )}
          <button className="v-link" onClick={() => { setErr(''); setHow(how === 'pin' ? 'qr' : 'pin') }}>
            {how === 'pin' ? 'Покажи QR' : 'Код за клавиатурата'}
          </button>
          <button className="v-link" onClick={forget} disabled={busy}>Забрави този телефон</button>
          {testing && <a className="v-link" href="/chetec/">Тестов четец (на втори телефон или лаптоп)</a>}
        </section>
      )}

      {err && <p className="v-err" role="alert">{err}</p>}
    </div>
  )
}

export default function App() {
  return <main className="v-page"><Door /></main>
}
