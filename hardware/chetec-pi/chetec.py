#!/usr/bin/env python3
"""Четецът при вратата на „Здраве и Сила“ — Raspberry Pi + QR скенер + реле.

Прави на място същото, което /chetec/ прави в браузъра: чете QR, пита zs-access
(action: scan) и при „ok“ дърпа релето за 3 секунди. Решението е винаги на сървъра;
тук няма база и няма ключове на клиентите.

Конфигурацията е в JSON файл (по подразбиране /etc/zs-reader.json, chmod 600):
  {
    "url":    "https://<проект>.supabase.co/functions/v1/zs-access",
    "anon":   "<публичният anon ключ на проекта>",
    "reader": "<id от zs_readers>",
    "key":    "<тайният ключ на четеца>",
    "input":  "stdin" | "serial:/dev/ttyACM0" | "evdev:/dev/input/by-id/...-event-kbd",
    "relay":  "print" | "gpio:17" | "gpio:17:low" | "shelly:192.168.1.50",
    "unlock_s": 3,
    "buzzer": null | "gpio:27"
  }

Без интернет вратата НЕ се отваря отвън (fail-closed за входа). Изходът е с бутон
и аварийно отключване, които не минават през тази програма.

Пускане за проба на бюрото:  python3 chetec.py --config ./zs-reader.json
Като услуга: виж zs-reader.service до този файл.
"""
import argparse, json, sys, threading, time, urllib.request, urllib.error

PING_EVERY = 60          # секунди — сървърът записва last_seen_at, таблото вижда, че четецът е жив
SAME_CODE_S = 3.0        # скенерът чете по няколко пъти в секунда: същият текст в 3 с се пропуска
TIMEOUT_S = 5.0


def log(*a):
    print(time.strftime('%Y-%m-%d %H:%M:%S'), *a, flush=True)


# ── Сървърът ────────────────────────────────────────────────────────────────
class Server:
    def __init__(self, cfg):
        self.url, self.anon = cfg['url'], cfg['anon']
        self.auth = {'reader': cfg['reader'], 'key': cfg['key']}

    def call(self, action, **body):
        data = json.dumps({'action': action, **self.auth, **body}).encode()
        req = urllib.request.Request(self.url, data=data, method='POST', headers={
            'Content-Type': 'application/json', 'apikey': self.anon, 'Authorization': f'Bearer {self.anon}'})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
                return r.status, json.loads(r.read() or b'{}')
        except urllib.error.HTTPError as e:
            try: return e.code, json.loads(e.read() or b'{}')
            except ValueError: return e.code, {}
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            return 0, {'error': f'няма връзка: {e}'}


# ── Релето и звукът ─────────────────────────────────────────────────────────
class Relay:
    """print — само пише; gpio:<пин>[:low] — Raspberry Pi; shelly:<ip> — Shelly Gen2 в локалната мрежа."""

    def __init__(self, spec, seconds):
        self.seconds, self.kind = seconds, spec.split(':')[0]
        if self.kind == 'gpio':
            from gpiozero import OutputDevice
            parts = spec.split(':')
            self.dev = OutputDevice(int(parts[1]), active_high=not (len(parts) > 2 and parts[2] == 'low'), initial_value=False)
        elif self.kind == 'shelly':
            self.ip = spec.split(':', 1)[1]
        elif self.kind != 'print':
            raise SystemExit(f'непознато реле: {spec}')

    def pulse(self):
        if self.kind == 'gpio':
            self.dev.on(); threading.Timer(self.seconds, self.dev.off).start()
        elif self.kind == 'shelly':
            u = f'http://{self.ip}/rpc/Switch.Set?id=0&on=true&toggle_after={self.seconds}'
            try: urllib.request.urlopen(u, timeout=2).read()
            except OSError as e: log('Shelly не отговаря:', e); return False
        log(f'РЕЛЕ: отключено за {self.seconds} с')
        return True


class Buzzer:
    def __init__(self, spec):
        self.dev = None
        if spec and spec.startswith('gpio:'):
            from gpiozero import Buzzer as B
            self.dev = B(int(spec.split(':')[1]))

    def ok(self):
        if self.dev: self.dev.beep(0.08, 0.06, n=2, background=True)

    def no(self):
        if self.dev: self.dev.beep(0.5, 0.1, n=1, background=True)


# ── Скенерът ────────────────────────────────────────────────────────────────
def lines(spec):
    """Дава прочетените кодове един по един.
    stdin — скенер в режим „клавиатура“, пуснат в конзолата (или ръчно въвеждане за проба);
    serial:<порт> — скенер в режим USB-COM или RS-485 през адаптер;
    evdev:<устройство> — скенер-клавиатура без конзола (услуга), чете се директно."""
    kind, _, arg = spec.partition(':')
    if kind == 'stdin':
        for ln in sys.stdin:
            yield ln.strip()
    elif kind == 'serial':
        import serial
        port = serial.Serial(arg, 9600, timeout=1)
        buf = b''
        while True:
            buf += port.read(256).replace(b'#', b'\n')   # клавиатурата завършва кода с #
            while b'\r' in buf or b'\n' in buf:
                i = min(x for x in (buf.find(b'\r'), buf.find(b'\n')) if x >= 0)
                ln, buf = buf[:i], buf[i + 1:]
                if ln.strip(): yield ln.decode('ascii', 'ignore').strip()
    elif kind == 'evdev':
        from evdev import InputDevice, categorize, ecodes
        dev = InputDevice(arg); dev.grab()            # кодовете не отиват в друга програма
        keymap = {**{f'KEY_{c}': c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'},
                  'KEY_DOT': '.', 'KEY_MINUS': '-', 'KEY_SPACE': ' ',
                  **{f'KEY_KP{d}': d for d in '0123456789'}}   # клавиатура с цифри (кодът за вратата)
        shift, buf = False, ''
        for ev in dev.read_loop():
            if ev.type != ecodes.EV_KEY: continue
            k = categorize(ev)
            if k.keycode in ('KEY_LEFTSHIFT', 'KEY_RIGHTSHIFT'):
                shift = k.keystate != k.key_up; continue
            if k.keystate != k.key_down: continue
            # Enter или # (Shift+3) приключват реда — клавиатурите завършват кода с #.
            if k.keycode in ('KEY_ENTER', 'KEY_KPENTER') or (shift and k.keycode == 'KEY_3'):
                if buf: yield buf
                buf = ''
            elif k.keycode in keymap:
                c = keymap[k.keycode]
                buf += ('_' if c == '-' else c) if shift else c.lower() if c.isalpha() else c
    else:
        raise SystemExit(f'непознат вход: {spec}')


# ── Основният цикъл ─────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser(description='QR четец за вратата на „Здраве и Сила“')
    ap.add_argument('--config', default='/etc/zs-reader.json')
    cfg = json.load(open(ap.parse_args().config, encoding='utf-8'))

    srv = Server(cfg)
    relay = Relay(cfg.get('relay', 'print'), int(cfg.get('unlock_s', 3)))
    buzz = Buzzer(cfg.get('buzzer'))

    st, r = srv.call('ping')
    if st != 200: raise SystemExit(f'Сървърът не разпозна четеца ({st}): {r.get("error")}')
    log(f'Четец „{r.get("name")}“ ({r.get("reader")}), режим на вратата: {r.get("mode", {}).get("door")}')

    def pinger():
        while True:
            time.sleep(PING_EVERY)
            s, x = srv.call('ping')
            if s != 200: log('ping:', s, x.get('error'))
    threading.Thread(target=pinger, daemon=True).start()

    last, last_t = None, 0.0
    for code in lines(cfg.get('input', 'stdin')):
        now = time.monotonic()
        if not code or (code == last and now - last_t < SAME_CODE_S):
            continue
        last, last_t = code, now
        st, r = srv.call('scan', qr=code)
        who = r.get('qr', '?')
        if st == 200 and r.get('ok'):
            if r.get('repeat'):
                log(f'вече отворено за {who}'); continue
            if relay.pulse(): buzz.ok(); log(f'ОТКЛЮЧЕНО · {who}')
            else: buzz.no()
        else:
            buzz.no(); log(f'ОТКАЗ ({st}) · {r.get("error", "без отговор")}')


if __name__ == '__main__':
    try: main()
    except KeyboardInterrupt: pass
