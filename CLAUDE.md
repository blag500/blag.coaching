# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Облачна сесия: прочети първо `docs/HANDOFF.md`** (предаване от 22.10.2026, обед) — работи в клон `claude/…`, не в `main`.

## Commands

```bash
npm run dev        # Start Vite dev server (localhost:5173)
npm run build      # Production build → dist/
npm run preview    # Preview production build locally
npm test           # Run Playwright e2e tests (chromium + mobile chromium + iOS webkit)
```

Deploy by pushing to the main branch. The live host is **Vercel** — project `blag-coaching`,
with `blag-coaching.com`, `www.` and `blag-coaching.vercel.app` verified on it; `vercel.json`
holds the rewrites. A `netlify.toml` is still in the repo but the domain resolves to Vercel. Supabase Edge Functions are deployed separately via `supabase functions deploy send-push`.

## Architecture

**Stack:** React 18 + Vite, CSS Modules, Supabase (Postgres + Auth + Edge Functions), VitePWA (`injectManifest` strategy with a custom `src/sw.js`).

**Entry flow:** `main.jsx` → `App.jsx` wraps everything in `<AuthProvider>`. `AppShell` renders a single-page shell: Splash → Auth check → tab-based page switcher → `<BottomNav>`.

**Routing** is tab-based (no React Router). `activeTab` state in `AppShell` picks which page component renders. The bottom bar is `today` (the landing screen, Р25), `feed`, `nutrition`, `training`, `profile`; for a coach the first tab is `clients` instead and that is where he lands (Р27); everything else (`compliance`, `chat`, `explore`, `clients` for the coach, …) opens from the drawer. `tasks` and `budget` are out of the drawer and open only by address (`?tab=tasks`). The bot is a layer opened from the face in `AppHeader`, not a tab.

**Auth & profile** (`src/contexts/AuthContext.jsx`) — single context that holds `session`, `profile`, and every Supabase data-access function used across the app. Components import `useAuth()` to read data and call mutations. Clients have `role: 'client'`; coaches have `role: 'coach'`. The coach sees a `clients` tab (`CoachPanel`) instead of personal tracking tabs.

**Role split:**
- `role === 'coach'` → `CoachPanel` + `ClientDetail` (manage all clients, edit macros/targets, view charts)
- `role === 'client'` → `TodayDashboard`, `FeedPage`, `NutritionCards`, `Training`, `Profile`

**CSS design system** — `src/index.css` holds the tokens (132 of them);
`docs/DESIGN.md` explains what they mean and why. **Read `docs/DESIGN.md` before
touching anything visible.** The short version:

- Three themes on `<html data-theme>`: `glass` (the crystal one — the default), dark, `light`. Every colour
  token is redefined in all three — never give a colour its only definition inside one.
- `--bg: #0C0A06`, `--accent: #C8A05A` (antique gold), `--text: #F2E8CF` in the dark theme.
- `--font-heading: 'Oswald'` (Bebas Neue ships no Cyrillic); `--font-body` is the system
  face, not a webfont.
- Surfaces: `--panel-bg` for cards (no blur), `--glass-bg` + `--glass-blur` for chrome
  that genuinely overlaps content, `--panel-solid` for things floating over content.
- Colour, radius, easing and duration are never hardcoded. Five radii, four curves,
  four durations — the set is deliberate and closed.

**Data hooks** (`src/hooks/`): each wraps a Supabase query with local state. Hooks: `useFoodLog`, `useCustomFoods`, `useHabitsToday`, `useHabitHistory`, `useWeightLog`, `usePushNotifications`, `useUnread`, `usePullToRefresh`.

Fetched data is kept in memory while the app is open (`src/lib/kept.js`, `useKept`): a tab
that remounts shows what it showed last time while the new request travels. No disk; cleared
on sign-out; keys carry the user id and, for per-day data, the date (Р28).

**Charts:** SVG-only, no chart libraries. `WeightChart.jsx` uses cubic bezier `smoothPath()` and a `gradId` prop to avoid SVG gradient ID collisions when multiple chart instances exist in the DOM simultaneously.

**Push notifications:** `usePushNotifications` hook registers the browser for Web Push and stores the subscription in Supabase (`push_subscriptions` table). The `send-push` Deno Edge Function (VAPID via `web-push`) sends notifications when messages are sent.

**Blag Bot** (`supabase/functions/blag-bot`): answers questions over the person's
own logged data, and reads a sentence like "изядох 200 г извара" into draft food
rows the person confirms with one tap. `supabase/functions/bot-watch` is the
nightly pass (21:00 Sofia, pg_cron → `fire_bot_watch()`): it computes a handful
of rules and, when one fires, opens an unread chat with one observation. The
rules are computed in TypeScript — the model only puts a sentence around a
number it is given. `?dry=1` reports which rule would fire without calling the
model; `?dry=2` also returns the wording without writing anything.

**Scheduled-job secret**: `public.app_secrets` holds it, `reminder_url()` and
`bot_watch_url()` read it, and the three functions it guards (`send-reminders`,
`bot-watch`, `knowledge`) look it up in that table with their service-role
client. Nobody types it and nobody sees it — rotating is one statement with no
value in it:

```sql
update public.app_secrets
   set value = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
       updated_at = now()
 where name = 'reminder';
```

The `REMINDER_SECRET` env var stays as a fallback for a failed table read only.

**Bot spend**: every call to the model writes a row in `public.bot_usage`
(`kind`, model, token counts) — 'answer', 'extract', 'translate', 'watch',
'distill', 'title'. Nobody sees it but the service role; it prunes itself after
60 days. To read it:

```sql
select kind, count(*), sum(prompt_tokens) as in_, sum(completion_tokens) as out_
from public.bot_usage where created_at > now() - interval '7 days'
group by kind order by sum(total_tokens) desc;
```

Measured, not guessed: one question is ~4 900 tokens, almost all of it prompt
(the ДАННИ block, the knowledge chunks and the thread). The deliberate decision
is no per-day cap — watch the spend and add one when it starts to show.

**Bot knowledge** (`supabase/functions/knowledge` + `bot_knowledge`): the coach's
own notes, chunked by heading and embedded with Supabase's built-in `gte-small`
model — no external API, no per-token cost, and the text never leaves the
project. `blag-bot` embeds each question and pulls the four nearest chunks into
a ЗНАНИЕ section of the prompt. Scope decides reach: `private` (answers to the
coach only), `shared` (answers to his clients too), `client` (one person).
The bot retells in its own words rather than quoting — that rule is in the
system prompt, and numbers from the person's own log always beat the notes.
Fill it from an Obsidian vault with `node scripts/sync-knowledge.mjs <folder>
--scope private` (needs SUPABASE_URL, BOT_SECRET, OWNER_EMAIL); unchanged files
are skipped by content digest.

**Чийт Код** (`cheatcode/page.html` → `public/cheatcode/index.html`): отделна
страница, не част от приложението — конфигурируеми ястия за такеауей.
Източникът е тялото без обвивка; `node scripts/build-cheatcode.mjs` слага
doctype, head, `noindex` и пренаписва пътищата на снимките към `/cheatcode/`.
Снимките живеят направо в `public/cheatcode/` и не се копират — строителят
само проверява, че всяка поискана наистина е там, и пада с грешка, ако не е.
Страницата се редактира и гледа директно; артефактът в Claude вече не се ползва.
Тя е и отделно PWA (инсталира се като „Cheat Code“): манифест и иконки в
`public/cheatcode/`, а `sw.js` със scope `/cheatcode/` се **генерира** от
строителя с версия от съдържанието — не се пипа на ръка. Иконките са стъклената
верига, PNG от `cheatcode/brand/mail/glass.html`; знакът до името в
хедъра е `head-dark/light.png` от `build-splash.mjs`; iOS не
чете SVG за начален екран.
Стъклената верига (3D) е една рисунка в `public/cheatcode/glass-chain.js` с
three.js r128 от `public/cheatcode/vendor/` — ползват я CoKitchen жива, а
страницата само записана: сплашът е видео и хедърът — PNG (`node scripts/build-splash.mjs` →
`splash.mp4`, `head-*.png`), иконките и картинките на писмата/споделянето — PNG
(`node scripts/build-mail-art.mjs`). И двата рисуват със SwiftShader, без
видеокарта. „Как работи“ е `how.mp4` от `film.mjs --short`. Правилата — `cheatcode/brand/RULES.md`.
Пробата в блока (Р12): карта A6 `cheatcode/brand/poster/kod.html` („↑↑↓↓←→←→ B A
· Въведи кода“, QR → `/vhod/`, `node scripts/build-poster.mjs` → PDF) → `public/vhod/index.html`
(редактира се направо) → Чийт Код с `?ot=vhod`, който телефонът помни
(`cc_ot`): апартамент задължителен, бележката тръгва с „До вратата · …“.

**Инвестиции** (`/invest/`, `invest/index.html` → `src/invest/`): лично табло за
сметката в Trading 212 — втори вход на Vite, не таб в приложението. Същата сесия
(същия адрес), тема кристал, без service worker. Браузърът не говори с Trading
212: `supabase/functions/invest-sync` снима сметката всеки час (pg_cron
`invest-sync`, `:07`) и пише в `invest_snapshots`, `invest_dividends`,
`invest_transactions`, `invest_orders`; страницата чете само оттам. Реализираното
се смята от поръчките — сметката връща `realized: 0`. Движенията в лева (до 2026)
се превръщат по фиксирания курс. Три таба — Табло, Прогноза, План (`#forecast`,
`#plan`) — с долната лента на приложението: `NavBar` от `BottomNav.jsx` е
самата лента без SettingsContext, `BottomNav` е обвивката с табовете на
приложението. Прогнозата и планът делят допусканията (`useInvestSettings`,
localStorage); сметките са в `src/invest/projection.js`. Чете само собственикът от
`invest_owner` — не по роля. Ключът е в тайните на функциите (`T212_API_KEY`,
`T212_API_SECRET`), само за четене. Миграции `123_invest.sql`, `124_invest_orders.sql`.
Сигнали за микропокупка (146, `invest_dip_signals`): след всяка снимка `invest-sync`
гледа VUSA — всеки −2 % от 30-дневния връх (5 / 10 / 15 €) и −1,5 % за 24 часа (5 €)
пращат имейл през Resend; всяко ниво веднъж за даден връх. Нищо не се купува —
добавка към редовната вноска, не замяна.

**Табло** (`/tablo/`, `tablo/index.html` → `src/tablo/`): личното табло на
собственика — трети вход на Vite, без service worker, извън кеша на приложението.
**Собствен вид, не темите на приложението:** по образеца на Home Assistant
(31.10) — тъмно винаги, плочки, пръстени и ленти; една колона на телефона, две
от 720px, три от 1100px. Токените са в `src/plain.css` (общи с магазина) и
отгоре `src/tablo/tablo.css` (тъмните, само за таблото), не в `src/index.css`. Четири таба, всеки с една
работа: Сега (стъпката, „Чака теб“, „Чака решение“, четирите числа на бизнеса —
отметките са оттук), План (седмицата и идеите; отворено е само „В работа“), Одит
(предложенията и отвореното; поправеното е сгънато), Работа (токени, промени и
сесиите с Claude — за Claude, не за човека).
Данни: `tablo_items` (всичко, което се пише и отмята — `kind` го различава),
`tablo_daily` и `tablo_sessions` (пише ги `scripts/tablo-sync.mjs` от компютъра
през `supabase db query --linked`; задача „Blag Tablo Sync" на всеки час),
`tablo_business()` (броеве по дни за поръчки, логващи, грешки, бота),
`tablo_jobs` — „Върви на компютъра“: дългите задачи с пръстен и „Махни“
(`hidden_at`, 148). Пишат я `scripts/job-report.mjs` (видео) и
`scripts/disk-sizes.mjs <id> "<заглавие>" <папка>` (колко тежи всяка папка).
Пусни дълга задача през тях, за да се вижда от телефона. Чете само
`tablo_owner`. Claude допълва таблото след сесия през SQL — стъпката е една.
Миграция `134_tablo.sql`; решението — Р15.
Раздел **Пари** (`#money`, `Money.jsx`, 149): свободните пари, пистата до февруари, потокът
на заплатата и плъзгачите „ако купя“. Числата са само в `tablo_money` (един ред JSON, чете
собственикът); в repo-то няма суми. **От 08.12 се смята в Supabase**, без компютър: функцията
`tablo-money` всеки час на :12, пет минути след `invest-sync` (159). Входът е в `tablo_money_input`
(само service role): `vhod.json` (Булбанк, фиксираните, заплатата), `card.json` (извлечението с
търговците) и `rules.json` (графикът напред, видовете разходи) от `D:\blag-ai\pari` — качва ги
`python D:\blag-ai\pari\upload.py`, когато нещо се смени. `build.py` там остава само за сверка.

**Бележки** (`/belezhki/`, `belezhki/index.html` → `src/belezhki/`): личният
план на собственика — отделно от таблото, което е за работата (22.11). Шести вход
на Vite, вид и токени на таблото, своя иконка и манифест; `public/belezhki/sw.js` е
само за известията (нищо не кешира). Данни: `tablo_notes` (150), чете собственикът
от `tablo_owner`; областите са лични (Си, Тяло, Дом, Мотор, Пари, Учене, Друго).
Полето разбира време на български (`src/belezhki/when.js`: „утре в 9 …“ → напомняне).
Напомнянията: pg_cron всяка минута → `tablo-remind` (вика се само когато има дошло
време) → `tablo_push`, собствен абонамент — в `push_subscriptions` приложението трие
„другите“ абонаменти от същата услуга. `npm:web-push` е със заключена версия: без нея
новото качване не стартира (BOOT_ERROR). Когато в чата каже „запиши ми“ — ред в
`tablo_notes` с `by_claude = true`.
От 11.12 е табло за телефона: долна лента Табло · Агенда · „+“ · Всички · Опресни (`App.jsx`).
Таблото (`Dash.jsx`) — „Сега“ (закъсняло/следващо с броене), пръстени, седмицата напред, области,
темпо 14 дни; всяка плочка води в „Всички“, филтрирано. Агендата (`Agenda.jsx`) — по дни, с линия
„сега“. Числата са чисти функции в `stats.js`. Картата се плъзга: надясно „готово“, наляво „утре 9:00“;
всяко действие дава „Върни“. Тест: `tests/belezhki.spec.js` (снимките в `shots/belezhki-*`).
Областите: седемте вградени са в `src/belezhki/areas.js`; добавените („+ Нова“ при записване,
„Нагласи“ в таблото) са в `tablo_note_areas` (160) с id `c_…` — то е в `tablo_notes.area`. Без таблицата
се пазят в localStorage и се качват сами, щом я има.
От 11.12 вечер лентата е Табло · Агенда · Всички · „+“ · Рецепти · Пари („Опресни“ е кръгчето в
хедъра). **Пари** е `Money.jsx` от таблото, внесен както е. **Рецепти** (`Recipes.jsx`, `tablo_recipes`,
161): неговите, от Чийт Код и чуждите — „Какво да ядем?“ според часа, порции, които мерят съставките
и макросите (от `per100`, иначе `macros`), „За пазара“ и „Планирай“ пишат бележка, „Сготвих го“ брои.
„+“ е плаващ бутон над лентата (в рецептите — нова рецепта); лентата е пет равни таба. Всяка рецепта има „Рецепта · Къстъм“: вариантите са в `variants` (162). Снимката (в решетката, в „Какво да ядем?“ и в листа) се отваря на цял екран. Когато прати рецепта — ред в `tablo_recipes` (`source` own|other,
`author`), съставките с `per100`, ако макросите се знаят.
Видяното, но неправено е с `to_try = true` (164): раздел „За пробване“, извън предложенията; „Копирай в моите“ прави
негово копие и там се сменя снимката (`recipe-photos`, папката на собственика).

**Магазин „Здраве и Сила“** (`/shop/`, `shop/index.html` → `src/shop/`): онлайн
магазинът за добавки — четвърти вход на Vite, простата система (`src/plain.css`),
без акаунт, без service worker. Отделен е от стария магазин в приложението
(`catalog_products`, `orders`, 070) — не се смесват. Таблици (135): `shop_products`
(публичен каталог), `shop_supply` (цена на едро и пазарна — само собственикът),
`shop_delivery` (петте начина и цените им — сменят се с ред в базата),
`shop_orders` (пише ги само функцията). `supabase/functions/shop-checkout`: проверява
количката по цените в базата, пише поръчката и отваря Stripe Checkout; след
връщането пита Stripe дали е платено (без webhook). Ключът е
`STRIPE_SHOP_SECRET_KEY` и докато `SHOP_LIVE` не е `1`, се приема само `sk_test_`.
Асортиментът се генерира от `D:\blag-ai\shop\build_products.py` (каталозите на
доставчиците, снимките в `public/shop/img/`) → `136_shop_seed.sql`. Цените на едро
не са в repo-то (то е публично) — те са в `supply.sql` до скрипта и в базата.
**Вид (Р17):** знакът и гамата на здраве&сила — `shop/brand/RULES.md`;
токените в `src/shop/shop.css` върху простата система, знакът и сплашът в
`src/shop/Brand.jsx`. „За готвене“ (`pantry`, 138–139): храна от Promoto и
METRO с макросите на 100 г (`per100`) и грамаж (`net_g`); генерира се от
`D:\blag-ai\shop\pantry\build_pantry.py`, цените на едро — `supply-pantry.sql`
до него. Постовете — `node scripts/build-shop-art.mjs`.
**Началото (Р18):** промоциите на седмицата от `shop_deals` (140) с честен
таймер — касата прилага цената от базата; после видовете → `#/c/<вид>`
(`#/c/all` е всичко).
Подредбата следва проучването (трезорът, „Магазин — проучване на UX“): цели,
филтри с броя до всеки и в адреса (#/?goal=…), цена на доза (`servings`,
137), размерите на едно — една карта (`size_group`), дата на доставка
(`src/shop/delivery.js`, 15:00 е часът за тръгване), офисите на Еконт от
списък (`node scripts/shop-econt-offices.mjs` → `public/shop/econt-offices.json`).
Решението — Р16.
**Асортиментът на обекта (08.12, 157–158):** сайтът и обектът имат едно и също — продуктите от
бизнес плана, които ги нямаше, са добавени от `D:\blag-ai\shop\obekt\build_obekt.py` (цените на едро —
`supply-obekt.sql` до него). Нови видове: `drinks`, `fresh` (хладилна витрина), `gear`. Пресните са с таг
`store_only`: виждат се, но не влизат в количката (`storeOnly()` в `ui.jsx`); `shop-checkout` ги отказва,
`rotate_shop_deals()` ги прескача. Хедърът е челото на обекта (Р23) с „Влез с QR“ на всеки екран.
**Онлайн или в обекта (23.12, Р30):** `/shop/` пита при отваряне (`Place.jsx`, `place.js`). Онлайн е без
`store_only`; обектът показва всичко, без количка и без промоции. Помни се в `sessionStorage` (до затварянето
на таба); `?m=online|obekt` прескача въпроса, а линк към продукт, вид или каса не пита. От 23.12 и целият вид `drinks` е `store_only` (163).
**Вратата в магазина (06.12):** долната лента е Начало · Продукти · **Влез** · Количка · Меню —
„Влез“ (`#/vhod`) е по средата в лаймов кръг и показва `Door` от `src/vrata/App.jsx` (същият вход
като `/vrata/`, който остава за стикера на вратата). Съобщенията най-горе на началото са редове
в `shop_notices` (154): `title`, `body`, `tone` info|warn|good, срок — без код.

**Вратата** (`/vrata/`, `vrata/index.html` → `src/vrata/`): входът на магазина
„Здраве и Сила“ — седми вход на Vite, без service worker, без supabase-js (POST-ове
към `zs-access`). Телефон → SMS код веднъж → таен ключ в браузъра → личният QR (Р21, 152):
всеки номер има `qr_id` от базата, QR-ът е `ZS1.<qr_id>.<30-сек. прозорец>.<HMAC>` и се
сменя на 30 с (`src/vrata/qr.js` = `qrMac()` във функцията). Един прозорец отваря веднъж,
един номер — един активен телефон. Четците са редове в `zs_readers` (153): id + таен ключ;
четецът праща `scan` и `ping` (на минута) с тях. **`/chetec/`** (`chetec/index.html` →
`src/chetec/`, осми вход) е тестовата платформа на мястото на четеца: камера + `jsqr`,
„Заключено/Отключено/Отказ“, звук, последните прочитания, QR на ръка. Сдвоява се сама
(`pair`) само докато `ZS_DOOR = sim` — тестов четец не отваря истинска врата; истинският
се добавя от собственика с ред в `zs_readers`.
Таблици `zs_customers`, `zs_otp`, `zs_devices`, `zs_entries`, `zs_readers` (151–153) — пише само
функцията, чете собственикът; кодовете и ключовете са SHA-256. Режимите са тайни
на функцията: `ZS_SMS` = test (кодът се връща в отговора) | twilio
(`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`) | email (кодът през Resend, 155 — само докато Twilio е пробен: потвърждава имейла, не телефона); `ZS_DOOR` = sim | shelly
(`SHELLY_SERVER`, `SHELLY_AUTH_KEY`, `SHELLY_DEVICE_ID` — непроверено с устройство).
Предпазители: 3 кода/15 мин. на номер, 10/час от място, `ZS_SMS_DAILY_CAP` (100) на ден.
**Истинският четец** е `hardware/chetec-pi/chetec.py` (Raspberry Pi + QR скенер + реле, README до него):
същото като `/chetec/`, но на място; с `ZS_DOOR = local` сървърът само казва „ok“ и релето е на устройството.

**Обектът в 3D** (`/obekt/`): моделът на магазина (three.js), лично за собственика, с парола.
Repo-то е публично, а моделът показва подредбата и къде камерите не виждат, затова в
`public/obekt/index.html` е само шифърът (AES-GCM, ключ от паролата през PBKDF2) и формата за паролата;
телефонът помни ключа. Източникът е извън repo-то (`D:\blag-ai\studentski\razpredelenie\3d\oborudvane-3d.html`
+ `produkti.jpg`), паролата — в `D:\blag-ai\obekt\parola.txt`. След промяна в модела:
`node scripts/build-obekt.mjs`, после commit. Не се отваря по http — шифърът иска https.
**Демото** (`/obekt-demo/`, 10.12) е отворено, за външни фирми: без слоя с камерите, без
доставчиците и цените в кода, `noindex`. Генерира се, не се пипа на ръка:
`python D:\blag-ai\obekt\make_demo.py <oborudvane-3d.html> public/obekt-demo/index.html`.

**Библиотека** (`/biblioteka/`, `biblioteka/index.html` → `src/biblioteka/`): всички
страници на сайта на едно място — девети вход на Vite, простата система, без service
worker. Всяка карта: отвори, нов таб, QR (за отваряне на друго устройство), проверка дали
отговаря; при вратата — режимът на `zs-access` (само `status`). Списъкът е в
`src/biblioteka/pages.js`: **нова страница се дописва там**, иначе я няма в библиотеката.
Без лични линкове (банка, СИС) — repo-то е публично.

**Светът „Благ“** (`/svyat/`, `svyat/index.html` → `src/svyat/`): 3D витрина —
пети вход на Vite, без service worker (`globIgnores` пази `assets/Scene-*` и
`assets/svyat-*` извън кеша на приложението). Собствен вид (`src/svyat/svyat.css`),
не темите на приложението. React Three Fiber + drei + postprocessing се теглят
само в `Scene.jsx` (lazy); без WebGL, с `?lite=1` или при бавни кадри — лек
изглед със същия текст (`Sections.jsx`). Неонът е 3D тръби от SVG в
`public/svyat/neon/` (източник `D:\blag-ai\metro-city\neon\tubes.js`);
паленето и примигването са в `neon.js`, звукът — синтезиран в `sound.js`.
Скокът по спирки е по номер (`nav.js`, `STOPS`), а `#адресът` се прибира в
`main.jsx` преди React — иначе браузърът сам скача в слоя с текста. Картата
„Пиши ми“ → `svyat-contact` → `svyat_messages` (145). Решението — Р20.
При влизане излиза „Избери проект“ (`Picker.jsx`, 30.10): Blag → залата, Чийт Код →
`/cheatcode/`, магазинът → улицата, „Твоят проект?“ → картата. Esc, скрол надолу или
„Към целия свят“ го махат; BLAG горе го връща; адрес със спирка (`#zala`) го прескача.
Спирките (`STOPS`): начало и залата (`Gym.jsx`, вляво на x = −30, 12 × 21,5 м) →
улицата с неона → вратата → картата.

**Залата** е отворена калифорнийска зала от 70-те в кехлибарена сепия, по снимките на Николай (Р20, 28–29.10):
- `Grade` в `Scene.jsx` държи Sepia, кехлибара (`AMBER`), наситеността и контраста; тонът се връща към улицата;
- огледалата по лявата стена, станциите на гумени настилки (`Mat`); на изправен телефон ъгълът в залата е 64°;
- бетонът и мазилката са CC0 от Poly Haven в `public/svyat/tex/`;
- плакатите са от `public/posing-lib/`;
- уредите са готови модели от Sketchfab, CC BY, с надпис в контакта: „Weight Room Set 1–3“ от Tytan (стойка, дъмбели, щанга на пода) и Flat/Incline Bench от Sousinho (лежанките, регулируемите пейки; щангата на живата лежанка е нашата, `skip`) в `public/svyat/models/`, свити с gltf-transform; `Model` в `Gym.jsx` ги потъмнява (`dim`). TripoSR (снимка → модел) е пробван на 29.10 и не стига за уреди с дупки и тънки части;
- лампите са светещи повърхности без светлина, а Bloom ги размива — нова светлина оскъпява всеки пиксел и на улицата;
- `lite-gym.webp` се прави наново при всяка промяна на залата: кадър без текста, 720×900.

Денят тече със скрола (`Atmosphere.jsx`, `nightAt`): небе, мъгла, слънце и луна; неонът се пали при отместване > 0.4.
Скокът при отваряне се повтаря в `useFrame`, докато drei го прочете — слушателят
му се закача със закъснение. Цел за докосване: прозрачна, не `visible={false}`
(скрит обект не получава събития).

**Service Worker** (`src/sw.js`): Workbox precache + cache strategies for fonts (CacheFirst) and Open Food Facts API (NetworkFirst). Handles `push` and `notificationclick` events.

## Testing

Tests run against a **mocked Supabase** — `tests/harness.js` seeds a fake session into
`localStorage` and intercepts every request to `*.supabase.co`, answering from in-memory
tables. Nothing touches the production database, and no account is needed to reach the
screens behind the auth wall.

```bash
npm test                                      # the smoke suite, all three projects
npx playwright test shots --project=mobile    # screenshots of every tab × every theme → shots/
```

`tests/shots.spec.js` is not an assertion suite — it is a way to *look* at the app. Run it
after any change to colour, motion, or glass and read the PNGs in `shots/`.

The `ios` project needs a one-time `npx playwright install webkit`.

In a Claude Code cloud session `.claude/hooks/session-start.sh` prepares this on
start: `npm install`, a `.env.local` with the project URL and a fake key (the
harness answers every Supabase request, so tests need only the URL), and
`PW_CHROMIUM_PATH` pointing Playwright at the Chromium in `/opt/pw-browsers`.
There is no WebKit there — run `--project=chromium --project=mobile`.

The bot's pure functions have their own checks, run separately from Playwright:

```bash
npx deno run --allow-read supabase/functions/blag-bot/checks.ts
```

They cover the three things that can break silently — the sieve that decides
whether a sentence is a food entry, the JSON reader for the extracted rows, and
the source filter that drops sections the bot did not actually see. The
functions are cut out of `index.ts` at run time, so the checks always test what
is deployed.

## Database

Migrations live in `supabase/migrations/` — run them in order in the Supabase SQL Editor. All tables use Row-Level Security. The `get_my_role()` and `get_coach_id()` functions are `security definer` to avoid RLS recursion.

Key tables: `profiles`, `food_logs`, `habit_completions`, `weight_logs`, `exercise_logs`, `messages`, `shopping_lists`, `shopping_items`, `efficient_products`, `push_subscriptions`.

To promote a user to coach:
```sql
update public.profiles set role = 'coach' where email = 'email@example.com';
```

## Решенията

`docs/DECISIONS.md` пази **защо**, не какво. Отхвърлените варианти и причината,
с която са отхвърлени.

**Прочети го, преди да предложиш име, знак, ценообразуване или инструмент.**
Повечето от тях вече са били обсъждани и отхвърлени с довод; без този файл
същото предложение се връща след месец, с пълна убеденост.

Дописва се, когато решение се вземе или се **обърне**. Обърнатото не се трие —
дописва се с датата и причината.

Трите места не се дублират: `DECISIONS.md` е защо, трезорът е разказът по
сесии, а правилата за употреба стоят при артефакта — `docs/DESIGN.md`,
`cheatcode/brand/RULES.md`.

## Thinking discipline

1. **Check the request first.** In one or two lines, say what is being asked and
   flag any premise that looks wrong or missing. If a premise is wrong, say so and
   solve the corrected problem, or ask one specific question. An ambiguous "this
   page" with a screenshot is checked against the screenshot before any code is
   written — on 2026-09-29 a Cheat Code change went into the app instead, and was
   reverted.
2. **Finish one approach before switching.** Change course only when blocked by an
   obstacle you can name in one line.
3. **Settled means checked against something outside your head** — a test, a run,
   a render, the source. A conclusion that was only thought through is not settled.
   Once it is, move on; re-reading it to see if it still feels right is not a check.
4. **Doubt does not reopen a settled answer — it sends you looking for a reason.**
   Reopen only on a concrete one you can state in a line: a failing check, a
   contradicting fact, a specific error, a counterexample. If the search finds
   none, keep the answer and continue.
5. **Do not revise just to agree.** Pushback without new evidence gets the
   conclusion restated with its one-line justification and a question for the
   fact behind the disagreement.
6. **New evidence reopens the case at once.** Say exactly what changed your mind.
7. **Verify outside, not by rethinking.** When a real check exists — tests, a
   build, Playwright, the file itself — run it and let it decide.
8. **Do not perform caution.** State residual uncertainty once, and only if it
   would change what the user should do.
9. **Corrections.** In conversation, correct an earlier statement only when it
   would change the user's code, conclusions or decisions. In anything that goes
   into the repo, fix it and leave a trace in the commit message — a silent edit
   surprises the next person.

## За компютъра

`docs/ZA-KOMPYUTARA.md` — нещата, които облачната сесия от телефона не може да
свърши (печат, проверки на iPhone, трезорът, локални инструменти). В локална
сесия, на „какво имаме да свършим", се отговаря оттам; свършеното се зачерква.

## Obsidian log

Every finished task gets a note in the Obsidian vault — what was wrong, what
changed, what was verified, and where it lives (branch, deployed or not). One
note per session, named `YYYY-MM-DD <short title>.md`, in Bulgarian.

The vault is a git repo of its own — `blag500/blag-vault`, private, since
2026-09-26. That is what carries the notes to the phone.

- Local sessions: write it straight into the vault at `D:\obsidian\blag`, then
  commit and push there. `git pull --rebase` first.
- Cloud sessions can't reach the vault: write it to `docs/obsidian/` in this
  repo and commit it with the work. The next local session copies it into the
  vault and pushes — one `cp`, then a commit.

## Component conventions

- Each component lives in its own folder with a matching `.module.css` file
- Pages receive an `onBack` prop when shown as a sub-page (e.g. `<EfficientProducts onBack={...} />`)
- Use the flex column + spacer pattern for pages where an input must pin to the bottom: `page {flex-direction: column}` → `listBody {flex: 1}` → `spacer {flex: 1}` → input at natural flow position. Do **not** use `position: sticky` for this — it fails when page content is shorter than the viewport.
- SVG gradient IDs must be unique per component instance; pass a `gradId` prop when a chart component may appear more than once on screen.
- All UI text is in Bulgarian (`bg-BG` locale).
