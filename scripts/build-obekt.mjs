// Обектът в 3D → public/obekt/index.html, шифрован с парола.
// node scripts/build-obekt.mjs [източник.html]
//
// Repo-то е публично, а моделът показва подредбата и къде камерите не виждат,
// затова в repo-то влиза само шифърът (AES-GCM, ключ от паролата през PBKDF2).
// Източникът и паролата стоят извън repo-то:
//   D:\blag-ai\studentski\razpredelenie\3d\oborudvane-3d.html (+ produkti.jpg до него)
//   D:\blag-ai\obekt\parola.txt — създава се сам при първото пускане; скриптът никога не я печата.
// Смяна на паролата: изтрий файла и пусни скрипта наново (старите телефони ще я поискат пак).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { webcrypto as wc } from 'node:crypto'

const SRC = process.argv[2] || 'D:/blag-ai/studentski/razpredelenie/3d/oborudvane-3d.html'
const PASS_FILE = 'D:/blag-ai/obekt/parola.txt'
const OUT = 'public/obekt'
const ITER = 400000

// паролата: три групи по четири знака, без объркващите (0/o, 1/l)
if (!existsSync(PASS_FILE)) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789'
  const r = wc.getRandomValues(new Uint8Array(12))
  const p = [...r].map((x) => abc[x % abc.length]).join('').replace(/(.{4})(?=.)/g, '$1-')
  mkdirSync(dirname(PASS_FILE), { recursive: true })
  writeFileSync(PASS_FILE, p + '\n')
  console.log('Нова парола записана в', PASS_FILE)
}
const pass = readFileSync(PASS_FILE, 'utf8').trim()

// страницата: снимките на продуктите влизат вътре, за да не стоят отделно
let html = readFileSync(SRC, 'utf8')
const atlas = join(dirname(SRC), 'produkti.jpg')
if (!html.includes("'produkti.jpg'")) throw new Error('не намирам produkti.jpg в източника')
html = html.replace("'produkti.jpg'", `'data:image/jpeg;base64,${readFileSync(atlas).toString('base64')}'`)

const HEAD = `<meta name="robots" content="noindex, nofollow">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#15181a">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Обектът">
<link rel="apple-touch-icon" href="/shop/brand/icon-180.png">
<link rel="icon" href="/shop/brand/icon-192.png">
<link rel="manifest" href="/obekt/manifest.webmanifest">`
const inner = `<!doctype html><html lang="bg"><meta charset="utf-8">${HEAD}\n${html}`

const enc = new TextEncoder()
const salt = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12))
const base = await wc.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey'])
const key = await wc.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base,
  { name: 'AES-GCM', length: 256 }, true, ['decrypt', 'encrypt'])
const ct = new Uint8Array(await wc.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(inner)))
const b64 = (u) => Buffer.from(u).toString('base64')

const shell = `<!doctype html>
<html lang="bg">
<head>
<meta charset="utf-8">
<title>Обектът в 3D</title>
${HEAD}
<style>
  :root { color-scheme: dark; --bg: #15181a; --ink: #e9ece8; --muted: #9aa39d; --line: #2c3236; --accent: #c9e86a; }
  html, body { height: 100%; margin: 0; }
  body { background: var(--bg); color: var(--ink); font: 16px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
    display: grid; place-items: center; padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); box-sizing: border-box; }
  form { width: min(340px, 100%); display: grid; gap: 12px; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  p { margin: 0; color: var(--muted); font-size: 14px; }
  input { font: inherit; font-size: 17px; color: var(--ink); background: #1d2124; border: 1px solid var(--line); border-radius: 12px; padding: 13px 14px; }
  input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
  button { font: inherit; font-weight: 600; color: #15181a; background: var(--accent); border: 0; border-radius: 12px; padding: 13px; cursor: pointer; }
  button:disabled { opacity: .6; }
  #err { color: #ff8a7a; min-height: 1.4em; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<form id="f" hidden>
  <h1>Обектът в 3D</h1>
  <p>Само за нас. Паролата се пита веднъж на устройство.</p>
  <input type="text" name="username" value="obekt" autocomplete="username" hidden>
  <input id="pw" type="password" autocomplete="current-password" placeholder="Парола" required>
  <button id="go">Влез</button>
  <p id="err" role="alert"></p>
</form>
<script>
  const D = { salt: '${b64(salt)}', iv: '${b64(iv)}', it: ${ITER}, ct: '${b64(ct)}' };
  const u8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const KEY = 'obekt-key';
  async function open(key) {
    const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8(D.iv) }, key, u8(D.ct));
    const html = new TextDecoder().decode(buf);
    document.open(); document.write(html); document.close();
  }
  async function fromSaved() {
    let raw = null; try { raw = localStorage.getItem(KEY); } catch {}
    if (!raw) return false;
    try { await open(await crypto.subtle.importKey('raw', u8(raw), 'AES-GCM', false, ['decrypt'])); return true; }
    catch { try { localStorage.removeItem(KEY); } catch {} return false; }   // паролата е сменена
  }
  const f = document.getElementById('f'), err = document.getElementById('err'), go = document.getElementById('go');
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'Отварям…';
    try {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(document.getElementById('pw').value.trim()), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: u8(D.salt), iterations: D.it, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
      const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8(D.iv) }, key, u8(D.ct));   // проверка, преди да запомним
      try { localStorage.setItem(KEY, btoa(String.fromCharCode(...raw))); } catch {}
      await open(key);
    } catch {
      err.textContent = 'Грешна парола.'; go.disabled = false; go.textContent = 'Влез';
    }
  });
  fromSaved().then((ok) => { if (!ok) { f.hidden = false; document.getElementById('pw').focus(); } });
</script>
</body>
</html>
`
mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'index.html'), shell)
writeFileSync(join(OUT, 'manifest.webmanifest'), JSON.stringify({
  name: 'Обектът в 3D', short_name: 'Обектът', start_url: '/obekt/', scope: '/obekt/', display: 'standalone',
  background_color: '#15181a', theme_color: '#15181a', lang: 'bg',
  icons: [{ src: '/shop/brand/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/shop/brand/icon-512.png', sizes: '512x512', type: 'image/png' }],
}, null, 2) + '\n')
console.log('ok', OUT, Math.round(shell.length / 1024) + ' KB')
