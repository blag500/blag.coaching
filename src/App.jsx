import { useState, useEffect, useLayoutEffect, useRef, lazy, Suspense } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { SettingsProvider } from './contexts/SettingsContext'
import { RewardsProvider } from './contexts/RewardsContext'
import { isCoached } from './utils/plans'
import OutboxBanner from './components/OutboxBanner/OutboxBanner'
import ResetPasswordPage from './pages/ResetPasswordPage'
import BottomNav from './components/BottomNav/BottomNav'
import ErrorBoundary from './components/ErrorBoundary/ErrorBoundary'
import NavDrawer from './components/NavDrawer/NavDrawer'
import Splash from './components/Splash/Splash'
import NotificationPrompt from './components/Notifications/NotificationPrompt'
import UpdateBanner from './components/UpdateBanner/UpdateBanner'
import { usePushNotifications } from './hooks/usePushNotifications'
import { useHideOnScroll } from './hooks/useHideOnScroll'
import { useKeyboardInset } from './hooks/useKeyboardInset'
import SwipePager from './components/SwipePager/SwipePager'
import { useSupplementsToday } from './hooks/useSupplementsToday'
import SupplementBanner from './components/Supplements/SupplementBanner'
import { trackPage } from './lib/analytics'
import { setErrorScreen } from './lib/reportError'
import { tr } from './utils/locale'
import { layout as todayLayout } from './components/TodayDashboard/cards'
import styles from './App.module.css'

/* Разделянето по маршрути.
 *
 * Всичко тук се внасяше отгоре, наведнъж: 1,48 MB в един файл, който всеки
 * клиент тегли, преди да види първия екран. Вътре имаше треньорския панел
 * (близо две хиляди реда, за един човек от тринайсет), помощната страница,
 * лендингът — който човек с инсталирано приложение не вижда никога — и
 * онбордингът, който се минава веднъж в живота на акаунта.
 *
 * Разделите от долната лента НЕ са тук и това е нарочно: пейджърът строи
 * съседната страница в началото на хода и я пуска да пътува веднага. Страница,
 * която в този момент тръгне да се тегли, би пътувала празна.
 */
/* Разделите и всичко, което не е обвивка, идват на отделни парчета.
   Дотук влизаха в главния файл — около двайсет и пет екрана, от които при
   отваряне се вижда един. Сега се теглят, докато сплашът е отгоре, а
   разделите от лентата се дотеглят веднага след първото рисуване
   (prefetchTabs по-долу), за да не чака плъзгането между тях. */
const loadTabs = {
  today:      () => import('./components/TodayDashboard/TodayDashboard'),
  feed:       () => import('./components/Feed/FeedPage'),
  nutrition:  () => import('./components/NutritionCards/NutritionCards'),
  training:   () => import('./components/Training/Training'),
  profile:    () => import('./components/Profile/Profile'),
}
const TodayDashboard = lazy(loadTabs.today)
const FeedPage = lazy(loadTabs.feed)
const NutritionCards = lazy(loadTabs.nutrition)
const Training = lazy(loadTabs.training)
const Profile = lazy(loadTabs.profile)
const Compliance = lazy(() => import('./components/Compliance/Compliance'))
const ChatPage = lazy(() => import('./components/Chat/ChatPage'))
const AuthScreen = lazy(() => import('./components/Auth/AuthScreen'))
const RegistrationSuccess = lazy(() => import('./components/RegistrationSuccess/RegistrationSuccess'))
/* Ботът е монтиран от началото — праща въпросите, зададени без мрежа, щом
   тя се върне, — но кодът му не е нужен за първото рисуване. */
const BlagBot = lazy(() => import('./components/BlagBot/BlagBot'))

function prefetchTabs() {
  const go = () => Object.values(loadTabs).forEach((load) => load().catch(() => {}))
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2000 })
  else setTimeout(go, 300)
}

const HelpPage = lazy(() => import('./pages/HelpPage'))
const LandingPage = lazy(() => import('./components/LandingPage/LandingPage'))
const Onboarding = lazy(() => import('./components/Onboarding/Onboarding'))
const CoachPanel = lazy(() => import('./components/Coach/CoachPanel'))
const CoachMyDay = lazy(() => import('./components/Coach/CoachMyDay'))
const OrdersPanel = lazy(() => import('./components/Coach/OrdersPanel'))
const Budget = lazy(() => import('./components/Budget/Budget'))
const ShopPage = lazy(() => import('./components/Shop/ShopPage'))
const CalorieCalculator = lazy(() => import('./components/CalorieCalculator/CalorieCalculator'))
const LearnPage = lazy(() => import('./components/Learn/LearnPage'))
const PrepProtocol = lazy(() => import('./components/PrepProtocol/PrepProtocol'))
const PosingPage = lazy(() => import('./components/Posing/PosingPage'))
const TrainingCalendar = lazy(() => import('./components/TrainingCalendar/TrainingCalendar'))
const ExerciseLibrary = lazy(() => import('./components/Training/ExerciseLibrary'))
const RewardsPage = lazy(() => import('./components/Rewards/RewardsPage'))
const CheckinPage = lazy(() => import('./components/Checkin/CheckinPage'))
const SupplementsPage = lazy(() => import('./components/Supplements/SupplementsPage'))
const Explore = lazy(() => import('./components/Explore/Explore'))
const Recovery = lazy(() => import('./pages/Recovery'))
const Tasks = lazy(() => import('./components/Tasks/Tasks'))


/* „Днес“ е първият раздел и началният екран (10.12.2026, Р25): приложението
   се отваря, за да се впише нещо, и първото, което човек вижда, е какво
   следва. Потокът остава втори — място, където се ходи, не откъдето се тръгва. */
const NAV_ORDER = ['today', 'feed', 'nutrition', 'training', 'profile']
/* Треньорът отваря приложението заради клиентите си, не заради своя ден
   (10.12.2026, Р27): първият му раздел е списъкът с тях. Неговото „Днес“ е в
   менюто, при „Моето проследяване“. */
const COACH_NAV = ['clients', 'feed', 'nutrition', 'training', 'profile']

/* Кои раздели може да отвори кратък път от иконата. Отделен списък, а не
   ключовете на `pages`: там стоят и страници, които нямат смисъл като вход —
   чат без събеседник, награди, панелът на треньора. */
/* „Задачи“ и „Бюджет“ излязоха от менюто (Р25) — не са за храна и тренировки.
   Страниците и данните са на мястото си и се отварят по адрес (?tab=tasks). */
const SHORTCUT_TABS = ['today', 'nutrition', 'training', 'compliance', 'feed', 'profile', 'tasks', 'budget']


/* Чакането, докато една отложена страница пристига. Същата точка, която стои
   и докато сесията се чете — за човека това е едно и също събитие. */
function PageLoader({ children }) {
  return (
    <Suspense fallback={<div className={styles.loadingScreen}><span className={styles.loadingDot} /></div>}>
      {children}
    </Suspense>
  )
}

// Goal ids → the word the success chip shows after the calorie target.
const GOAL_KEY = { cut: 'goal.cut', maintain: 'goal.maintain', bulk: 'goal.bulk' }

function AppShell() {
  const { session, profile, loading, selectPlan, refreshProfile } = useAuth()
  const [splash, setSplash] = useState(true)
  /* Откъде тръгва приложението.
     Обикновено от фийда — но иконата на телефона вече има кратки пътища
     („Впиши храна", „Тренировка", „Навици") и те стигат дотук като ?tab=.
     Чете се веднъж, при тръгване: оттам нататък разделите са състояние, не
     адрес, и параметър, който виси в лентата, би връщал човека обратно при
     всяко презареждане. Проверката срещу списъка е задължителна — това е
     стойност от адреса, тоест може да е каквото и да е. */
  const [activeTab, setActiveTab] = useState(() => {
    const q = new URLSearchParams(window.location.search)
    /* Споделена отвън снимка е храна: разпознаването живее на ХРАНЕНЕ и
       самият екран я поема, щом се нарисува. */
    if (q.get('share') === '1') return 'nutrition'
    const want = q.get('tab')
    return SHORTCUT_TABS.includes(want) ? want : 'today'
  })
  const [slideDir, setSlideDir] = useState('up')
  const pagerRef = useRef(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showSupplementBanner, setShowSupplementBanner] = useState(false)
  // How far the side navigation has been pulled out by a finger, or null when
  // no drag is in progress and the stylesheet is in charge of its position.
  const [drawerDrag, setDrawerDrag] = useState(null)
  // Skip the landing pitch for anyone who already installed the PWA — that
  // page is a shopfront for people arriving at the website, not for someone
  // who tapped the app icon on their home screen. Both the standalone media
  // query and iOS's legacy navigator.standalone are checked because Safari
  // still uses the older flag inside home-screen PWAs.
  const [landingSeen, setLandingSeen] = useState(() => {
    if (typeof window === 'undefined') return false
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches
      || window.navigator.standalone === true
    return !!standalone
  })
  // Set to the client's name (armed) the instant the self-serve flow finishes,
  // so the success screen stands in front of the tabs for one deliberate beat.
  // null = not finishing; '' = finishing but nameless.
  const [onboardName, setOnboardName] = useState(null)
  const [authMode, setAuthMode] = useState('register')
  const [authEmail, setAuthEmail] = useState('')
  const [paymentProcessing, setPaymentProcessing] = useState(() => {
    return new URLSearchParams(window.location.search).get('payment') === 'success'
  })
  const [orderSuccessId] = useState(() =>
    new URLSearchParams(window.location.search).get('order_success') ?? null
  )
  const hiddenAtRef = useRef(null)

  // Once session + profile arrive, apply any plan chosen before registration
  useEffect(() => {
    const pending = localStorage.getItem('blag_pending_plan')
    if (pending && profile && !profile.plan) {
      selectPlan(pending).then(() => localStorage.removeItem('blag_pending_plan'))
    }
  }, [profile?.id])

  // Stripe redirect: clean URL then poll until webhook confirms subscription
  useEffect(() => {
    if (!paymentProcessing && !orderSuccessId) return
    const url = new URL(window.location.href)
    url.searchParams.delete('payment')
    url.searchParams.delete('order_success')
    window.history.replaceState({}, '', url.pathname)
    if (orderSuccessId) setActiveTab('shop')
  }, [])

  useEffect(() => {
    if (!paymentProcessing || !session) return
    const timer = setInterval(async () => {
      await refreshProfile()
    }, 3000)
    return () => clearInterval(timer)
  }, [paymentProcessing, session?.user?.id])

  useEffect(() => {
    if (paymentProcessing && profile?.stripe_subscription_id) {
      setPaymentProcessing(false)
    }
  }, [profile?.stripe_subscription_id])

  /* Кой разговор да отвори чатът. Носи се през navigate, защото пътят е
     „профил във фийда → ПИШИ → чат", а табът няма как да отгатне човека. */
  const [chatPeer, setChatPeer] = useState(null)

  /* Ботът е слой над страницата, не отделен раздел.
     Като балончетата в месинджър: разгъваш го върху това, което гледаш, и го
     свиваш обратно — страницата отдолу не си е отивала никъде и няма какво да
     се „връща". Оттам и прозрачността: фонът се вижда, за да е ясно, че
     разговорът е отгоре, а не вместо. */
  const [botOpen, setBotOpen] = useState(false)
  /* Откъде е тръгнало отварянето. Балончето се мести и слоят трябва да знае
     къде е било в мига на натискането. */
  const [botFrom, setBotFrom] = useState(null)

  const navOrder = profile?.role === 'coach' ? COACH_NAV : NAV_ORDER

  /* Треньорът каца при клиентите. Ролята идва с профила, тоест след първото
     рисуване — затова е стъпка след него, веднъж, и само ако адресът не е
     поискал друго (?tab=, споделена снимка). */
  const landed = useRef(false)
  useEffect(() => {
    if (landed.current || !profile) return
    landed.current = true
    const q = new URLSearchParams(window.location.search)
    if (profile.role === 'coach' && !q.get('tab') && q.get('share') !== '1') {
      setSlideDir('none')
      setActiveTab(t => (t === 'today' ? 'clients' : t))
    }
  }, [profile?.id, profile?.role])

  function navigate(newTab, { instant = false, peer = null, from = null } = {}) {
    if (newTab === 'chat') setChatPeer(peer)
    /* Чекмеджето и балончето искат едно и също нещо — само че ботът не е
       адрес, а слой. Прихваща се тук, за да не знае никой друг разликата. */
    if (newTab === 'bot') { setBotFrom(from); setBotOpen(true); return }
    // A swipe has already carried the page across, so replaying the entrance
    // animation would show the same move twice.
    if (instant) { setSlideDir('none'); setActiveTab(newTab); return }

    const prevIdx = navOrder.indexOf(activeTab)
    const newIdx  = navOrder.indexOf(newTab)
    if (prevIdx !== -1 && newIdx !== -1 && prevIdx !== newIdx) {
      /* И двете са в лентата — значи страницата може да пропътува разстоянието
         вместо да изплува на място. Същият ход като при суайп, само че бутнат
         от бутон. Ако пейджърът не го поеме (отворено чекмедже, изключени
         анимации), остава изплуването. */
      if (!drawerOpen && pagerRef.current?.glideTo(newTab)) return
      setSlideDir(newIdx > prevIdx ? 'right' : 'left')
    } else {
      setSlideDir('up')
    }
    setActiveTab(newTab)
  }

  usePushNotifications()
  useHideOnScroll(!drawerOpen)
  useKeyboardInset()

  const { pendingCount: supplementPending } = useSupplementsToday()

  useEffect(() => { trackPage(activeTab); setErrorScreen(activeTab) }, [activeTab])

  /* Откъде е дошъл човекът. Наградите и чекинът връщаха винаги в Профил,
     независимо дали са отворени от „Днес“, от огънчето в заглавието или от
     менюто — „назад“ водеше на място, където не си бил. */
  const cameFrom = useRef('today')
  const hereRef = useRef(activeTab)
  useEffect(() => {
    if (hereRef.current === activeTab) return
    if (!['rewards', 'checkin'].includes(hereRef.current)) cameFrom.current = hereRef.current
    hereRef.current = activeTab
  }, [activeTab])

  // A new tab starts at its top. During a swipe the incoming page is shown from
  // the top, so landing halfway down it after the finger lifts would contradict
  // what was on screen a moment earlier. Layout effect, so the jump happens
  // before the frame is painted rather than as a visible flick.
  useLayoutEffect(() => { window.scrollTo(0, 0) }, [activeTab])

  useEffect(() => {
    const handler = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now()
      } else if (document.visibilityState === 'visible' && hiddenAtRef.current) {
        const away = Date.now() - hiddenAtRef.current
        hiddenAtRef.current = null
        /* Сплашът е само за студен старт. Дотук излизаше и след половин
           минута на заден план — човек, който се връща от калкулатора или от
           чата, чакаше церемония, за да впише обяда си. */
        if (away > 5000 && supplementPending > 0) {
          setShowSupplementBanner(true)
        }
      }
    }
    document.addEventListener('visibilitychange', handler)
    return () => document.removeEventListener('visibilitychange', handler)
  }, [supplementPending])

  /* A visitor with no session is on their way to the landing page, and that
     page sells coaching — so the mark they see first is the full one. Someone
     already signed in is on their way into the app, which is BLAG. */
  /* Огънчето в лентата води насам. Слуша се тук, защото навигацията живее
     тук, а лентата се рисува от всеки екран.

     Мястото е преди първия ранен return, не при останалите помощни функции
     по-долу: там hook-ът се оказва след условен изход и React пада още при
     сплаша — тоест приложението изобщо не се появява.

     През реф, а не направо: navigate е нова функция при всяко рисуване, а
     слушател, който се сваля и качва по няколко пъти в секунда, е разход без
     полза. */
  /* Разделите от лентата се дотеглят, щом има сесия — без нея човекът е на
     началната страница или на входа и те не му трябват. */
  const signedIn = !!session
  useEffect(() => { if (signedIn) prefetchTabs() }, [signedIn])

  const navRef = useRef(navigate)
  navRef.current = navigate
  useEffect(() => {
    const go = () => navRef.current('rewards')
    /* Лицето на бота стои в заглавието на всеки екран (AppHeader) и праща
       същия вид съобщение — с мястото си, за да тръгне полетът оттам. */
    const bot = (e) => navRef.current('bot', { from: e.detail?.from ?? null })
    window.addEventListener('blag:open-rewards', go)
    window.addEventListener('blag:open-bot', bot)
    return () => {
      window.removeEventListener('blag:open-rewards', go)
      window.removeEventListener('blag:open-bot', bot)
    }
  }, [])

  /* Сплашът е слой над приложението, не вместо него.
     Дотук го заместваше: докато течеше, приложението не съществуваше и
     данните тръгваха чак след него — 3,8 s чакане отгоре на зареждането.
     Сега то се рисува и тегли отдолу, а при връщане след половин минута
     не се демонтира — разделът, превъртането и написаното си стоят. */
  const splashLayer = splash && (
    <Splash coaching={!session} onDone={() => {
      setSplash(false)
      /* Наградите чакат този миг.
         Поздравът за деня се печели при зареждане, тоест докато сплашът още
         покрива екрана — а лентата живее три секунди и изтичаше зад него.
         Печелеше се, пишеше се в паметта като видяна и никой не я виждаше. */
      window.dispatchEvent(new CustomEvent('blag:app-visible'))
      if (supplementPending > 0) {
        setTimeout(() => setShowSupplementBanner(true), 1500)
      }
    }} />
  )

  return (
    <>
      {shellBody()}
      {splashLayer}
    </>
  )

  /* Каквото се вижда под сплаша — същите изходи като преди, по ред. */
  function shellBody() {
    if (loading) {
      return (
        <div className={styles.loadingScreen}>
          <span className={styles.loadingDot} />
        </div>
      )
    }

    // Nobody is asked to pick a plan before they have seen the product — the
    // choice happens after signup, where the free tier is the obvious default.
    if (!session) {
      if (!landingSeen) {
        return (
          <PageLoader>
            <LandingPage
              onContinue={typed => {
                if (typeof typed === 'string') setAuthEmail(typed)
                setAuthMode('register'); setLandingSeen(true)
              }}
              onLogin={() => { setAuthMode('login'); setLandingSeen(true) }}
            />
          </PageLoader>
        )
      }
      return <PageLoader><AuthScreen initialMode={authMode} initialEmail={authEmail} onBack={() => setLandingSeen(false)} /></PageLoader>
    }

    // Session known but profile not yet fetched — keep showing the loader
    if (!profile) {
      return (
        <div className={styles.loadingScreen}>
          <span className={styles.loadingDot} />
        </div>
      )
    }

    const isCoach = profile.role === 'coach'

    // Checked before the onboarding gate and the tabs both: once the self-serve
    // flow arms this, the success screen owns the view until the client taps in —
    // even while the save is still settling and onboarding_done flips underneath.
    if (onboardName !== null && !isCoach) {
      return (
        <PageLoader>
          <RegistrationSuccess
            name={onboardName}
            calories={profile.calories}
            goal={GOAL_KEY[profile.goal] ? tr(GOAL_KEY[profile.goal]) : undefined}
            ready={profile.onboarding_done}
            onEnter={() => setOnboardName(null)}
          />
        </PageLoader>
      )
    }

    if (!isCoach && !profile.onboarding_done) {
      /* Кой е с треньор се решава на едно място — виж utils/plans. Останалите
         минават през самостоятелния поток, който свършва с офертата. */
      const coached = isCoached(profile)
      return (
        <PageLoader>
          <Onboarding
            isCoachingIntake={coached}
            onComplete={name => setOnboardName(name || '')}
            onError={() => setOnboardName(null)}
          />
        </PageLoader>
      )
    }

    // Nothing is sold by card here. PRO is arranged with the coach, who approves
    // the application himself — so no payment wall stands in anybody's way.

    if (paymentProcessing) {
      return (
        <div className={styles.loadingScreen}>
          <span className={styles.loadingDot} />
          <p style={{ fontFamily: 'var(--font-body)', fontSize: '0.8rem', color: 'var(--muted)', marginTop: 16 }}>
            {tr('payment.confirming')}
          </p>
        </div>
      )
    }

    const openMenu = () => setDrawerOpen(true)

    const pages = {
      feed:       <FeedPage onNavigate={navigate} onMenuOpen={openMenu} />,
      today:      <TodayDashboard onNavigate={navigate} onMenuOpen={openMenu} />,
      nutrition:  <NutritionCards onNavigate={navigate} onMenuOpen={openMenu} />,
      compliance: <Compliance onMenuOpen={openMenu} />,
      training:   <Training onMenuOpen={openMenu} onNavigate={navigate} />,
      recovery:   <Recovery onMenuOpen={openMenu} />,
      profile:    <Profile onMenuOpen={openMenu} onNavigate={navigate} />,
      clients:    <CoachPanel onMenuOpen={openMenu} />,
      coachday:   <CoachMyDay onMenuOpen={openMenu} />,
      explore:    <Explore onMenuOpen={openMenu} />,
      calendar:   <TrainingCalendar onMenuOpen={openMenu} />,
      /* Заготовките за заместване на упражнение в дневника. */
      library:    <ExerciseLibrary onMenuOpen={openMenu} />,
      learn:      <LearnPage onMenuOpen={openMenu} />,
      chat:       <ChatPage peerId={chatPeer} key={chatPeer || 'list'} onMenuOpen={openMenu} />,
      rewards:    <RewardsPage onBack={() => setActiveTab(cameFrom.current)} />,
      budget:     <Budget onMenuOpen={openMenu} />,
      tasks:      <Tasks onMenuOpen={openMenu} />,
      protocol:   <PrepProtocol onMenuOpen={openMenu} />,
      /* Чекинът е седмичен, не всекидневен — затова не е таб, а страница, до
         която се стига от Профил и от лентата, когато се дължи. */
      checkin:    <CheckinPage onBack={() => setActiveTab(cameFrom.current)} />,
      posing:       <PosingPage onMenuOpen={openMenu} />,
      supplements:  <SupplementsPage onMenuOpen={openMenu} />,
      shop:         isCoach ? <ShopPage initialOrderSuccess={!!orderSuccessId} onMenuOpen={openMenu} /> : null,
      orders:       <OrdersPanel onMenuOpen={openMenu} />,
    }

    return (
      <div className={styles.shell}>
        {/* На „Днес“ добавките са карта на самия екран; лента отгоре, която
            казва същото и покрива заглавието, е излишна там. */}
        {/* И на самата страница с добавките: там списъкът е пред очите. */}
        {!isCoach && showSupplementBanner && supplementPending > 0 && activeTab !== 'supplements'
          && !(activeTab === 'today' && todayLayout(profile.dashboard_cards).visible.includes('supplements')) && (
          <SupplementBanner
            count={supplementPending}
            onNavigate={() => { setActiveTab('supplements'); setShowSupplementBanner(false) }}
            onDismiss={() => setShowSupplementBanner(false)}
          />
        )}
        <NavDrawer
          open={drawerOpen}
          dragPx={drawerDrag}
          onClose={() => setDrawerOpen(false)}
          activeTab={activeTab}
          onTabChange={navigate}
          isCoach={isCoach}
          supplementPending={!isCoach ? supplementPending : 0}
        />

        <UpdateBanner />
        <OutboxBanner />
        <NotificationPrompt />
        <main className={styles.content}>
          <SwipePager
            ref={pagerRef}
            order={navOrder}
            active={activeTab}
            onChange={navigate}
            /* При клиентите плъзгането настрани е изключено: картонът на
               клиент има свои ленти и графики, които се плъзгат, и замах по
               тях не бива да сменя раздела. */
            enabled={!drawerOpen && navOrder.includes(activeTab) && activeTab !== 'clients'}
            onEdgePull={setDrawerDrag}
            onEdgeEnd={shouldOpen => { setDrawerDrag(null); setDrawerOpen(shouldOpen) }}
            /* Предпазителят е около една страница, не около приложението:
               гръмнал екран не бива да отнася навигацията със себе си —
               останалите табове работят и човекът има къде да отиде. */
            render={tab => (
              <div key={tab} className={styles.page} data-dir={tab === activeTab ? slideDir : 'none'}>
                <ErrorBoundary key={tab}>
                  <PageLoader>{pages[tab] ?? null}</PageLoader>
                </ErrorBoundary>
              </div>
            )}
          />
        </main>
        <Suspense fallback={null}>
        <BlagBot open={botOpen} from={botFrom} onClose={() => setBotOpen(false)} />
      </Suspense>

        {/* На екрана на бота лентата се прибира.
            Разговорът иска цялата височина: с клавиатура отгоре и лента отдолу
            за самите реплики остават шейсет пиксела. А и лентата е за „къде да
            отида", докато тук човек е дошъл да остане. Изходът е менюто в
            заглавието — същият, който отваря и всяка друга страница. */}
        {activeTab !== 'bot' && (
          <BottomNav
            activeTab={activeTab}
            onTabChange={navigate}
            isCoach={isCoach}
          />
        )}
      </div>
    )
  }
}

export default function App() {
  if (window.location.pathname === '/help') return <PageLoader><HelpPage /></PageLoader>
  /* Password recovery — линкът от 'забравена парола' писмото носи session
     token в URL fragment-а и трябва да падне на дедициран екран за нова
     парола, не на onboarding gate-а на AppShell. Стои вътре в providers
     защото ползва t() и supabase-js. */
  if (window.location.pathname === '/reset-password') {
    return (
      <SettingsProvider>
        <ResetPasswordPage />
      </SettingsProvider>
    )
  }
  return (
    <SettingsProvider>
      <AuthProvider>
        {/* Наградите стоят над цялото приложение, защото се печелят навсякъде
            в него — виж RewardsContext. */}
        <RewardsProvider>
          <AppShell />
        </RewardsProvider>
      </AuthProvider>
    </SettingsProvider>
  )
}
