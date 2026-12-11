/* Приложението, пуснато без база.
 *
 * Всеки екран зад входа искаше сесия и данни, което значеше, че единственото
 * място, което тестовете и една проверка с очи можеха да стигнат, беше
 * лендингът. Оттам идваше и старият смоук набор: писан срещу приложение с
 * четири раздела на английски, което вече не съществува, и червен от толкова
 * време, че никой не го гледаше.
 *
 * Тук сесията се подава наготово в localStorage, а всяка заявка към Supabase
 * се посреща от таблиците по-долу. Нищо не излиза към мрежата и нищо не се
 * пише в продукционната база — приложението обаче не знае разликата: получава
 * същите форми, които PostgREST би върнал.
 */

export const PROJECT_REF = 'eiltoadzaqbuqdilsfpi'
export const USER_ID     = '00000000-0000-4000-8000-000000000001'
export const COACH_ID    = '00000000-0000-4000-8000-000000000002'

/** Картинка 2×2, която хранилището връща за всеки обект. */
export const TEST_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg=='

/** Днес, като PostgREST би го върнал. */
export function today(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate() - offset)
  /* Местната дата, както я смята приложението (src/utils/date.js). С UTC
     макетът и приложението се разминаваха между полунощ и два — „днес“ в
     данните беше вчера на екрана и двайсет теста падаха само в този час. */
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const PROFILE = {
  id: USER_ID,
  email: 'test@blag.local',
  name: 'Тест Клиент',
  role: 'client',
  plan: 'pro',
  onboarding_done: true,
  coach_id: COACH_ID,
  calories: 2400, protein: 180, carbs: 250, fat: 70,
  target_weight: 82,
  goal: 'cut',
  avatar_url: null,
  username: 'test',
  dashboard_cards: null,
  water_target: 8,
  /* План с два блока: един за вдигане и един за почивка/кардио. Вторият е
     тук нарочно — той е единственият, който досега не можеше да се отбележи,
     и без него тестът не вижда точно това, което е поправено. */
  training_plan: [
    {
      id: '0', label: 'Upper A', isRest: false,
      groups: ['upper'], muscles: [],
      exercises: [
        { id: '0-0', name: 'Лежанка', sets: '4', reps: '6–8' },
        { id: '0-1', name: 'Гребане', sets: '3', reps: '8–10' },
      ],
    },
    {
      id: '1', label: 'Почивка / Кардио', isRest: true,
      groups: [], muscles: [],
      exercises: [
        { id: '1-0', name: 'Кардио по избор', sets: '1', reps: '30–45 мин' },
        { id: '1-1', name: 'Подвижност',      sets: '1', reps: '15 мин'    },
      ],
    },
  ],
  habits: [
    { id: 'water',    emoji: '💧',  label: 'Вода 3л'       },
    { id: 'protein',  emoji: '🥩',  label: 'Протеин'       },
    { id: 'training', emoji: '🏋️', label: 'Тренировка'    },
    { id: 'sleep',    emoji: '😴',  label: 'Сън 7ч'        },
    { id: 'steps',    emoji: '👟',  label: '10 000 крачки' },
    { id: 'nosugar',  emoji: '🚫',  label: 'Без захар'     },
  ],
}

/* Един ден с живот в него: част от навиците отметнати, част от водата налята,
   храна в дневника. Празният ден показва празни състояния и не казва нищо за
   това как изглеждат лентите, броячите и цветовете. */
export const TABLES = {
  profiles: [PROFILE],
  habit_completions: [
    { id: 1, user_id: USER_ID, habit_id: 'water',    date: today(), completed: true },
    { id: 2, user_id: USER_ID, habit_id: 'protein',  date: today(), completed: true },
    { id: 3, user_id: USER_ID, habit_id: 'training', date: today(), completed: true },
    { id: 4, user_id: USER_ID, habit_id: 'sleep',    date: today(), completed: true },
  ],
  // Колоната е log_date, не date — hook-ът филтрира по нея.
  water_logs: [{ id: 1, user_id: USER_ID, log_date: today(), glasses: 5 }],
  food_logs: [
    { id: 'f1', user_id: USER_ID, date: today(), name: 'Овесени ядки', grams: 80,  kcal: 304, protein: 10.6, carbs: 52, fat: 5.4, meal_type: 'breakfast', estimated: null },
    { id: 'f2', user_id: USER_ID, date: today(), name: 'Пилешко филе', grams: 250, kcal: 412, protein: 77.5, carbs: 0,  fat: 9,   meal_type: 'lunch',     estimated: null },
    { id: 'f3', user_id: USER_ID, date: today(), name: 'Ориз варен',   grams: 300, kcal: 390, protein: 8.1,  carbs: 84, fat: 0.9, meal_type: 'lunch',     estimated: null },
    { id: 'f4', user_id: USER_ID, date: today(), name: 'Извара',       grams: 200, kcal: 196, protein: 24,   carbs: 7.2, fat: 8,  meal_type: 'snack',     estimated: true },
  ],
  weight_logs: Array.from({ length: 10 }, (_, i) => ({
    id: `w${i}`, user_id: USER_ID, date: today(27 - i * 3),
    kg: Math.round((88 - i * 0.45) * 10) / 10,
  })),
  supplements: [
    { id: 's1', user_id: USER_ID, name: 'Креатин',   dose: '5 г',     sort: 0 },
    { id: 's2', user_id: USER_ID, name: 'Витамин D', dose: '4000 IU', sort: 1 },
    { id: 's3', user_id: USER_ID, name: 'Омега 3',   dose: '2 капс.', sort: 2 },
  ],
  /* Приети през последните дни — за да има какво да рисува календарът.
     Креатинът се пие всеки ден, витаминът през ден, омегата рядко. */
  supplement_logs: [
    ...[0, 1, 2, 3, 4, 5, 6].map((d, i) => ({ id: `sl-c${i}`, user_id: USER_ID, supplement_id: 's1', date: today(d) })),
    ...[0, 2, 4, 6].map((d, i)          => ({ id: `sl-d${i}`, user_id: USER_ID, supplement_id: 's2', date: today(d) })),
    ...[1, 5].map((d, i)                => ({ id: `sl-o${i}`, user_id: USER_ID, supplement_id: 's3', date: today(d) })),
  ],
  /* Колоната е date. Сериите се групират по нея; ред без нея прави сесия с
     date: undefined и списъкът пада при подреждането. */
  exercise_logs: [
    { id: 'e1', user_id: USER_ID, date: today(1), exercise_name: 'Лежанка', weight: 100, reps: 8, sets: 1, set_index: 0, replaces: null, notes: null },
    { id: 'e2', user_id: USER_ID, date: today(1), exercise_name: 'Гребане', weight: 80,  reps: 10, sets: 1, set_index: 0, replaces: null, notes: null },
    { id: 'e3', user_id: USER_ID, date: today(3), exercise_name: 'Лежанка с щанга', weight: 95, reps: 8, sets: 1, set_index: 0, replaces: null, notes: null },
  ],
  workout_completions: [
    { id: 'wc1', user_id: USER_ID, completed_date: today(1), block_label: 'Upper A' },
  ],
  sleep_logs: [{ id: 'sl1', user_id: USER_ID, date: today(), hours: 7.5, quality: 4 }],

  /* Два реда разговор с треньора: нишката трябва да има какво да нарисува,
     иначе тестът ѝ минава и над счупен изглед. */
  messages: [
    { id: 'm1', from_user_id: COACH_ID, to_user_id: USER_ID, content: 'Как върви седмицата?',
      photo_url: null, read_at: new Date().toISOString(), created_at: new Date(Date.now() - 7200e3).toISOString() },
    { id: 'm2', from_user_id: USER_ID, to_user_id: COACH_ID, content: 'Всичко е вписано.',
      photo_url: null, read_at: new Date().toISOString(), created_at: new Date(Date.now() - 3600e3).toISOString() },
  ],

  /* Адресникът: един приет приятел, една покана към мен, една моя покана без
     отговор. Трите състояния наведнъж, защото празният списък не казва нищо
     за това как изглежда редът с двата бутона. */
  /* Пост от друг човек — за да има чие лице да се отвори от фийда. */
  posts: [
    { id: 'p1', user_id: 'u-ivan', body: 'Първа тренировка от седмицата.', photo_url: null,
      created_at: new Date().toISOString(), kind: 'post', meta: null, post_likes: [], post_comments: [] },
    /* Дълъг пост — иначе свиването до пет реда и „още" не се виждат на нито
       една снимка и всяка промяна по тях минава невидяна. */
    { id: 'p2', user_id: 'u-coach',
      body: 'Няколко думи за седмицата, защото ме питат едно и също.' + String.fromCharCode(10, 10) +
            'Обемът се вдига само когато възстановяването го носи — ако спиш по пет часа и се влачиш, добавен сет няма да те направи по-силен, а само по-уморен. Гледайте съня и стъпките преди да гледате килограмите на лоста. Храненето го оставяме както е, без промени до неделя; който има въпрос по макросите, да пише лично, а не тук.',
      photo_url: null, created_at: new Date(Date.now() - 3600e3).toISOString(),
      kind: 'post', meta: null, post_likes: [], post_comments: [] },
    /* Пост със снимка и постижение — снимката стига до ръбовете на екрана, а
       постижението е единствената карта в потока; без тях двете разлики не
       се виждат на нито една снимка. */
    { id: 'p3', user_id: 'u-ivan', body: 'Днешната закуска.', photo_url: '/cheatcode/gris-banan.jpg',
      created_at: new Date(Date.now() - 2 * 3600e3).toISOString(),
      kind: 'post', meta: null, post_likes: [], post_comments: [] },
    { id: 'p4', user_id: 'u-ivan', body: null, photo_url: null,
      created_at: new Date(Date.now() - 3 * 3600e3).toISOString(),
      kind: 'streak', meta: { days: 14 }, post_likes: [], post_comments: [] },
  ],
  friendships: [
    { id: 'fr1', requester_id: USER_ID, addressee_id: 'u-ivan',  status: 'accepted', created_at: new Date().toISOString() },
    { id: 'fr2', requester_id: 'u-mara', addressee_id: USER_ID,  status: 'pending',  created_at: new Date().toISOString() },
    { id: 'fr3', requester_id: USER_ID, addressee_id: 'u-petar', status: 'pending',  created_at: new Date().toISOString() },
  ],
  follows: [
    { follower_id: USER_ID, followee_id: 'u-coach', created_at: new Date().toISOString() },
  ],
  /* Заготовки — две за гърди и една без папка, за да се види и подредбата,
     и подреждането по мускулна група в молива. */
  /* Задачи с час — за времевата линия. Една се застъпва с друга,
     за да се види деленето по ширина. */
  tasks: [
    { id: 't1', user_id: USER_ID, text: 'Обаждане на клиент', done: false, priority: 2, category: 'general', due_date: today(), start_time: '09:00:00', duration_min: 60, created_at: new Date().toISOString() },
    { id: 't2', user_id: USER_ID, text: 'Пазар', done: false, priority: 1, category: 'general', due_date: today(), start_time: '09:30:00', duration_min: 45, created_at: new Date().toISOString() },
    { id: 't3', user_id: USER_ID, text: 'Напиши пост', done: true, priority: 1, category: 'general', due_date: today(), start_time: '13:00:00', duration_min: 30, created_at: new Date().toISOString() },
    { id: 't4', user_id: USER_ID, text: 'Без час — стои само в списъка', done: false, priority: 1, category: 'general', due_date: null, start_time: null, duration_min: null, created_at: new Date().toISOString() },
  ],
  /* Същото движение, писано по два начина — точно случаят, заради който
     съществува обединяването. */
  /* Научено за човека. Свободен текст, разделен на редове — приложението го
     показва на страницата на бота и всеки ред може да се махне. */
  bot_profile: [{
    user_id: USER_ID,
    /* Осем реда, колкото свиването наистина връща: при три списъкът не
       прелива и смачкването на разговорите не се вижда. */
    learned: 'не яде риба\nтренира сутрин\nне иска готвене над 15 минути\nпие кафе преди тренировка\nне понася млечни вечер\nготви в неделя за седмицата\nспи под седем часа в делник\nпредпочита пилешко пред риба',
    events_seen: 4,
    messages_seen: 8,
  }],
  /* Разговор, който ботът е отворил сам през нощта, и чака непрочетен. */
  bot_chats: [{
    id: 'w1',
    user_id: USER_ID,
    title: 'Три пъти в четвъртък',
    kind: 'watch',
    unread: true,
    updated_at: new Date(Date.now() - 3 * 3600e3).toISOString(),
  }],
  bot_messages: [{
    id: 'wm1',
    user_id: USER_ID,
    chat_id: 'w1',
    role: 'bot',
    content: 'Пропуснал си тренировката в четвъртък три пъти подред, а в другите дни тренираш. Пробвай да я преместиш в сряда вечер.',
  }],
  exercise_aliases: [],
  /* Две рецепти: една моя със стъпки (четецът има какво да листва) и една
     споделена от треньора, без стъпки — само макроси. */
  recipes: [
    { id: 'rc1', user_id: USER_ID, name: 'Благо кремче', photo_url: null, servings: 1, total_grams: 120, is_shared: false,
      prep_min: 7, category: 'breakfast', created_at: new Date().toISOString(),
      ingredients: [
        { name: 'Овесени трици', grams: 100, per100g: { kcal: 246, protein: 17, carbs: 66, fat: 7 } },
        { name: 'Какао', grams: 20, per100g: { kcal: 228, protein: 20, carbs: 58, fat: 14 } },
      ],
      steps: [
        { text: 'Слагаш 500 мл вода да заври в тенджера.', photo_url: null, bonus: false },
        { text: 'Смесваш сухите съставки.', photo_url: null, bonus: false },
        { text: 'Смесваш протеин и вода 1:1 за глазурата.', photo_url: null, bonus: true },
      ] },
    { id: 'rc2', user_id: COACH_ID, name: 'Пилешко с ориз', photo_url: null, servings: 2, total_grams: 600, is_shared: true,
      prep_min: 25, category: 'post', created_at: new Date(Date.now() - 86400e3).toISOString(),
      ingredients: [
        { name: 'Пилешко филе', grams: 300, per100g: { kcal: 165, protein: 31, carbs: 0, fat: 3.6 } },
        { name: 'Ориз варен', grams: 300, per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 } },
      ],
      steps: [] },
  ],
  exercise_library: [
    { id: 'el1', user_id: USER_ID, name: 'Дъмбели на наклон', folder: 'Заместители за гърди', scheme: '3 × 8–10', muscle: 'chest', created_at: new Date().toISOString() },
    { id: 'el2', user_id: USER_ID, name: 'Кросовер', folder: 'Заместители за гърди', scheme: '3 × 12', muscle: 'chest', created_at: new Date().toISOString() },
    { id: 'el3', user_id: USER_ID, name: 'Лицева опора', folder: null, scheme: null, muscle: null, created_at: new Date().toISOString() },
  ],
  feed_authors: [
    { id: 'u-ivan',  name: 'Иван Петров',  username: 'ivan',  avatar_url: null, role: 'client', bio: null },
    { id: 'u-mara',  name: 'Мара Илиева',  username: 'mara',  avatar_url: null, role: 'client', bio: null },
    { id: 'u-petar', name: 'Петър Георгиев', username: 'pesho', avatar_url: null, role: 'client', bio: null },
    { id: 'u-coach', name: 'Николай Благьов', username: 'blag', avatar_url: null, role: 'coach',  bio: null },
  ],
}

const RPC = {
  get_coach_id: COACH_ID,
  email_status: 'confirmed',
  food_history: [],
  get_all_coaches: [],
  is_invest_owner: true,
  is_tablo_owner: true,
  tablo_business: null,
}

const CORS = {
  'access-control-allow-origin':   '*',
  'access-control-allow-headers':  '*',
  'access-control-allow-methods':  '*',
  'access-control-expose-headers': 'content-range',
}

function json(route, body, status = 200) {
  return route.fulfill({
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/* Филтрите на PostgREST, колкото трябват тук: `col=eq.value`.
   Ред без нито един разпознат филтър се смята за незасегнат — по-добре
   заявка, която не изтрива нищо, отколкото такава, която изтрива всичко. */
function matchesFilters(row, url) {
  const params = new URL(url).searchParams
  let seen = 0
  for (const [col, raw] of params.entries()) {
    if (col === 'select' || col === 'order' || col === 'limit' || col === 'offset') continue
    if (!String(raw).startsWith('eq.')) continue
    seen++
    if (String(row[col]) !== String(raw).slice(3)) return false
  }
  return seen > 0
}

/** single() и maybeSingle() искат обект, не масив — казват го в Accept. */
function wantsSingle(req) {
  return (req.headers()['accept'] || '').includes('pgrst.object')
}

/**
 * Слага сесия и посреща всичко към Supabase.
 *
 * Вика се ПРЕДИ page.goto — заявките тръгват от първия кадър.
 */
export async function signIn(page, { theme = 'dark', profile = {}, lang = 'bg', tables: seed = {}, rpc: rpcSeed = {} } = {}) {
  const merged = { ...PROFILE, ...profile }
  /* `seed` подменя цели таблици за един тест. Подменя, не добавя: тест, който
     иска празен ден, не може да го получи, ако общите редове останат отдолу. */
  /* Допълнителни профили (клиентите на треньор) идват след влезлия човек:
     четенето на собствения профил взима първия ред. */
  const tables = { ...TABLES, ...seed, profiles: [merged, ...(seed.profiles ?? [])] }
  /* `rpc` подменя отговора на отделни функции за един тест — например
     собственик на Чийт Код, без всички останали треньорски тестове да виждат
     секцията с поръчките. */
  const rpcMap = { ...RPC, ...rpcSeed }

  await page.addInitScript(
    ({ ref, user, th, lg }) => {
      const session = {
        access_token: 'test-token',
        token_type: 'bearer',
        expires_in: 3600,
        // Далеч в бъдещето: клиентът иначе решава, че сесията е изтекла, и
        // тръгва да я подновява още преди първото рисуване.
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365,
        refresh_token: 'test-refresh',
        user: {
          id: user, aud: 'authenticated', role: 'authenticated',
          email: 'test@blag.local', app_metadata: {}, user_metadata: {},
          created_at: new Date().toISOString(),
        },
      }
      localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify(session))
      localStorage.setItem('blag_theme', th)
      localStorage.setItem('blag_lang', lg)
      // Поздравът и подсказката за известия стоят пред екрана и го крият.
      localStorage.setItem('blag_welcome_seen', '1')
      // Ключът е този, който NotificationPrompt чете — иначе листът застава
      // пред целия екран и всяка снимка е негова.
      localStorage.setItem('notif_prompt_last_shown', String(Date.now()))
    },
    { ref: PROJECT_REF, user: merged.id, th: theme, lg: lang },
  )

  await page.route('**/*.supabase.co/**', route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS, body: '' })
    }

    const path = new URL(req.url()).pathname

    // ── вход ──
    if (path.includes('/auth/v1/')) {
      if (path.endsWith('/user')) return json(route, { id: merged.id, email: merged.email })
      return json(route, {})
    }

    // ── функции ──
    const rpc = path.match(/\/rest\/v1\/rpc\/([a-z_]+)$/)
    if (rpc) return json(route, rpcMap[rpc[1]] ?? null)

    /* Крайните функции. Ботът минава през Groq, който тук го няма — затова
       отговорът е измислен, но по формата на истинския: изречение, което казва
       какво е изядено, се връща с разчетени редове, а всичко останало — само с
       текст. Така се проверява какво прави приложението с двата случая. */
    const fn = path.match(/\/functions\/v1\/([a-z-]+)$/)?.[1]
    if (fn) {
      if (fn !== 'blag-bot') return json(route, {})
      let asked = ''
      try { asked = String(JSON.parse(req.postData() || '{}').question || '') } catch { /* празно */ }
      if (/изядох|хапнах|изпих|впиши/.test(asked)) {
        const items = [{
          name: 'извара 2%', grams: 200, kcal: 180,
          protein: 28, carbs: 8, fat: 4, meal: 'breakfast', approx: false,
        }]
        return json(route, {
          reply: 'Разчетох извара 2% — 180 ккал, П28 В8 М4. Да го впиша ли?',
          draft: { items, totals: { kcal: 180, protein: 28, carbs: 8, fat: 4 } },
        })
      }
      /* Източниците идват отделно от текста: сървърът отрязва реда „ИЗТОЧНИК"
         от отговора и проверява всяко име срещу данните, които наистина е
         виждал. */
      return json(route, {
        reply: 'Днес си на 1 200 ккал от 2 400.',
        sources: ['днес', 'цели'],
      })
    }

    /* ── хранилище ──
       Качването се потвърждава; временните линкове сочат обратно тук, а
       четенето на обект връща една и съща малка картинка. Така частна кофа
       (позингът) минава целия път: качване → подпис → <img>, без мрежа. */
    if (path.includes('/storage/v1/')) {
      const signMany = path.match(/\/storage\/v1\/object\/sign\/([^/]+)$/)
      if (signMany && req.method() === 'POST') {
        let paths = []
        try { paths = JSON.parse(req.postData() || '{}').paths ?? [] } catch { /* празно */ }
        return json(route, paths.map(p => ({ path: p, signedURL: `/object/sign/${signMany[1]}/${p}?token=test`, error: null })))
      }
      if (req.method() === 'GET') {
        return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: Buffer.from(TEST_PNG, 'base64') })
      }
      if (req.method() === 'DELETE') return json(route, [])
      return json(route, { Key: path.split('/object/')[1] ?? '' })
    }

    // ── таблици ──
    const table = path.match(/\/rest\/v1\/([a-z_]+)$/)?.[1]
    if (!table) return json(route, [])

    /* Писането се помни до края на теста.
     *
     * Дотук писането само се потвърждаваше и следващото четене го
     * нямаше. Значеше, че всичко, което се записва и после се пречита —
     * обединяване на упражнения, добавяне на приятел, заготовка — не може
     * да се тества изобщо.
     *
     * Състоянието живее в `tables` — копие за този тест, не общо за
     * набора: два теста, които си делят базата, се влияят по ред, който
     * никой не е писал.
     */
    if (req.method() !== 'GET') {
      let sent = null
      try { sent = JSON.parse(req.postData() || 'null') } catch { /* празно тяло */ }
      const rowsIn = Array.isArray(sent) ? sent : [sent].filter(Boolean)
      if (!tables[table]) tables[table] = []

      if (req.method() === 'DELETE') {
        const keep = tables[table].filter(r => !matchesFilters(r, req.url()))
        tables[table] = keep
        return json(route, [])
      }

      if (req.method() === 'PATCH') {
        const patch = rowsIn[0] || {}
        const out = []
        tables[table] = tables[table].map(r => {
          if (!matchesFilters(r, req.url())) return r
          const merged = { ...r, ...patch }
          out.push(merged)
          return merged
        })
        /* PATCH връща ЦЕЛИЯ ред, както прави PostgREST. Само пратените
           полета значат, че приложението подменя реда с огризка и той
           изчезва от екрана — бъг, който вече беше гонен в приложението,
           а живееше тук. */
        const first = out[0] ?? { ...patch }
        return json(route, wantsSingle(req) ? first : out)
      }

      const stored = rowsIn.map(r => ({
        id: `new-${Math.random().toString(36).slice(2, 10)}`,
        created_at: new Date().toISOString(),
        ...r,
      }))
      tables[table].push(...stored)
      return json(route, wantsSingle(req) ? stored[0] : stored, 201)
    }

    /* Четенето уважава филтъра по дата.
     *
     * Дотук GET връщаше цялата таблица, каквото и да е поискано — удобно,
     * докато не потрябва празен ден. „Пренеси от вчера" се показва само когато
     * днес няма нищо, а с непроменено четене вчерашните редове се връщаха и за
     * днес: денят никога не беше празен и точно този бутон не можеше да се
     * тества.
     *
     * Само датите, нарочно. Пълното филтриране би променило какво виждат
     * трийсет теста наведнъж, а те са писани срещу днешното поведение — една
     * колона е поправка, всички колони е друг макет.
     */
    const DATE_COLS = ['date', 'log_date', 'completed_date', 'scheduled_at']
    const params = new URL(req.url()).searchParams
    let rows = tables[table] ?? []
    /* Профил по id: с повече от един профил в таблицата (клиентите на
       треньор) четенето на собствения връщаше всички, а maybeSingle() приема
       най-много един ред. Само тази таблица и само тази колона — по същата
       причина, по която по-долу се уважават само датите. */
    if (table === 'profiles') {
      const id = params.get('id')
      if (id?.startsWith('eq.')) rows = rows.filter(r => r.id === id.slice(3))
    }
    for (const col of DATE_COLS) {
      const raw = params.get(col)
      if (!raw) continue
      if (raw.startsWith('eq.')) {
        const want = raw.slice(3)
        rows = rows.filter(r => r[col] == null || String(r[col]).slice(0, 10) === want)
      } else if (raw.startsWith('gte.')) {
        const from = raw.slice(4)
        rows = rows.filter(r => r[col] == null || String(r[col]).slice(0, 10) >= from)
      }
    }
    /* Връща се само поисканото.
     *
     * Дотук макетът връщаше целия ред, какъвто и `select` да е поискан — и
     * това криеше цял клас грешки: приложение, което забрави да поиска колона,
     * работеше в тестовете и се чупеше на живо. Точно така „Пренеси от вчера"
     * слагаше всичко под едно хранене — четеше шест колони и meal_type не беше
     * между тях, а тестът не можеше да го хване.
     *
     * Само прост списък от имена. Вложените заявки (`author:profiles(name)`) и
     * `*` се пропускат — те се разчитат друго, а половинчато разчитане е
     * по-лошо от никакво.
     */
    const sel = params.get('select')
    if (sel && !sel.includes('(') && !sel.includes('*')) {
      const cols = sel.split(',').map(c => c.trim().split(':').pop()).filter(Boolean)
      rows = rows.map(r => {
        const out = {}
        for (const c of cols) if (c in r) out[c] = r[c]
        return out
      })
    }

    return json(route, wantsSingle(req) ? (rows[0] ?? null) : rows)
  })
}

/** Сплашът стои три секунди отгоре; всичко останало е под него. */
export async function enterApp(page, opts = {}) {
  await signIn(page, opts)
  await page.goto(opts.path ?? '/')
  await page.locator('nav').first().waitFor({ state: 'visible', timeout: 20000 })

  /* Поздравът за новия ден стои пред екрана и чака натискане — точно както
     ще го чака и клиентът. Всеки тест, който не е за него, започва след
     него; който е за него, го иска с keepGreeting. */
  if (!opts.keepGreeting) {
    /* Поздравът вече е лента, която сама си отива за три секунди — не карта,
       която чака натискане. Чака се да излезе, а не се затваря: тя стои горе в
       средата и дотогава поема натисканията, които минават през нея. */
    const greeting = page.locator('[role="status"]')
    await greeting.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {})
    await greeting.waitFor({ state: 'detached', timeout: 6000 }).catch(() => {})
  }
}
