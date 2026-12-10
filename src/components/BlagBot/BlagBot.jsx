import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import { useSettings } from '../../contexts/SettingsContext'
import { haptic } from '../../lib/haptics'
import { createPortal } from 'react-dom'
import Pictogram from '../Pictogram/Pictogram'
import { isHidden, setHidden } from './botBubbleStore'
import { logFoodRows } from '../../hooks/useFoodLog'
import KnowledgePanel from './KnowledgePanel'
import { enqueueQuestion, dropQuestion, queued } from './botQueue'
import { useDictation, dictationSupported } from './useDictation'
import styles from './BlagBot.module.css'
import { localISO } from '../../utils/date'

/**
 * Благ Бот.
 *
 * Дотук беше раздел вътре в ХРАНЕНЕ и четири копчета: кога е храненето,
 * солено или сладко, колко готвене, колко голямо. Това вършеше работа за
 * един-единствен въпрос и за нищо друго — а когато въпросът е „защо теглото
 * стои" или „стига ли ми протеинът тази седмица", копчета няма как да го
 * поберат.
 *
 * Сега всичко минава през думи и ботът има свой екран. Двете вървят заедно:
 * помощник, който отговаря на каквото го питаш, не може да живее вътре в
 * страницата за храна, а страницата за храна не бива да се разраства, за да
 * го побере.
 *
 * Числата не се измислят тук и не се пращат оттук. Функцията blag-bot чете
 * базата сама и подава на модела днешния прием, целите, седмицата, навиците,
 * тренировките и теглото; телефонът праща само въпроса. Контекст, събран на
 * клиента, би значел, че всеки може да поиска чужд.
 */

const MAX_Q = 500

/* Пет реда. Над това полето започва да изяжда разговора — а въпросът се пише
   спрямо това, което ботът току-що е казал. Оттам нататък се скролва вътре. */
const MAX_ROWS_PX = 128

// ─── Паметта на разговора, за да не започва от нула при всяко влизане ────────

function todayStr() {
  return localISO()
}

/* Ключът носи деня: разговорът за вчерашния прием не помага днес, а и списък,
   който расте безкрайно в localStorage, един ден се превръща в проблем. */
function sessionKey(userId) {
  return `blag_bot_${userId}_${todayStr()}`
}

function loadSession(userId) {
  if (!userId) return null
  try {
    const raw = localStorage.getItem(sessionKey(userId))
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

function saveSession(userId, messages) {
  if (!userId) return
  try {
    localStorage.setItem(sessionKey(userId), JSON.stringify(messages))
  } catch { /* частен режим, пълна памет — разговорът пак работи */ }
}

/* Разделите от данните, както се казват на човек.
   Ключовете идват от сървъра и са кратки за модела; тук се превеждат на нещо,
   което значи нещо и за четящия. Непознат ключ минава както си е, само без
   подчертавките — по-добре „седмица ккал", отколкото нищо. */
const SOURCE_NAMES = {
  'днес':            'дневникът днес',
  'седмица_ккал':    'седмицата',
  'вода':            'водата',
  'сън':             'сънят',
  'тегло':           'теглото',
  'упражнения':      'упражненията',
  'тренировки':      'тренировките',
  'навици_по_дни':   'навиците',
  'навиците_му':     'навиците',
  'чекини':          'чекините',
  'добавки':         'добавките',
  'добавки_взети':   'добавките',
  'цели':            'целите',
  'човекът':         'профилът',
  'насрочени':       'графикът',
  'подготовка':      'подготовката',
  'бележки_на_треньора': 'бележките на Николай',
  'знание':          'методът на Николай',
}

/* Същите раздели, както се казват на английски. Ключовете остават български —
   те идват от сървъра и са вътрешни имена, а не текст за четене. */
const SOURCE_NAMES_EN = {
  'днес':            'today’s log',
  'седмица_ккал':    'the week',
  'вода':            'water',
  'сън':             'sleep',
  'тегло':           'weight',
  'упражнения':      'your lifts',
  'тренировки':      'training',
  'навици_по_дни':   'habits',
  'навиците_му':     'habits',
  'чекини':          'check-ins',
  'добавки':         'supplements',
  'добавки_взети':   'supplements',
  'цели':            'your targets',
  'човекът':         'your profile',
  'насрочени':       'the schedule',
  'подготовка':      'prep',
  'бележки_на_треньора': 'notes from Nikolay',
  'знание':          'Nikolay’s method',
}

function sourceName(key, lang) {
  const map = lang === 'en' ? SOURCE_NAMES_EN : SOURCE_NAMES
  return map[key] ?? String(key).replace(/_/g, ' ')
}

// ─── Мехурчета ───────────────────────────────────────────────────────────────

function parseBold(text) {
  return text.split(/\*\*(.*?)\*\*/g).map((part, i) =>
    i % 2 === 1 ? <strong key={i}>{part}</strong> : part
  )
}

/* Лицето е плакатът от landing страницата — асистентът, който говори с твоя
   глас, трябва да изглежда като теб, а не като иконка за чат.
   И е бутон: натискането му свива разговора обратно в балончето. Мястото е
   най-близкото до пръста, докато четеш отговор, и е същият знак, с който си
   го отворил. */
function Face({ onClose, label }) {
  if (!onClose) return <img className={styles.avatar} src="/bot.webp" alt="" width="28" height="28" />
  return (
    <button type="button" className={styles.avatarBtn} onClick={onClose} aria-label={label}>
      <img className={styles.avatar} src="/bot.webp" alt="" width="28" height="28" />
    </button>
  )
}

/* Разчетеното от изречение, преди да влезе в дневника.
   Показва се цялото: име, количество и четирите числа. Човекът натиска един
   бутон — но преди това вижда какво точно ще се впише, защото сгрешен ред в
   дневника се намира чак вечерта, когато сборът не излиза. */
function DraftCard({ plan, state, onLog, onSkip, t }) {
  const tot = plan.totals
  return (
    <div className={`${styles.draft} ${state ? styles.draftDone : ''}`}>
      {plan.items.map((i, n) => (
        <div key={n} className={styles.draftRow}>
          <span className={styles.draftName}>
            {i.name}
            {i.grams > 0 && <span className={styles.draftGrams}> {i.grams} г</span>}
            {i.approx && <span className={styles.draftApprox}> {t('bot.log.approx')}</span>}
          </span>
          <span className={styles.draftMacros}>
            {Math.round(i.kcal)} · {Math.round(i.protein)}/{Math.round(i.carbs)}/{Math.round(i.fat)}
          </span>
        </div>
      ))}

      {plan.items.length > 1 && (
        <div className={`${styles.draftRow} ${styles.draftTotal}`}>
          <span className={styles.draftName}>{t('bot.log.total')}</span>
          <span className={styles.draftMacros}>
            {Math.round(tot.kcal)} · {Math.round(tot.protein)}/{Math.round(tot.carbs)}/{Math.round(tot.fat)}
          </span>
        </div>
      )}

      {state
        ? <span className={styles.draftState}>
            {t(state === 'in' ? 'bot.log.done' : state === 'wait' ? 'bot.log.wait' : 'bot.log.left')}
          </span>
        : (
          <div className={styles.draftBtns}>
            <button type="button" className={styles.draftNo} onClick={onSkip}>
              {t('bot.log.no')}
            </button>
            <button type="button" className={styles.draftYes} onClick={onLog}>
              <Pictogram name="plus" size={15} />
              {t('bot.log.yes')}
            </button>
          </div>
        )}
    </div>
  )
}

function BotBubble({ text, onClose, closeLabel, plan, planState, onLog, onSkip, sources, lang, t }) {
  return (
    /* С карта редът става висок и лицето, центрирано по средата, отива до
       картата вместо до думите. А то е бутонът за свиване — мястото му е при
       текста, който човекът чете. */
    <div className={`${styles.bubbleRow} ${plan ? styles.withDraft : ''}`}>
      <Face onClose={onClose} label={closeLabel} />
      <div className={styles.botSide}>
        <div className={`${styles.bubble} ${styles.botBubble}`}>
          {text.split('\n').map((line, i, arr) => (
            <span key={i}>{parseBold(line)}{i < arr.length - 1 && <br />}</span>
          ))}
        </div>
        {plan && (
          <DraftCard plan={plan} state={planState} onLog={onLog} onSkip={onSkip} t={t} />
        )}
        {/* Откъде е числото. Ботът ще греши и точно тогава човекът трябва да
            може да провери него, а не да избира между вяра и отказ. */}
        {sources?.length > 0 && (
          <span className={styles.sources}>
            {t('bot.from')} {sources.map(k => sourceName(k, lang)).join(' · ')}
          </span>
        )}
      </div>
    </div>
  )
}

function UserBubble({ text, waiting, failed, onRetry, t }) {
  return (
    <div className={`${styles.bubbleRow} ${styles.userRow}`}>
      <div className={styles.userSide}>
        <div className={`${styles.bubble} ${styles.userBubble} ${(waiting || failed) ? styles.userWaiting : ''}`}>
          {text}
        </div>
        {/* Чака мрежа. Казва се, защото иначе питането изглежда пренебрегнато
            и човекът го пише втори път. */}
        {waiting && <span className={styles.waitNote}>{t('bot.waiting')}</span>}
        {/* Паднало. Въпросът си стои — праща се пак с едно натискане, вместо да
            се пише наново. */}
        {failed && (
          <button type="button" className={styles.retry} onClick={onRetry}>
            {t('bot.retry')}
          </button>
        )}
      </div>
    </div>
  )
}

function TypingIndicator() {
  return (
    <div className={styles.bubbleRow}>
      <Face />
      <div className={`${styles.bubble} ${styles.botBubble} ${styles.typing}`}>
        <span /><span /><span />
      </div>
    </div>
  )
}

/* Кога е било. Часовете и дните стигат: разговор отпреди месец се разпознава
   по заглавието си, не по датата. */
function when(iso, t) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (mins < 1)    return t('feed.ago.now')
  if (mins < 60)   return t('feed.ago.min',  { n: mins })
  const h = Math.round(mins / 60)
  if (h < 24)      return t('feed.ago.hour', { n: h })
  return t('feed.ago.day', { n: Math.round(h / 24) })
}

/* Ред в списъка, който се дърпа наляво.
 *
 * Изтриването няма къде другаде да отиде: разговорите нямат свой екран, а
 * кошче до всяко заглавие е кошче, което стои пред очите през цялото време и
 * се натиска по невнимание. Дърпането е жестът, с който това се прави
 * навсякъде другаде в телефона — и иска две действия, за да се стигне до
 * безвъзвратното.
 *
 * Квадратчето не се появява, а стои отдолу: редът се мести над него. Затова и
 * не трепва при първия пиксел — само се показва толкова, колкото пръстът е
 * дръпнал.
 */
function ChatRow({ chat, open, onOpenRow, onCloseRow, onPick, onDelete, onRename, t }) {
  /* Прекръстването е на място, в самия ред: заглавието се вижда тук и тук се
     поправя. Отделен екран за едно поле е екран, който се отваря веднъж. */
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(chat.title ?? '')
  const nameRef = useRef(null)

  useEffect(() => {
    if (!editing) return
    setName(chat.title ?? '')
    /* Фокус след рисуването, иначе полето го няма още. Избраният текст спестява
       изтриването на старото заглавие — то и без това рядко се доизписва. */
    const id = setTimeout(() => { nameRef.current?.focus(); nameRef.current?.select() }, 30)
    return () => clearTimeout(id)
  }, [editing, chat.title])

  function commit() {
    const next = name.trim().slice(0, 60)
    setEditing(false)
    if (!next || next === chat.title) return
    onRename(next)
  }

  const startRef = useRef(null)
  const movedRef = useRef(false)
  const [dx, setDx] = useState(0)
  /* Пръстът е долу. Отделно от изместването, защото в мига на натискането
     изместването още е нула — а точно тогава преходът трябва да е махнат,
     иначе първото движение тръгва със закъснение. */
  const [held, setHeld] = useState(false)

  const shown = open ? -REVEAL : 0

  function down(e) {
    /* Само с пръст и мишка, не с колелце; и без прихващане — иначе
       вертикалният скрол на списъка спира да работи в реда. */
    startRef.current = { x: e.clientX, y: e.clientY }
    movedRef.current = false
    setHeld(true)
  }

  function move(e) {
    const st = startRef.current
    if (!st) return
    const mx = e.clientX - st.x
    const my = e.clientY - st.y
    /* Отвесното движение е скрол на списъка и не е наша работа. Решава се
       веднъж, на първите десет пиксела, и повече не се пита. */
    if (!movedRef.current) {
      if (Math.abs(my) > Math.abs(mx)) { startRef.current = null; return }
      if (Math.abs(mx) < 8) return
      movedRef.current = true
    }
    /* Наляво се дърпа до квадратчето и малко отвъд — със съпротива, за да се
       усети, че оттам нататък няма нищо. Надясно само се затваря. */
    const raw = shown + mx
    setDx(Math.max(-REVEAL - 12, Math.min(0, raw > 0 ? raw / 3 : raw)))
  }

  function up() {
    const moved = movedRef.current
    startRef.current = null
    setHeld(false)
    if (!moved) { setDx(0); return }
    /* Половин квадратче решава накъде да отиде редът. */
    const opened = dx < -REVEAL / 2
    setDx(0)
    if (opened) { haptic('toggle'); onOpenRow() } else onCloseRow()
  }

  const style = { transform: `translateX(${dx || shown}px)` }

  return (
    <div className={styles.rowWrap}>
      {/* Квадратчето стои отдолу и чака реда да се отмести. */}
      <button
        type="button"
        className={styles.del}
        onClick={onDelete}
        aria-label={t('bot.delete')}
        tabIndex={open ? 0 : -1}
      >
        <Pictogram name="close" size={18} />
      </button>

      {editing ? (
        /* Докато се пише, редът не е бутон: поле и две мишени — готово и
           отказ. Натиснатият Enter е същото като готово. */
        <div className={`${styles.chatRow} ${styles.chatEditing}`}>
          <input
            ref={nameRef}
            className={styles.renameInput}
            value={name}
            maxLength={60}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); commit() }
              if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
            }}
            aria-label={t('bot.rename')}
          />
          <button type="button" className={styles.renameOk} onClick={commit} aria-label={t('bot.renameOk')}>
            <Pictogram name="check" size={17} />
          </button>
        </div>
      ) : (
      <button
        type="button"
        className={`${styles.chatRow} ${chat.unread ? styles.chatUnread : ''} ${held ? styles.dragging : ''}`}
        style={style}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={() => {
          /* Дръпнат ред не се отваря при пускане на пръста, а отвореният се
             затваря: първото натискане прибира квадратчето. */
          if (movedRef.current) return
          if (open) { onCloseRow(); return }
          onPick()
        }}
      >
        <img src="/bot.webp" alt="" width="26" height="26" />
        <span className={styles.chatText}>
          <span className={styles.chatTitle}>{chat.title || t('bot.newChat')}</span>
          <span className={styles.chatWhen}>
            {/* Разговор, който ботът е започнал сам, си го казва: човек, който
                вижда непознато заглавие, иска да знае кой го е отворил, преди
                да го прочете. */}
            {chat.kind === 'watch' ? `${t('bot.noticed')} · ` : ''}{when(chat.updated_at, t)}
          </span>
        </span>
        {chat.unread && <span className={styles.chatDot} aria-label={t('bot.unread')} />}

        {/* Моливът е накрая на реда, където свършва заглавието. Натискането му
            не отваря разговора — затова спира събитието още тук. */}
        <span
          role="button"
          tabIndex={0}
          className={styles.renameBtn}
          aria-label={t('bot.rename')}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); haptic('tap'); setEditing(true) }}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditing(true) } }}
        >
          <Pictogram name="compose" size={15} />
        </span>
      </button>
      )}
    </div>
  )
}

/* Колко се показва от квадратчето, когато редът е дръпнат докрай. */
const REVEAL = 64

// ─── Екранът ─────────────────────────────────────────────────────────────────

export default function BlagBot({ open, from = null, onClose }) {
  const { user, profile } = useAuth()
  const { t, lang } = useSettings()

  const [messages, setMessages] = useState(() => loadSession(user?.id) ?? [])
  const [draft, setDraft]       = useState('')
  const [asking, setAsking]     = useState(false)
  const [typing, setTyping]     = useState(false)

  /* Кой разговор е отворен и какви има.
     null значи „никой" — тогава се рисува списъкът, не нишката. Така
     натискането на балончето пита кое, вместо да реши вместо човека. */
  const [chatId, setChatId]   = useState(null)
  const [chats, setChats]     = useState([])
  const [loadingChat, setLoadingChat] = useState(false)

  /* Какво е научил за човека. Стои на списъка с разговорите, защото това е
     единственото място, където се влиза без повод — а памет, която не може да
     се прочете, е памет, на която не може да се вярва. */
  const [learned, setLearned] = useState([])
  /* Сгънато, докато не потрябва. */
  const [memOpen, setMemOpen] = useState(false)

  /* Махнато ли е балончето. Показва се само тогава: бутон „върни го", докато
     то си стои на екрана, е въпрос без повод. */
  const [bubbleGone, setBubbleGone] = useState(isHidden)

  /* Затварянето иска време, колкото и отварянето.
     Дотук слоят просто спираше да се рисува — разгъваше се плавно и изчезваше
     на кадър, което се чете като прекъсване, а не като свиване. Тук остава
     монтиран, докато обратният жест изтече, и чак тогава си отива. */
  const [closing, setClosing] = useState(false)
  const closeTimer = useRef(null)

  /* Натиснато празно място затваря.
     Проверява се, че натиснатото е самият съд, а не нещо в него: иначе всеки
     разговор в списъка щеше и да се отваря, и да затваря слоя. Отдолу се вижда
     страницата, на която човекът е бил — натискането „встрани" значи „връщам
     се там", както при всяко чекмедже. */
  function closeOnEmpty(e) {
    if (e.target === e.currentTarget) collapse()
  }

  function collapse() {
    if (closing) return
    setClosing(true)
    clearTimeout(closeTimer.current)
    /* 340: разговорът се сгъва към горния ъгъл за 200, а лицето пада обратно
       до балончето си за 280 след 40 закъснение. Слоят си отива, когато и
       двете са свършили — измерено, полетът каца на 320-ия милисекунд. */
    closeTimer.current = setTimeout(() => { setClosing(false); onClose() }, 340)
  }

  /* Страницата отдолу се заключва, докато слоят е отворен.
   *
   * Иначе, щом се натисне полето за писане, iOS вдига клавиатурата и сам
   * скролва страницата, за да „покаже" полето. Само че полето вече е видимо:
   * слоят е `position: fixed` и си стои над всичко. Резултатът беше, че целият
   * слой се изтегля нагоре — заглавието излиза от екрана, а разговорът се
   * изрязва отгоре.
   *
   * Заключването е познатото: тялото става неподвижно, а мястото, докъдето е
   * било скролнато, се пази в отрицателен `top`, за да не подскочи страницата
   * при отваряне и при затваряне. Няма ли какво да се скролва, няма и какво да
   * се измести.
   */
  useEffect(() => {
    if (!open) return
    const body = document.body
    const y = window.scrollY
    const was = {
      position: body.style.position,
      top:      body.style.top,
      left:     body.style.left,
      right:    body.style.right,
      overflow: body.style.overflow,
    }
    body.style.position = 'fixed'
    body.style.top      = `-${y}px`
    body.style.left     = '0'
    body.style.right    = '0'
    body.style.overflow = 'hidden'

    return () => {
      body.style.position = was.position
      body.style.top      = was.top
      body.style.left     = was.left
      body.style.right    = was.right
      body.style.overflow = was.overflow
      /* Обратно там, където човекът е бил: без това всяко затваряне на бота
         връща страницата в началото ѝ. */
      window.scrollTo(0, y)
    }
  }, [open])

  /* Полетът на лицето.
   *
   * Дотук натискането на балончето го изтриваше долу вдясно и след кадър
   * заглавието горе вече имаше лице. Двете са една и същата снимка, а окото
   * я губеше по пътя: отваряше се нещо ново вместо да се разгъне това, което
   * стои под пръста.
   *
   * Затова: снимката пропътува разстоянието от балончето до мястото си в
   * заглавието, а разговорът се разгъва от там — с малко закъснение, колкото
   * пътят да се види.
   *
   * Мястото на кацане се мери с offsetLeft/offsetTop, а не с
   * getBoundingClientRect: в този миг разговорът е в първия кадър на своята
   * анимация, свит до половина, и рамката му лъже. Отместванията са
   * подредбени числа — трансформациите не ги пипат. */
  const sheetRef = useRef(null)
  const faceRef  = useRef(null)
  const flyRef   = useRef(null)
  const [flying, setFlying] = useState(false)
  const flyTimer = useRef(null)

  useLayoutEffect(() => {
    if (!open || !from) { setFlying(false); return }
    const sheet = sheetRef.current, face = faceRef.current, el = flyRef.current
    if (!sheet || !face || !el) return

    const left = sheet.offsetLeft + face.offsetLeft
    const top  = sheet.offsetTop  + face.offsetTop
    const size = face.offsetWidth || 30

    el.style.setProperty('--fly-left', left + 'px')
    el.style.setProperty('--fly-top',  top  + 'px')
    el.style.setProperty('--fly-size', size + 'px')
    el.style.setProperty('--fly-dx', (from.x - (left + size / 2)) + 'px')
    el.style.setProperty('--fly-dy', (from.y - (top  + size / 2)) + 'px')
    el.style.setProperty('--fly-s',  ((from.size || size) / size).toFixed(3))

    setFlying(true)
    clearTimeout(flyTimer.current)
    flyTimer.current = setTimeout(() => setFlying(false), 360)
    return () => clearTimeout(flyTimer.current)
  }, [open, from])

  useEffect(() => () => clearTimeout(closeTimer.current), [])

  const feedRef  = useRef(null)
  const inputRef = useRef(null)

  /* Височината на полето следва текста.
     Мери се от самото съдържание (`scrollHeight`), защото броят редове зависи
     от ширината на екрана и от това къде се пречупват думите — пресмятане по
     брой знаци греши на всяка втора дума. Нулирането преди мерене е нужно:
     иначе полето помни старата си височина и никога не се свива обратно. */
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_ROWS_PX)}px`
  }, [draft, open, chatId])

  /* Диктуване. Чутото се долепя към написаното, а не го замества: човек, който
     е почнал да пише и е решил да продължи с говорене, не иска да си изтрие
     началото. */
  const { listening, problem: micProblem, toggle: dictate } = useDictation(said => {
    setDraft(prev => (prev ? `${prev} ${said}` : said))
    inputRef.current?.focus()
  }, lang)

  const add = (from, text, extra = null) => {
    const id = Date.now() + Math.random()
    setMessages(p => [...p, { from, text, id, ...extra }])
    return id
  }

  /* Изпращането на един въпрос. Изнесено, защото се вика от две места: когато
     човекът натисне, и когато мрежата се върне и опашката тръгне. */
  async function send(question, id, msgId) {
    const { data, error } = await supabase.functions.invoke('blag-bot', {
      /* Езикът пътува с въпроса, а не се чете от профила: настройката се сменя
         на телефона и трябва да важи от следващата реплика, не от следващото
         влизане. */
      body: { question, chatId: id, lang },
    })
    if (error) throw error

    setMessages(p => p.map(m => m.id === msgId ? { ...m, waiting: false } : m))
    add('bot', data?.reply ?? t('bot.err'), {
      ...(data?.draft?.items?.length ? { plan: data.draft } : null),
      ...(data?.sources?.length ? { sources: data.sources } : null),
    })

    /* Подредбата в списъка е по последно казано, значи нишката се вдига отгоре
       при всяка реплика. */
    if (id) {
      supabase.from('bot_chats').update({ updated_at: new Date().toISOString() })
        .eq('id', id).then(() => {}, () => {})
      setChats(prev => prev.map(c => c.id === id
        ? { ...c, updated_at: new Date().toISOString() }
        : c))
    }
  }

  /* Вписването на разчетеното.
     Редовете отиват в дневника, а приетото и отказаното се помнят като
     събития: от тях се учи какво човекът яде наистина, а не какво му е било
     предложено. */
  async function logPlan(msgId, plan) {
    const { error, queued } = await logFoodRows(user.id, plan.items)
    /* Три различни изхода, не два: вписано, чака мрежа, отказано. Дотук вторите
       два се четяха като първия. */
    setMessages(p => p.map(m => m.id === msgId
      ? { ...m, planState: error ? (queued ? 'wait' : null) : 'in' }
      : m))
    if (error) { haptic('reject'); return }
    haptic('success')
    supabase.from('bot_events')
      .insert({ user_id: user.id, kind: 'accepted', payload: { items: plan.items } })
      .then(() => {}, () => {})
  }

  function skipPlan(msgId, plan) {
    setMessages(p => p.map(m => m.id === msgId ? { ...m, planState: 'out' } : m))
    haptic('tap')
    supabase.from('bot_events')
      .insert({ user_id: user.id, kind: 'rejected', payload: { items: plan.items } })
      .then(() => {}, () => {})
  }


  /* Научено. Редовете са свободен текст, свит от разговорите — тук се разбиват
     на редове, за да може всеки да се маха поединично. Свитото наново ще ги
     напише пак, ако продължава да е вярно; махнатото значи „това е сгрешено",
     а не „забрави го за днес". */
  useEffect(() => {
    if (!open || !user?.id) return
    supabase.from('bot_profile').select('learned').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => {
        const lines = String(data?.learned ?? '')
          .split('\n')
          .map(l => l.replace(/^[-–—•\s]+/, '').trim())
          .filter(Boolean)
        setLearned(lines)
      }, () => {})
  }, [open, user?.id])

  async function forget(line) {
    const left = learned.filter(l => l !== line)
    setLearned(left)
    haptic('tap')
    await supabase.from('bot_profile')
      .upsert({ user_id: user.id, learned: left.join('\n'), updated_at: new Date().toISOString() })
  }

  /* Списъкът се чете при всяко отваряне: разговор, започнат на друг телефон
     или вчера, трябва да е тук. */
  useEffect(() => {
    if (!open || !user?.id) return
    supabase.from('bot_chats')
      .select('id, title, updated_at, unread, kind')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(30)
      .then(({ data }) => setChats(data ?? []))
  }, [open, user?.id])

  /* Отваряне на съществуваща нишка. Репликите идват от базата, не от паметта
     на телефона — тя пази само последния разговор, а тук се избира кой да е. */
  /* Пращане пак на паднал въпрос. Без ново мехурче: това е същият въпрос,
     не втори. */
  async function retry(msgId, question) {
    if (asking) return
    setMessages(p => p.map(m => m.id === msgId ? { ...m, failed: false } : m))
    setAsking(true)
    setTyping(true)
    haptic('tap')
    try {
      await send(question, chatId === 'new' ? null : chatId, msgId)
    } catch (e) {
      if (!navigator.onLine || /fetch|network|failed/i.test(String(e?.message ?? ''))) {
        setMessages(p => p.map(m => m.id === msgId ? { ...m, waiting: true } : m))
        enqueueQuestion({ chatId: chatId === 'new' ? null : chatId, question, msgId })
      } else {
        setMessages(p => p.map(m => m.id === msgId ? { ...m, failed: true } : m))
      }
    } finally {
      setTyping(false)
      setAsking(false)
    }
  }

  /* Чакащите въпроси. Опитват се при връщане на мрежата, при отваряне на
     приложението и при отваряне на разговора — трите поводa, на които и общата
     опашка стъпва. Спира при първия отказ: редът на въпросите е част от
     разговора. */
  const flushQuestions = useRef(false)
  useEffect(() => {
    if (!user?.id) return

    const go = async () => {
      if (flushQuestions.current || !navigator.onLine) return
      const list = queued()
      if (!list.length) return
      flushQuestions.current = true
      try {
        for (const item of list) {
          try {
            await send(item.question, item.chatId, item.msgId)
            dropQuestion(item.msgId)
          } catch {
            break
          }
        }
      } finally {
        flushQuestions.current = false
      }
    }

    go()
    window.addEventListener('online', go)
    const onShow = () => { if (document.visibilityState === 'visible') go() }
    document.addEventListener('visibilitychange', onShow)
    return () => {
      window.removeEventListener('online', go)
      document.removeEventListener('visibilitychange', onShow)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, open])

  /* Кой ред е дръпнат. Затваря се и при връщане към списъка: отворено
     квадратче, заварено след разговор, изглежда като грешка на екрана. */
  const [openRow, setOpenRow] = useState(null)

  /* Прекръстеното остава прекръстено: title_auto спира нощното прекрояване,
     иначе даденото от човека име щеше да бъде заменено с преразказ. */
  async function renameChat(id, title) {
    haptic('success')
    setChats(prev => prev.map(c => c.id === id ? { ...c, title } : c))
    await supabase.from('bot_chats').update({ title, title_auto: true }).eq('id', id)
  }

  async function removeChat(id) {
    haptic('success')
    setOpenRow(null)
    setChats(prev => prev.filter(c => c.id !== id))
    /* Ако точно този разговор е отворен, се излиза от него: нишка без ред в
       базата е екран, който при следващото отваряне го няма. */
    if (chatId === id) { setChatId(null); setMessages([]) }
    /* Репликите си отиват с нишката — външният ключ е с on delete cascade. */
    await supabase.from('bot_chats').delete().eq('id', id)
    window.dispatchEvent(new CustomEvent('blag:bot-read'))
  }

  async function openChat(id) {
    setChatId(id)
    setLoadingChat(true)

    /* Прочетено значи прочетено: точката на балончето пада още преди редовете
       да са дошли. Човекът е отворил разговора — оттук нататък точката е лъжа,
       а точка, която не си отива, спира да значи нещо. */
    const row = chats.find(c => c.id === id)
    if (row?.unread) {
      setChats(prev => prev.map(c => c.id === id ? { ...c, unread: false } : c))
      supabase.from('bot_chats').update({ unread: false }).eq('id', id)
        .then(() => window.dispatchEvent(new CustomEvent('blag:bot-read')), () => {})
    }

    const { data } = await supabase.from('bot_messages')
      .select('id, role, content')
      .eq('chat_id', id)
      .order('created_at', { ascending: true })
      .limit(200)
    setLoadingChat(false)
    setMessages((data ?? []).map(m => ({
      id: m.id, from: m.role === 'bot' ? 'bot' : 'user', text: m.content,
    })))
  }

  function newChat() {
    setChatId('new')
    setMessages([{ from: 'bot', text: t('bot.intro'), id: Date.now() }])
  }

  useEffect(() => { saveSession(user?.id, messages) }, [messages, user?.id])

  /* Състоянието на балончето се чете при монтиране, а този компонент е
     монтиран от началото на приложението и само се показва и скрива. Без това
     „махнах балончето" не стигаше дотук и бутонът за връщане не се появяваше. */
  useEffect(() => {
    const on = e => setBubbleGone(!!e.detail?.hidden)
    window.addEventListener('blag:bot-bubble', on)
    return () => window.removeEventListener('blag:bot-bubble', on)
  }, [])

  /* Надолу при всяка нова реплика — разговорът се чете отдолу нагоре. */
  useEffect(() => {
    const el = feedRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, typing])

  /* И при клавиатурата. Тя изяжда половината екран, разговорът се свива до
     една лента и последната реплика излиза извън нея — човекът отваря полето,
     за да отговори, и губи от поглед това, на което отговаря. */
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const toBottom = () => {
      const el = feedRef.current
      if (el) el.scrollTop = el.scrollHeight
    }
    vv.addEventListener('resize', toBottom)
    return () => vv.removeEventListener('resize', toBottom)
  }, [])

  /* „Да" върши същото като натискането на бутона.
   *
   * Разчетеният ред идва с карта и два бутона, но човек, който говори с бот,
   * отговаря с думи — написа „Да" и зачака. Дотук това отиваше при модела,
   * който отвърна „Закуската е добавена", без нищо да е влязло в дневника.
   * Най-лошата възможна грешка: приложението твърди, че е свършило работа,
   * която не е свършена.
   *
   * Затова кратките „да" и „не" се хващат тук, докато на екрана чака
   * неотговорено предложение, и правят точно каквото правят бутоните. */
  const YES = /^(да|давай|ок|окей|окей|хайде|дай|yes|ok|okay|sure|go)[\s.!]*$/i
  const NO  = /^(не|недей|остави|no|nope|skip)[\s.!]*$/i

  function pendingPlan() {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.from === 'bot' && m.plan && !m.planState) return m
      /* Само последното предложение: „да", казано пет реплики по-късно, не се
         отнася за него. */
      if (m.from === 'user') return null
    }
    return null
  }

  async function ask() {
    const q = draft.trim()
    if (!q || asking) return

    const waiting = pendingPlan()
    if (waiting && (YES.test(q) || NO.test(q))) {
      setDraft('')
      add('user', q)
      if (YES.test(q)) await logPlan(waiting.id, waiting.plan)
      else skipPlan(waiting.id, waiting.plan)
      return
    }

    setDraft('')
    const msgId = add('user', q)
    setAsking(true)
    setTyping(true)

    /* Нишката се държи извън `try`, за да я има и в `catch`: `setChatId` не е
       свършил дотогава, а без мрежа въпросът трябва да отиде на опашката с
       вярната нишка. Иначе отговорът му пристига в купчината без нишка и
       разговорът се къса на две. */
    let id = chatId === 'new' ? null : chatId
    try {
      /* Нишката се създава при първия въпрос, не при натискането на „нов":
         разговор без нито една реплика е ред в списъка, който не значи нищо.
         Заглавието е самият въпрос, отрязан — разговорът се разпознава по
         това, с което е започнал. */
      if (!id) {
        const { data: made } = await supabase.from('bot_chats')
          .insert({ user_id: user.id, title: q.slice(0, 60) })
          .select('id, title, updated_at')
          .single()
        if (made) {
          id = made.id
          setChatId(id)
          setChats(prev => [made, ...prev])
        }
      }

      /* Разчетеното живее само в този разговор на този телефон: отваряш ли
         нишката пак, картата я няма — тя е предложение за сега, а не ред,
         който чака вечно. */
      await send(q, id, msgId)
      setTyping(false)
    } catch (e) {
      setTyping(false)
      /* Без мрежа въпросът не се губи и не става „нещо се обърка": остава в
         разговора със знак, че чака, и заминава, щом сигналът се върне. Точно
         там, където се пита, сигнал често няма — сутеренът на залата, магазинът.
         Отговорът влиза в базата от самата функция, значи ще е в нишката дори
         питането да е заминало при затворен разговор. */
      if (!navigator.onLine || /fetch|network|failed/i.test(String(e?.message ?? ''))) {
        setMessages(p => p.map(m => m.id === msgId ? { ...m, waiting: true } : m))
        /* Ако и създаването на нишката не е минало, `id` е null: въпросът пак
           заминава, но отговорът влиза без нишка. Рядък случай — за него трябва
           първият въпрос в нов разговор да падне точно между двете заявки — и
           по-добър от изгубен въпрос. */
        enqueueQuestion({ chatId: id, question: q, msgId })
      } else {
        /* Мрежата я има, но отговорът не дойде — изчерпана квота, отказал модел,
           твърде дълга подкана. Дотук въпросът просто се губеше и оставаше
           „нещо се обърка": човекът го пише втори път или спира да пита.
           Сега стои и има един бутон. */
        setMessages(p => p.map(m => m.id === msgId ? { ...m, failed: true } : m))
      }
    } finally {
      setAsking(false)
      inputRef.current?.focus()
    }
  }

  if (!open) return null

  return createPortal(
    <div className={`${styles.layer} ${closing ? styles.closing : ''}`} role="dialog" aria-modal="true" aria-label={t('nav.bot')}>
      {/* Прозрачно, не плътно: страницата отдолу не си е отишла никъде и това
          трябва да се вижда. Разговорът е отгоре, а не вместо. */}
      <div className={styles.scrim} onClick={collapse} aria-hidden="true" />

      {/* Пътуващата снимка. Държи се извън разговора, защото той се свива и
          разгъва, а тя само пътува. */}
      {from && (
        <img
          ref={flyRef}
          className={`${styles.fly} ${flying ? styles.flyGo : ''}`}
          src="/bot.webp" alt="" width="30" height="30" aria-hidden="true"
        />
      )}

      <div className={styles.sheet} ref={sheetRef}>
        <header className={styles.head}>
          <button type="button" className={styles.collapse} onClick={collapse} aria-label={t('bot.minimise')}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                 strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          {/* Изход от нишката.
              Заглавието горе е бутон към списъка, но заглавие, което е и бутон,
              не изглежда като бутон — човек, влязъл в разговор, отворен от
              бота, се оказва в задънена улица: нито нов разговор, нито старите.
              Затова изрично: лист и молив до стрелката. Води на едно място —
              списъка, откъдето започва и новото, и старото. */}
          {chatId && (
            <button
              type="button"
              className={styles.toList}
              onClick={() => { haptic('tap'); setChatId(null); setMessages([]); setOpenRow(null) }}
              aria-label={t('bot.allChats')}
            >
              <Pictogram name="compose" size={18} />
            </button>
          )}

          {chatId ? (
            /* Назад към списъка. Заглавието е самата нишка — оттам се вижда
               кой разговор четеш, без да се брои назад по репликите. */
            <button type="button" className={styles.titleBtn} onClick={() => { setChatId(null); setMessages([]) }}>
              <span className={styles.titleText}>
                {chats.find(c => c.id === chatId)?.title ?? t('bot.newChat')}
              </span>
              <span className={styles.titleHint}>{t('bot.allChats')}</span>
            </button>
          ) : (
            <span className={styles.title}>{t('nav.bot')}</span>
          )}
          {/* Лицето горе затваря, както го прави и лицето до всеки отговор.
              То е мястото, на което току-що е кацнало балончето — окото го е
              проследило дотам и ръката го търси първо. */}
          <button
            type="button"
            ref={faceRef}
            className={`${styles.headFace} ${(flying || (closing && from)) ? styles.faceWaiting : ''}`}
            onClick={collapse}
            /* Свой надпис, не същият като на стрелката: два бутона с едно и
               също име в една лента са два пъти един и същ бутон за човек,
               който слуша екрана. */
            aria-label={t('bot.close')}
          >
            <img src="/bot.webp" alt="" width="30" height="30" />
          </button>
        </header>

      {bubbleGone && (
        <button
          type="button"
          className={styles.restore}
          onClick={() => { setHidden(false); setBubbleGone(false); haptic('toggle') }}
        >
          <img src="/bot.webp" alt="" width="22" height="22" />
          {t('bot.restore')}
        </button>
      )}

      {/* Без избрана нишка се рисува списъкът, не празен разговор.
          Натискането на балончето пита кое — вместо да реши вместо човека и
          после да се окаже, че е продължило вчерашен спор с днешен въпрос. */}
      {!chatId ? (
        <div className={styles.chats} onClick={closeOnEmpty}>
          <button type="button" className={styles.newChat} onClick={newChat}>
            <Pictogram name="plus" size={17} />
            {t('bot.newChat')}
          </button>

          {chats.length > 0 && <span className={styles.chatsHead}>{t('bot.earlier')}</span>}

          {chats.map(c => (
            <ChatRow
              key={c.id}
              chat={c}
              /* Един отворен ред. Два реда с показани квадратчета са два
                 недовършени въпроса на един екран. */
              open={openRow === c.id}
              onOpenRow={() => setOpenRow(c.id)}
              onCloseRow={() => setOpenRow(null)}
              onPick={() => openChat(c.id)}
              onDelete={() => removeChat(c.id)}
              onRename={title => renameChat(c.id, title)}
              t={t}
            />
          ))}

          {chats.length === 0 && <p className={styles.chatsEmpty}>{t('bot.noChats')}</p>}

          {/* Научено. Показва се само когато има нещо: заглавие над празно
              място обещава памет, която още я няма. */}
          {/* Знанието е на треньора: клиентът няма какво да качва тук, а панел
              без съдържание е панел, който се отваря веднъж. */}
          {profile?.role === 'coach' && <KnowledgePanel t={t} />}

          {learned.length > 0 && (
            /* Сгънато по подразбиране. Осем реда научено под списъка с
               разговорите правят от екрана стена: паметта се проверява от
               време на време, а разговорите се отварят всеки път. */
            <div className={`${styles.memory} ${memOpen ? styles.memOpen : ''}`}>
              <button
                type="button"
                className={styles.memHead}
                onClick={() => { haptic('tap'); setMemOpen(v => !v) }}
                aria-expanded={memOpen}
              >
                {t('bot.mem.title')}
                <span className={styles.memCount}>{learned.length}</span>
                <svg className={styles.memChevron} viewBox="0 0 24 24" width="16" height="16"
                     fill="none" stroke="currentColor" strokeWidth="2"
                     strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              <div className={styles.memBody}>
                <div className={styles.memInner}>
                  {learned.map(line => (
                    <div key={line} className={styles.memRow}>
                      <span className={styles.memText}>{line}</span>
                      <button
                        type="button"
                        className={styles.memForget}
                        onClick={() => forget(line)}
                        aria-label={t('bot.mem.forget')}
                        tabIndex={memOpen ? 0 : -1}
                      >
                        <Pictogram name="close" size={15} />
                      </button>
                    </div>
                  ))}
                  <span className={styles.memHint}>{t('bot.mem.hint')}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.feed} ref={feedRef} onClick={closeOnEmpty}>
          {loadingChat && <p className={styles.chatsEmpty}>…</p>}
          {messages.map(m =>
            m.from === 'bot'
              ? <BotBubble
                  key={m.id}
                  text={m.text}
                  onClose={collapse}
                  closeLabel={t('bot.minimise')}
                  plan={m.plan}
                  planState={m.planState}
                  onLog={() => logPlan(m.id, m.plan)}
                  onSkip={() => skipPlan(m.id, m.plan)}
                  sources={m.sources}
                  lang={lang}
                  t={t}
                />
              : <UserBubble
                  key={m.id}
                  text={m.text}
                  waiting={m.waiting}
                  failed={m.failed}
                  onRetry={() => retry(m.id, m.text)}
                  t={t}
                />
          )}
          {typing && <TypingIndicator />}
        </div>
      )}

      {/* Полето се лепи за дъното и се вдига с клавиатурата. В списъка го няма:
          написаното там няма къде да отиде. */}
      {/* Защо микрофонът не даде нищо. Български език в разпознавателя на Apple
          няма — на iPhone диктуването мълчи и това трябва да се каже, вместо
          бутонът да изглежда счупен. */}
      {micProblem && chatId && (
        <span className={styles.micNote}>{t(`bot.mic.${micProblem}`)}</span>
      )}

      <div className={styles.askRow} hidden={!chatId}>
        {/* Поле, което расте с текста.
            На един ред дълъг въпрос се вижда с последните си шест думи, а
            началото му го няма — човекът пише наслуки и не може да се поправи.
            Расте до пет реда и оттам нататък се скролва: поле, което расте без
            край, изяжда разговора и накрая екранът е само празно поле. */}
        <textarea
          ref={inputRef}
          rows={1}
          className={styles.askInput}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          /* Enter праща, Shift+Enter слага нов ред — както е в чата с
             Николай. */
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }}
          placeholder={t('bot.placeholder')}
          maxLength={MAX_Q}
          disabled={asking}
          /* Клавиатурата изяжда долната половина на разговора. Последната
             реплика е тази, заради която се пише — тя трябва да остане на
             екрана. Четвърт секунда, колкото да е свършило вдигането. */
          onFocus={() => setTimeout(() => {
            const el = feedRef.current
            if (el) el.scrollTop = el.scrollHeight
          }, 260)}
        />
        {/* Микрофонът го има само там, където браузърът може да слуша: Chrome и
            Samsung Internet на Android. Бутон, който не прави нищо, е по-лош от
            липсващ. */}
        {dictationSupported() && (
          <button
            className={`${styles.askMic} ${listening ? styles.askMicOn : ''}`}
            onClick={dictate}
            disabled={asking}
            type="button"
            aria-label={t(listening ? 'bot.mic.stop' : 'bot.mic.start')}
            aria-pressed={listening}
          >
            <Pictogram name="mic" size={16} />
          </button>
        )}
        <button
          className={styles.askSend}
          onClick={ask}
          disabled={!draft.trim() || asking}
          type="button"
          aria-label={t('bot.ask')}
        >
          <Pictogram name="chat" size={16} />
        </button>
      </div>
      </div>
    </div>,
    document.body
  )
}
