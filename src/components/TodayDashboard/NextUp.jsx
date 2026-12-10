import { useSettings } from '../../contexts/SettingsContext'
import { haptic } from '../../lib/haptics'
import Pictogram from '../Pictogram/Pictogram'
import styles from './NextUp.module.css'

const ICON = {
  checkin: 'camera', weigh: 'weight', firstMeal: 'meal', train: 'training',
  eat: 'meal', habits: 'check', done: 'check',
}

/**
 * „Следва“ — първото нещо на „Днес“.
 *
 * Едно действие, с думи, и цялата карта е бутонът. Какво да е то решава
 * nextAction(); тук само се изписва. Докато данните идват, картата държи
 * мястото си празна — грешна подкана за половин секунда е по-лошо от никаква.
 */
export default function NextUp({ action, ready, onGo }) {
  const { t } = useSettings()

  if (!ready) return <div className={`${styles.card} ${styles.waiting}`} aria-hidden="true" />

  const { id } = action
  const title = t(`next.${id}.title`, action)
  let sub
  if (id === 'eat') sub = action.protein > 0 ? t('next.eat.subProtein', action) : t('next.eat.sub')
  else if (id === 'habits') sub = action.names.join(' · ')
  else if (id === 'train') sub = action.last ? t('next.train.subLast', { last: action.last }) : t('next.train.sub')
  else sub = t(`next.${id}.sub`)

  const body = (
    <>
      <span className={styles.icon} aria-hidden="true"><Pictogram name={ICON[id]} size={20} /></span>
      <span className={styles.text}>
        <span className={styles.eyebrow}>{t(id === 'done' ? 'next.eyebrowDone' : 'next.eyebrow')}</span>
        <span className={styles.title}>{title}</span>
        <span className={styles.sub}>{sub}</span>
      </span>
      {action.go && (
        <span className={styles.go} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 6 15 12 9 18" />
          </svg>
        </span>
      )}
    </>
  )

  if (!action.go) return <div className={`${styles.card} ${styles.done}`} data-next={id}>{body}</div>

  return (
    <button
      type="button"
      className={styles.card}
      data-next={id}
      onClick={() => { haptic('tap'); onGo(action.go) }}
    >
      {body}
    </button>
  )
}
