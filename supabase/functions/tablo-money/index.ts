import { createClient } from 'npm:@supabase/supabase-js@2'

/* Раздел „Пари“ в /tablo/ — смята се тук, всеки час, без компютър (08.12.2026).
 *
 * Досега го смяташе D:\blag-ai\pari\build.py на лаптопа: затворен лаптоп —
 * спрели числа. Сметката е същата, пренесена ред по ред; входът е в
 * tablo_money_input (само service role), изходът — в tablo_money (чете
 * собственикът). Repo-то е публично, затова тук няма нито една сума и нито
 * един търговец: графикът напред, видовете разходи и абонаментите идват от
 * `rules` в базата. Качва ги `python D:\blag-ai\pari\upload.py`.
 *
 * Три извора, както преди:
 *   1. Trading 212 от базата — кешът и инвестираното (последната снимка на
 *      invest-sync) и всяко теглене с картата (WITHDRAW).
 *   2. card — извлечението от Paynetics с търговците.
 *   3. vhod — ръчното: Булбанк, фиксираните, заплатата, резервът.
 *
 * Вика се от разписанието (fire_tablo_money, x-bot-secret, :12 — пет минути
 * след invest-sync) или от собственика с вход. `?dry=1` връща резултата, без
 * да пише. */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-bot-secret',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// deno-lint-ignore no-explicit-any
type Any = any
type Row = [string, string, string, number, string, number]

// deno-lint-ignore no-explicit-any
async function expectedSecret(admin: any) {
  try {
    const { data } = await admin.from('app_secrets').select('value').eq('name', 'reminder').maybeSingle()
    if (data?.value) return data.value as string
  } catch { /* пада на запасния */ }
  return Deno.env.get('REMINDER_SECRET') ?? null
}

// deno-lint-ignore no-explicit-any
async function allowed(req: Request, admin: any) {
  const given = req.headers.get('x-bot-secret')
  if (given) return given === await expectedSecret(admin)
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return false
  const { data } = await admin.auth.getUser(token)
  const uid = data?.user?.id
  if (!uid) return false
  const { data: owner } = await admin.from('tablo_owner').select('user_id').eq('user_id', uid).maybeSingle()
  return !!owner
}

/* ── Дати: само календарни дни, смятани в UTC, за да не ги мести часът ── */
const day = (s: string) => new Date(s + 'T00:00:00Z')
const iso = (d: Date) => d.toISOString().slice(0, 10)
const add = (d: Date, n: number) => new Date(d.getTime() + n * 864e5)
const pyWeekday = (d: Date) => (d.getUTCDay() + 6) % 7          // 0 = понеделник, като в Python
const sofia = (t: Date, opt: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', ...opt }).format(t)
const r2 = (x: number) => Math.round(x * 100) / 100

/* Подредбата на Python за списъци: елемент по елемент. */
function cmp(a: unknown[], b: unknown[]) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as Any, y = b[i] as Any
    if (x < y) return -1
    if (x > y) return 1
  }
  return a.length - b.length
}

export function build(V: Any, raw: Any[], R: Any, snap: Any, wd: Any[], todayIso: string) {
  const cats: [string, RegExp][] = R.cat.map(([n, p]: [string, string]) => [n, new RegExp(p)])
  const one = new Set<string>(R.one)
  const sub = new RegExp(R.sub)
  const cat = (m: string) => cats.find(([, p]) => p.test(m))?.[0] ?? 'other'

  let card: Row[] = raw.map((r) => [r.d, r.t, r.mer, r2(-r.amt), cat(r.mer), sub.test(r.mer) ? 2 : one.has(r.mer) ? 1 : 0] as Row)
  card.sort(cmp)
  const c0 = card[0][0], c1 = card[card.length - 1][0]

  // Всяко теглене се търси в извлечението (същата сума, ±2 дни).
  const cc = new Map<string, number>()
  for (const r of card) cc.set(`${r[0]}|${r[3]}`, (cc.get(`${r[0]}|${r[3]}`) ?? 0) + 1)
  const subs = new Set(V.fixed.filter((f: Any[]) => f[4] === 'subs').map((f: Any[]) => r2(f[1])))
  const extra: [string, number][] = []
  const fresh: Row[] = []
  for (const w of wd) {
    const d = w.d as string, a = r2(Number(w.a))
    let ok = false
    for (const s of [0, -1, 1, -2, 2]) {
      const k = `${iso(add(day(d), s))}|${a}`
      if ((cc.get(k) ?? 0) > 0) { cc.set(k, cc.get(k)! - 1); ok = true; break }
    }
    if (ok) continue
    if (d <= c1) { if (a >= R.extraMin) extra.push([d, a]) }
    else fresh.push([d, w.t, 'Карта · T212', a, 'other', subs.has(a) ? 2 : a >= R.oneoffMin ? 1 : 0])
  }
  card = [...card, ...fresh].sort(cmp)

  // ── Днес и напред ──
  const today = day(todayIso)
  const PAYDAYS: Record<string, [string, number]> = V.paydays ?? {}
  const payday = (y: number, m: number) => {
    const key = `${y}-${String(m).padStart(2, '0')}`
    if (PAYDAYS[key]) return day(PAYDAYS[key][0])
    let d = add(new Date(Date.UTC(y, m, 1)), -1)                  // последният ден на месеца
    while (pyWeekday(d) >= 5) d = add(d, -1)
    return d
  }
  const Y = today.getUTCFullYear(), M = today.getUTCMonth() + 1
  let nxt = payday(Y, M)
  if (nxt < today) nxt = payday(Y + (M === 12 ? 1 : 0), (M % 12) + 1)
  // Пистата: поне до runwayMin, после винаги runwayDays напред — до края на месеца.
  let end = new Date(Math.max(day(R.runwayMin).getTime(), add(today, R.runwayDays).getTime()))
  end = add(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 1)), -1)

  const mid = V.salary.mid
  const ahead = new Map<string, [string, number]>(V.oneoff_ahead.map(([d, n, a]: [string, string, number]) => [d, [n, a]]))
  const skip = new Set<string>((V.skip ?? []).map(([d, n]: [string, string]) => `${d}|${n}`))
  let ev: [string, string, number, string][] = []
  for (let d = add(today, 1); d <= end; d = add(d, 1)) {
    const ds = iso(d), isPay = d.getTime() === payday(d.getUTCFullYear(), d.getUTCMonth() + 1).getTime()
    const key = ds.slice(0, 7)
    for (const e of R.recurring) {
      const hit = e.weekday !== undefined ? pyWeekday(d) === e.weekday
        : e.day !== undefined ? d.getUTCDate() === e.day
        : e.payday ? isPay : false
      if (!hit) continue
      const amt = e.amt ?? (PAYDAYS[key] ? PAYDAYS[key][1] : mid)  // без сума = заплатата
      ev.push([ds, e.name, amt, e.cat])
    }
    if (ahead.has(ds)) { const [n, a] = ahead.get(ds)!; ev.push([ds, n, a, 'oneoff']) }
    ev = ev.filter((e) => !skip.has(`${e[0]}|${e[1]}`))
  }

  return {
    asOf: todayIso, period: [c0, c1 > card[card.length - 1][0] ? c1 : card[card.length - 1][0]], cardEnd: c1,
    cash: { t212: r2(Number(snap.cash_free)), ...V.cash }, invested: r2(Number(snap.current_value)),
    salary: { ...V.salary, next: iso(nxt) },
    reserve: V.reserve, roundups: V.roundups,
    card, extra, bank: V.bank, fixed: V.fixed, events: ev, outlet: V.outlet,
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return json({ error: 'not configured' }, 500)
  const admin = createClient(url, key)
  if (!(await allowed(req, admin))) return json({ error: 'forbidden' }, 403)

  const { data: input } = await admin.from('tablo_money_input').select('vhod, card, rules').eq('id', 'current').maybeSingle()
  if (!input) return json({ error: 'no input' }, 404)
  const { data: snap } = await admin.from('invest_snapshots').select('cash_free, current_value, taken_at')
    .order('taken_at', { ascending: false }).limit(1).maybeSingle()
  if (!snap) return json({ error: 'no snapshot' }, 404)

  const rawCard = input.card as Any[]
  const c0 = rawCard.reduce((m: string, r: Any) => (r.d < m ? r.d : m), '9999-12-31')
  const since = iso(add(day(c0), -1))
  const { data: tx, error } = await admin.from('invest_transactions').select('at, amount')
    .eq('type', 'WITHDRAW').gte('at', since).order('at')
  if (error) return json({ error: error.message }, 500)
  const wd = (tx ?? []).map((t: Any) => {
    const at = new Date(t.at)
    return { d: sofia(at, {}), t: sofia(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), a: -Number(t.amount) }
  }).filter((w: Any) => w.d >= since)

  const data = build(input.vhod, rawCard, input.rules, snap, wd, sofia(new Date(), {}))
  if (new URL(req.url).searchParams.get('dry')) return json(data)

  const { error: e2 } = await admin.from('tablo_money')
    .upsert({ id: 'current', data, updated_at: new Date().toISOString() })
  if (e2) return json({ error: e2.message }, 500)
  return json({ ok: true, asOf: data.asOf, card: data.card.length, events: data.events.length })
})
