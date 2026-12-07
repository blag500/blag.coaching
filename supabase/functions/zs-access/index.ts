// zs-access — входът на магазина „Здраве и Сила“ (/vrata/, миграция 151).
//
// Действията:
//   start  { phone, terms }        → праща 6-цифрен код (SMS само при регистрация)
//   verify { phone, code }         → таен ключ за телефона + личният QR номер (qr_id)
//   me     { token }               → qr_id, ако телефонът още е разпознат
//   scan   { qr, reader, key }     → четецът при вратата: проверява QR-а, отключва, записва
//   forget { token }               → гаси ключа на този телефон
//   pin    { token }               → 6 цифри за клавиатурата при вратата (156): 2 мин., веднъж;
//                                    четецът с клавиатура ги праща към scan като `qr`
//   pair   { name }                → тестов четец (само в sim): връща reader + key
//   ping   { reader, key }         → четецът казва „жив съм“, получава името си
//
// Личният QR (152): ZS1.<qr_id>.<w>.<mac>, w = 30-секундният прозорец,
// mac = HMAC-SHA256(sha256(ключа), "<qr_id>.<w>"), първите 12 байта. Телефонът го
// смята сам и го сменя на 30 с; базата пази само sha256(ключа), с който проверява.
// Един прозорец отваря веднъж (last_qr_window) — снимка на екрана не стига.
// Един номер — един активен телефон.
//
// Четците са редове в zs_readers (153): id + таен ключ (SHA-256 в базата).
// Тестовата платформа /chetec/ се сдвоява сама с pair, само докато ZS_DOOR = sim.
//
// Двата превключвателя са в тайните на функциите — смяната е без код:
//   ZS_SMS  = test (по подразбиране) | twilio | email (кодът през Resend — само за пробния период, 155)
//   ZS_DOOR = sim  (по подразбиране) | shelly | local (релето е на Raspberry Pi, hardware/chetec-pi)
// В test кодът се връща в отговора и страницата го показва — нищо не се праща
// и нищо не струва. Всеки ред, създаден в test, е с test = true.
//
// Предпазители от сметка за SMS: 3 кода на 15 мин. за номер, 10 на час от едно
// място, ZS_SMS_DAILY_CAP (по подразбиране 100) на ден общо.

import { createClient } from 'npm:@supabase/supabase-js@2'

const env = (k: string, d = '') => (Deno.env.get(k) ?? d).trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
const PEPPER = env('SUPABASE_SERVICE_ROLE_KEY').slice(-24)
const SMS = env('ZS_SMS', 'test')
const DOOR = env('ZS_DOOR', 'sim')
const DAILY_CAP = Number(env('ZS_SMS_DAILY_CAP', '100')) || 100
const TERMS_VERSION = '2026-11-27-test'
const TEST = SMS === 'test'
const WINDOW_MS = 30_000

const ORIGINS = ['https://blag-coaching.com', 'https://www.blag-coaching.com', 'https://blag-coaching.vercel.app']
const isLocal = (o: string) => /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)(:\d+)?$/.test(o)
const cors = (o: string) => ({
  'Access-Control-Allow-Origin': ORIGINS.includes(o) || isLocal(o) ? o : ORIGINS[0],
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
})

async function sha(s: string) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
}
const b64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Подписът на QR-а за даден прозорец — същата сметка като в src/vrata/qr.js. */
export async function qrMac(tokenHash: string, qrId: string, w: number) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(tokenHash), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${qrId}.${w}`)))
  return b64url(sig.slice(0, 12))
}

const randomCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
const randomToken = () => {
  return b64url(crypto.getRandomValues(new Uint8Array(32)))
}

/** 0888 123 456 · +359 888 123 456 · 00359… → +359888123456; иначе null. */
export function normalizePhone(raw: unknown): string | null {
  let s = String(raw ?? '').replace(/[\s\-().]/g, '')
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (/^0[0-9]{8,9}$/.test(s)) s = '+359' + s.slice(1)
  if (/^359[0-9]{8,9}$/.test(s)) s = '+' + s
  // Мобилните в България: 087x, 088x, 089x, 098x, 099x.
  return /^\+359(8[789]|9[89])[0-9]{7}$/.test(s) ? s : null
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/

async function sendEmail(to: string, code: string): Promise<string | null> {
  const key = env('RESEND_API_KEY')
  if (!key) return 'email: липсва RESEND_API_KEY'
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Здраве и Сила <noreply@blag-coaching.com>', to: [to],
      subject: `Кодът ти за вратата: ${code}`,
      text: `Кодът ти за вратата на Здраве и Сила: ${code}\n\nВажи 10 минути. Ако не си го искал ти, не прави нищо.`,
      html: `<p style="font:16px system-ui,sans-serif">Кодът ти за вратата на Здраве и Сила:</p><p style="font:700 32px ui-monospace,monospace;letter-spacing:6px">${code}</p><p style="font:14px system-ui,sans-serif;color:#555">Важи 10 минути. Ако не си го искал ти, не прави нищо.</p>`,
    }),
  })
  if (!r.ok) return `resend ${r.status} #${r.status}: ${(await r.text()).slice(0, 300)}`
  return null
}

async function sendSms(phone: string, text: string): Promise<string | null> {
  if (SMS === 'twilio') {
    const sid = env('TWILIO_ACCOUNT_SID'), tok = env('TWILIO_AUTH_TOKEN')
    const from = env('TWILIO_FROM'), svc = env('TWILIO_MESSAGING_SERVICE_SID')
    if (!sid || !tok || (!from && !svc)) return 'twilio: липсват ключове'
    const form = new URLSearchParams({ To: phone, Body: text })
    if (svc) form.set('MessagingServiceSid', svc); else form.set('From', from)
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + btoa(`${sid}:${tok}`), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    })
    if (!r.ok) {
      const t = await r.text()
      let code = ''
      try { code = String(JSON.parse(t).code ?? '') } catch { /* не е JSON */ }
      return `twilio ${r.status} #${code || '?'}: ${t.slice(0, 300)}`
    }
    return null
  }
  return null // test: нищо не се праща
}

async function openDoor(): Promise<string | null> {
  if (DOOR === 'shelly') {
    // Shelly Cloud Control API v2 — релето се включва и само се изключва след 3 с.
    // Непроверено с истинско устройство (27.11): пробва се, когато релето е на бюрото.
    const server = env('SHELLY_SERVER'), key = env('SHELLY_AUTH_KEY'), id = env('SHELLY_DEVICE_ID')
    if (!server || !key || !id) return 'shelly: липсват ключове'
    const r = await fetch(`https://${server}/v2/devices/api/set/switch?auth_key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, channel: 0, on: true, toggle_after: 3 }),
    })
    if (!r.ok) return `shelly ${r.status}: ${(await r.text()).slice(0, 200)}`
    return null
  }
  return null // sim: вратата „се отваря“ само на екрана
}

type Out = { status: number; [k: string]: unknown }

async function start(body: Record<string, unknown>, ipHash: string): Promise<Out> {
  const phone = normalizePhone(body.phone)
  if (!phone) return { status: 400, error: 'Това не прилича на български мобилен номер.' }
  if (body.terms !== true) return { status: 400, error: 'Нужно е да приемеш правилата.' }
  const email = SMS === 'email' ? String(body.email ?? '').trim().toLowerCase() : null
  if (SMS === 'email' && !EMAIL_RE.test(email!)) return { status: 400, error: 'Това не прилича на имейл.' }

  const since = (ms: number) => new Date(Date.now() - ms).toISOString()
  const [perPhone, perIp, perDay] = await Promise.all([
    db.from('zs_otp').select('id', { count: 'exact', head: true }).eq('phone', phone).gt('created_at', since(15 * 60e3)),
    db.from('zs_otp').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gt('created_at', since(3600e3)),
    db.from('zs_otp').select('id', { count: 'exact', head: true }).gt('created_at', since(24 * 3600e3)),
  ])
  if ((perPhone.count ?? 0) >= 3) return { status: 429, error: 'Три кода за 15 минути. Изчакай малко.' }
  if ((perIp.count ?? 0) >= 10) return { status: 429, error: 'Много опити оттук. Опитай пак след час.' }
  if ((perDay.count ?? 0) >= DAILY_CAP) {
    console.error('zs-access: дневният таван на SMS е стигнат', DAILY_CAP)
    return { status: 503, error: 'Входът с код временно не работи. Обади се на телефона на вратата.' }
  }

  const code = randomCode()
  const { error } = await db.from('zs_otp').insert({
    phone, code_hash: await sha(`${PEPPER}:${phone}:${code}`), ip_hash: ipHash,
    expires_at: new Date(Date.now() + 10 * 60e3).toISOString(), channel: SMS, test: TEST, email,
  })
  if (error) return { status: 500, error: 'Не се записа. Опитай пак.' }

  const fail = email ? await sendEmail(email, code) : await sendSms(phone, `Кодът ти за вратата: ${code}. Важи 10 минути.`)
  if (fail) {
    console.error('zs-access sms', fail)
    // Само номерът на грешката (напр. Twilio 21608) — помага при проба, нищо тайно.
    const code = /#(\d+)/.exec(fail)?.[1]
    // detail: текстът на Twilio без номерата — страницата не го показва, четем го при проба.
    const detail = fail.replace(/\+?\d{7,}/g, '…').slice(0, 300)
    return { status: 502, error: `${email ? 'Имейлът' : 'SMS-ът'} не тръгна${code ? ` (код ${code})` : ''}. Опитай пак след минута.`, detail }
  }
  return { status: 200, ok: true, phone, ...(email ? { email } : {}), ...(TEST ? { test_code: code } : {}) }
}

async function verify(body: Record<string, unknown>, ua: string): Promise<Out> {
  const phone = normalizePhone(body.phone)
  const code = String(body.code ?? '').replace(/\D/g, '')
  if (!phone || code.length !== 6) return { status: 400, error: 'Кодът е 6 цифри.' }

  const { data: otp } = await db.from('zs_otp').select('id, code_hash, attempts, expires_at, used_at, test, email')
    .eq('phone', phone).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!otp || otp.used_at || new Date(otp.expires_at) < new Date()) {
    return { status: 400, error: 'Кодът е изтекъл. Поискай нов.' }
  }
  if (otp.attempts >= 5) return { status: 429, error: 'Много грешни опити. Поискай нов код.' }
  if ((await sha(`${PEPPER}:${phone}:${code}`)) !== otp.code_hash) {
    await db.from('zs_otp').update({ attempts: otp.attempts + 1 }).eq('id', otp.id)
    return { status: 400, error: 'Грешен код.' }
  }
  await db.from('zs_otp').update({ used_at: new Date().toISOString() }).eq('id', otp.id)

  const { data: cust, error: ce } = await db.from('zs_customers')
    .upsert({ phone, terms_version: TERMS_VERSION, terms_at: new Date().toISOString(), test: otp.test, ...(otp.email ? { email: otp.email } : {}) }, { onConflict: 'phone' })
    .select('id, blocked, qr_id').single()
  if (ce || !cust) return { status: 500, error: 'Не се записа. Опитай пак.' }
  if (cust.blocked) return { status: 403, error: 'Достъпът за този номер е спрян.' }

  // Един номер — един телефон: новата регистрация гаси старите ключове.
  await db.from('zs_devices').update({ revoked_at: new Date().toISOString() })
    .eq('customer_id', cust.id).is('revoked_at', null)

  const token = randomToken()
  const { error: de } = await db.from('zs_devices').insert({
    customer_id: cust.id, token_hash: await sha(token), user_agent: ua.slice(0, 300),
  })
  if (de) return { status: 500, error: 'Не се записа. Опитай пак.' }
  return { status: 200, ok: true, token, qr_id: cust.qr_id }
}

async function me(body: Record<string, unknown>): Promise<Out> {
  const token = String(body.token ?? '')
  const gone = { status: 401, error: 'Телефонът не е разпознат. Влез с номер.' }
  if (token.length < 20) return gone
  const { data: dev } = await db.from('zs_devices')
    .select('revoked_at, customer:zs_customers(qr_id, blocked)').eq('token_hash', await sha(token)).maybeSingle()
  // deno-lint-ignore no-explicit-any
  const cust = (dev as any)?.customer
  if (!dev || dev.revoked_at || !cust) return gone
  if (cust.blocked) return { status: 403, error: 'Достъпът за този номер е спрян.' }
  return { status: 200, ok: true, qr_id: cust.qr_id }
}

async function authReader(body: Record<string, unknown>) {
  const id = String(body.reader ?? ''), key = String(body.key ?? '')
  if (!id || key.length < 20) return null
  const { data } = await db.from('zs_readers').select('id, name, direction, test, revoked_at')
    .eq('id', id).eq('key_hash', await sha(key)).maybeSingle()
  if (!data || data.revoked_at) return null
  // Тестов четец не отваря истинска врата.
  if (data.test && DOOR !== 'sim') return null
  await db.from('zs_readers').update({ last_seen_at: new Date().toISOString() }).eq('id', id)
  return data
}

async function pair(body: Record<string, unknown>): Promise<Out> {
  if (DOOR !== 'sim') return { status: 403, error: 'Сдвояване от страницата има само в тестов режим.' }
  const { count } = await db.from('zs_readers').select('id', { count: 'exact', head: true })
    .eq('test', true).gt('created_at', new Date(Date.now() - 3600e3).toISOString())
  if ((count ?? 0) >= 20) return { status: 429, error: 'Много нови четци за час. Опитай по-късно.' }
  const id = 'test-' + [...crypto.getRandomValues(new Uint8Array(3))].map((x) => x.toString(16).padStart(2, '0')).join('')
  const name = String(body.name ?? '').trim().slice(0, 40) || 'Тестов четец'
  const key = randomToken()
  const { error } = await db.from('zs_readers').insert({ id, name, key_hash: await sha(key), test: true })
  if (error) return { status: 500, error: 'Не се записа. Опитай пак.' }
  return { status: 200, ok: true, reader: id, key, name }
}

async function ping(body: Record<string, unknown>): Promise<Out> {
  const r = await authReader(body)
  if (!r) return { status: 401, error: 'Четецът не е разпознат.' }
  return { status: 200, ok: true, reader: r.id, name: r.name, direction: r.direction }
}

async function scan(body: Record<string, unknown>): Promise<Out> {
  const r = await authReader(body)
  if (!r) return { status: 401, error: 'Четецът не е разпознат.' }
  const reader = r.id

  // Клавиатура: 6 цифри (може и с # накрая) — кодът от „Код за клавиатурата“.
  const digits = String(body.qr ?? '').trim().replace(/#$/, '')
  if (/^\d{6}$/.test(digits)) return scanPin(reader, digits)

  const m =/^ZS1\.([0-9A-F]{10})\.(\d{1,12})\.([A-Za-z0-9_-]{16})$/.exec(String(body.qr ?? '').trim())
  if (!m) return { status: 400, error: 'Това не е QR за вратата.' }
  const [, qrId, wRaw, mac] = m
  const w = Number(wRaw)
  const now = Math.floor(Date.now() / WINDOW_MS)
  const log = (customer_id: string | null, device_id: string | null, ok: boolean, reason: string | null) =>
    db.from('zs_entries').insert({ customer_id, device_id, ok, door: DOOR, reason, method: 'qr', reader })

  const { data: cust } = await db.from('zs_customers').select('id, blocked').eq('qr_id', qrId).maybeSingle()
  if (!cust) { await log(null, null, false, 'unknown_qr'); return { status: 403, error: 'Непознат QR.' } }
  if (Math.abs(w - now) > 1) { await log(cust.id, null, false, 'expired'); return { status: 403, error: 'QR-ът е стар. Отвори страницата пак.' } }

  const { data: dev } = await db.from('zs_devices').select('id, token_hash, last_qr_window')
    .eq('customer_id', cust.id).is('revoked_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!dev || (await qrMac(dev.token_hash, qrId, w)) !== mac) {
    await log(cust.id, dev?.id ?? null, false, 'bad_sig')
    return { status: 403, error: 'QR-ът не е от регистрирания телефон.' }
  }
  if (cust.blocked) { await log(cust.id, dev.id, false, 'blocked'); return { status: 403, error: 'Достъпът за този номер е спрян.' } }
  // Един прозорец — едно отваряне. Четецът чете по няколко пъти в секунда: същият
  // прозорец втори път е „вече отворено“, не ново влизане и не грешка.
  if (dev.last_qr_window != null && w <= Number(dev.last_qr_window)) return { status: 200, ok: true, door: DOOR, repeat: true, qr: qrId }

  const fail = await openDoor()
  await log(cust.id, dev.id, !fail, fail)
  await db.from('zs_devices').update({ last_qr_window: w, last_used_at: new Date().toISOString() }).eq('id', dev.id)
  if (fail) {
    console.error('zs-access door', fail)
    return { status: 502, error: 'Вратата не отговаря. Опитай пак.' }
  }
  return { status: 200, ok: true, door: DOOR, qr: qrId }
}

// ── Кодът за клавиатурата (156) ─────────────────────────────────────────────
// Регистриран телефон иска 6 цифри; те важат 2 минути и отварят веднъж.
// Четецът с клавиатура праща цифрите като `qr` към scan. Без SMS при всяко влизане.
const PIN_MS = 2 * 60e3
const pinHash = (code: string) => sha(`${PEPPER}:pin:${code}`)

async function pin(body: Record<string, unknown>): Promise<Out> {
  const token = String(body.token ?? '')
  if (token.length < 20) return { status: 401, error: 'Телефонът не е разпознат. Влез с номер.' }
  const { data: dev } = await db.from('zs_devices')
    .select('id, revoked_at, customer:zs_customers(id, blocked)').eq('token_hash', await sha(token)).maybeSingle()
  // deno-lint-ignore no-explicit-any
  const cust = (dev as any)?.customer
  if (!dev || dev.revoked_at || !cust) return { status: 401, error: 'Телефонът не е разпознат. Влез с номер.' }
  if (cust.blocked) return { status: 403, error: 'Достъпът за този номер е спрян.' }

  const { count } = await db.from('zs_pins').select('id', { count: 'exact', head: true })
    .eq('device_id', dev.id).gt('created_at', new Date(Date.now() - 15 * 60e3).toISOString())
  if ((count ?? 0) >= 10) return { status: 429, error: 'Много кодове за кратко. Изчакай малко.' }

  // Старият неизползван код на този телефон спира да важи.
  const nowIso = new Date().toISOString()
  await db.from('zs_pins').update({ expires_at: nowIso }).eq('device_id', dev.id).is('used_at', null).gt('expires_at', nowIso)

  // Два активни кода не бива да съвпадат: при съвпадение се тегли нов.
  for (let i = 0; i < 5; i++) {
    const code = randomCode(), h = await pinHash(code)
    const { count: clash } = await db.from('zs_pins').select('id', { count: 'exact', head: true })
      .eq('code_hash', h).is('used_at', null).gt('expires_at', nowIso)
    if (clash) continue
    const expires = new Date(Date.now() + PIN_MS).toISOString()
    const { error } = await db.from('zs_pins').insert({ customer_id: cust.id, device_id: dev.id, code_hash: h, expires_at: expires })
    if (error) return { status: 500, error: 'Не се записа. Опитай пак.' }
    return { status: 200, ok: true, pin: code, expires_at: expires }
  }
  return { status: 503, error: 'Опитай пак след малко.' }
}

async function scanPin(reader: string, code: string): Promise<Out> {
  const log = (customer_id: string | null, device_id: string | null, ok: boolean, reason: string | null) =>
    db.from('zs_entries').insert({ customer_id, device_id, ok, door: DOOR, reason, method: 'pin', reader })

  // Срещу налучкване: 5 грешни кода от един четец за 5 минути → спира за малко.
  const { count: bad } = await db.from('zs_entries').select('id', { count: 'exact', head: true })
    .eq('reader', reader).eq('reason', 'bad_pin').gt('created_at', new Date(Date.now() - 5 * 60e3).toISOString())
  if ((bad ?? 0) >= 5) return { status: 429, error: 'Много грешни кодове. Изчакай 5 минути.' }

  const nowIso = new Date().toISOString()
  const { data: p } = await db.from('zs_pins').select('id, customer_id, device_id')
    .eq('code_hash', await pinHash(code)).is('used_at', null).gt('expires_at', nowIso).limit(1).maybeSingle()
  if (!p) { await log(null, null, false, 'bad_pin'); return { status: 403, error: 'Грешен или изтекъл код.' } }

  // Отваря веднъж: маркира се, преди вратата да щракне.
  const { data: took } = await db.from('zs_pins').update({ used_at: nowIso }).eq('id', p.id).is('used_at', null).select('id')
  if (!took?.length) return { status: 403, error: 'Кодът вече е използван.' }

  const { data: cust } = await db.from('zs_customers').select('blocked, qr_id').eq('id', p.customer_id).maybeSingle()
  const { data: dev } = await db.from('zs_devices').select('revoked_at').eq('id', p.device_id).maybeSingle()
  if (!cust || cust.blocked || !dev || dev.revoked_at) {
    await log(p.customer_id, p.device_id, false, 'blocked')
    return { status: 403, error: 'Достъпът за този номер е спрян.' }
  }

  const fail = await openDoor()
  await log(p.customer_id, p.device_id, !fail, fail)
  await db.from('zs_devices').update({ last_used_at: nowIso }).eq('id', p.device_id)
  if (fail) {
    console.error('zs-access door', fail)
    return { status: 502, error: 'Вратата не отговаря. Опитай пак.' }
  }
  return { status: 200, ok: true, door: DOOR, qr: cust.qr_id, method: 'pin' }
}

async function forget(body: Record<string, unknown>): Promise<Out> {
  const token = String(body.token ?? '')
  if (token) await db.from('zs_devices').update({ revoked_at: new Date().toISOString() }).eq('token_hash', await sha(token))
  return { status: 200, ok: true }
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get('origin') ?? '')
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'method' }), { status: 405, headers })
  try {
    const body = await req.json()
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
    const ipHash = await sha(PEPPER + ip)
    const ua = req.headers.get('user-agent') ?? ''
    let out: Out
    switch (body.action) {
      case 'status': out = { status: 200, ok: true, sms: SMS, door: DOOR }; break
      case 'start': out = await start(body, ipHash); break
      case 'verify': out = await verify(body, ua); break
      case 'me': out = await me(body); break
      case 'scan': out = await scan(body); break
      case 'pair': out = await pair(body); break
      case 'ping': out = await ping(body); break
      case 'forget': out = await forget(body); break
      case 'pin': out = await pin(body); break
      default: out = { status: 400, error: 'action' }
    }
    const { status, ...rest } = out
    return new Response(JSON.stringify({ ...rest, mode: { sms: SMS, door: DOOR } }), { status, headers })
  } catch (e) {
    console.error('zs-access', e)
    return new Response(JSON.stringify({ error: 'Нещо се обърка. Опитай пак след малко.' }), { status: 500, headers })
  }
})
