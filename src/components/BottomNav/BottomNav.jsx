import { useSettings } from '../../contexts/SettingsContext'
import { haptic } from '../../lib/haptics'
import styles from './BottomNav.module.css'

const NutritionIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
)

const TrainingIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="8" y1="12" x2="16" y2="12" />
    <line x1="5" y1="9"  x2="5"  y2="15" />
    <line x1="19" y1="9" x2="19" y2="15" />
    <line x1="3" y1="10" x2="3"  y2="14" />
    <line x1="21" y1="10" x2="21" y2="14" />
    <line x1="3" y1="12" x2="5"  y2="12" />
    <line x1="19" y1="12" x2="21" y2="12" />
  </svg>
)

const ProfileIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
  </svg>
)

/* Две глави, не календар: мястото вече не е ден, а зала. */
const FeedIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="9" cy="8" r="3" />
    <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
    <circle cx="17.5" cy="9.5" r="2.2" />
    <path d="M15.6 20c0-2.6 1.7-4.2 3.9-4.2 1 0 1.9.3 2.5.9" />
  </svg>
)

/* Слънце над хоризонт: денят, не таблото. */
const TodayIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 18a5 5 0 0 0-10 0" />
    <line x1="12" y1="9" x2="12" y2="5" />
    <line x1="4.2" y1="10.2" x2="5.6" y2="11.6" />
    <line x1="1" y1="18" x2="3" y2="18" />
    <line x1="21" y1="18" x2="23" y2="18" />
    <line x1="18.4" y1="11.6" x2="19.8" y2="10.2" />
    <line x1="3" y1="22" x2="21" y2="22" />
  </svg>
)

const LEFT_TABS  = [
  { id: 'today',     key: 'nav.today',     Icon: TodayIcon     },
  { id: 'feed',      key: 'nav.feed',      Icon: FeedIcon      },
  { id: 'nutrition', key: 'nav.nutrition', Icon: NutritionIcon },
]
const RIGHT_TABS = [
  { id: 'training', key: 'nav.training', Icon: TrainingIcon },
  { id: 'profile',  key: 'nav.profile',  Icon: ProfileIcon  },
]


/* Четири точки — за страница, която не е в лентата (чат, награди…): там
   сгънатото кръгче няма чий знак да носи. */
const MoreIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="8" cy="8" r="1.6" /><circle cx="16" cy="8" r="1.6" />
    <circle cx="8" cy="16" r="1.6" /><circle cx="16" cy="16" r="1.6" />
  </svg>
)

const ALL_TABS = [...LEFT_TABS, ...RIGHT_TABS]

const ClientsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <line x1="8" y1="8" x2="16" y2="8" />
    <line x1="8" y1="12" x2="16" y2="12" />
    <line x1="8" y1="16" x2="13" y2="16" />
  </svg>
)
/* Треньорът: списъкът с клиентите на мястото на „Днес“ (Р27). */
const COACH_TABS = [{ id: 'clients', key: 'nav.clients', Icon: ClientsIcon }, ...ALL_TABS.slice(1)]

/**
 * Долната лента.
 *
 * Докато се чете надолу, тя се сгъва в малко кръгче долу вляво — носи знака
 * на отворения раздел, за да личи къде си. Разгъва се при най-малкото
 * превъртане нагоре или при натискане на кръгчето. Кога е сгъната решава
 * useHideOnScroll (атрибутът `data-nav` на <html>), не състояние тук: иначе
 * всяко превъртане би рисувало лентата наново.
 */
export default function BottomNav({ activeTab, onTabChange, isCoach = false }) {
  const { t } = useSettings()
  return (
    <NavBar
      tabs={(isCoach ? COACH_TABS : ALL_TABS).map((tab) => ({ ...tab, label: t(tab.key) }))}
      activeTab={activeTab}
      onTabChange={onTabChange}
      labels={{ nav: t('nav.mainNav'), show: t('nav.showNav') }}
    />
  )
}

/**
 * Самата лента, без приложението около нея.
 *
 * Отделена, за да я носи и страница без SettingsContext (таблото /invest/) —
 * същото стъкло, същото сгъване, същите знаци, а не втора лента, която след
 * месец изглежда малко иначе. Надписите идват готови.
 *
 * tabs: [{ id, label, Icon }]
 */
export function NavBar({ tabs, activeTab, onTabChange, labels }) {
  const current = tabs.find(tab => tab.id === activeTab)
  const FoldIcon = current?.Icon ?? MoreIcon

  function unfold() {
    haptic('tap')
    delete document.documentElement.dataset.nav
  }

  return (
    <>
      {/* Сгънатата лента */}
      <button
        className={styles.fold}
        onClick={unfold}
        aria-label={labels.show}
        type="button"
      >
        <FoldIcon />
      </button>

      {/* ── Main nav pill ── */}
      <nav
        className={styles.nav}
        role="navigation"
        aria-label={labels.nav}
      >
        {tabs.map(tab => (
          <button
            key={tab.id}
            className={`${styles.tab} ${activeTab === tab.id ? styles.active : ''}`}
            onClick={() => { haptic('nav'); onTabChange(tab.id) }}
            aria-label={tab.label}
            /* Кой раздел е отворен, казано и с думи. Дотук го казваше само
               овалът отдолу — тоест на човек, който гледа. */
            aria-current={activeTab === tab.id ? 'page' : undefined}
            type="button"
          >
            <span className={styles.iconWrap}><tab.Icon /></span>
            <span className={styles.label}><span>{tab.label}</span></span>
          </button>
        ))}
      </nav>
    </>
  )
}
