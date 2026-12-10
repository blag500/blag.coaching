import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import styles from './ActivityCalendar.module.css'
import { useSettings } from '../../contexts/SettingsContext'
import { loc } from '../../utils/locale'
import Pictogram from '../Pictogram/Pictogram'
import { localISO } from '../../utils/date'

const CATEGORIES = [
  { key: 'training', color: 'var(--accent)', labelKey: 'ac.training', icon: 'training' },
  { key: 'food',     color: '#66BB6A', labelKey: 'ac.food',   icon: 'kcal' },
  { key: 'habits',   color: '#4FC3F7', labelKey: 'ac.habits', icon: 'check' },
  { key: 'weight',   color: '#F06292', labelKey: 'ac.weight', icon: 'weight' },
  { key: 'sleep',    color: '#CE93D8', labelKey: 'ac.sleep',  icon: 'sleep' },
]


/* Преливка, не плосък цвят — както в календара на навиците.
   Тук мярката е друга: от петте неща, които денят може да носи (тренировка,
   хранене, навици, тегло, сън), колко наистина ги има. */
function heatColor(count) {
  if (count === 0) return 'var(--surface-2)'
  const top = [0, 0.26, 0.44, 0.62, 0.80, 1][count] ?? 1
  const bot = Math.max(top - 0.26, 0.08)
  return `linear-gradient(160deg, rgba(var(--accent-rgb),${top}), rgba(var(--accent-rgb),${bot}))`
}

/* Плоският вариант — за квадратчетата в легендата, където преливка върху
   петнайсет пиксела не се чете. */
function heatFlat(count) {
  if (count === 0) return 'var(--surface-2)'
  return `rgba(var(--accent-rgb),${[0, 0.26, 0.44, 0.62, 0.80, 1][count] ?? 1})`
}

export default function ActivityCalendar() {
  const { t, lang } = useSettings()
  const { user } = useAuth()
  const today = localISO()

  const [year,        setYear]        = useState(() => new Date().getFullYear())
  const [month,       setMonth]       = useState(() => new Date().getMonth())
  const [actMap,      setActMap]      = useState(new Map())
  const [selectedDay, setSelectedDay] = useState(null)
  /* Докато седемте заявки не се върнат, празният месец не е празен, а
     неизвестен — а календар, който за миг казва „нищо не си правил", е
     по-лош от календар, който още не казва нищо. */
  const [loading,     setLoading]     = useState(true)

  useEffect(() => {
    if (!user) return
    setLoading(true)
    const mm   = String(month + 1).padStart(2, '0')
    const from = `${year}-${mm}-01`
    const last = new Date(year, month + 1, 0).getDate()
    const to   = `${year}-${mm}-${String(last).padStart(2, '0')}`

    Promise.all([
      supabase.from('food_logs')          .select('date').eq('user_id', user.id).gte('date', from).lte('date', to),
      supabase.from('workout_completions').select('completed_date').eq('user_id', user.id).gte('completed_date', from).lte('completed_date', to),
      supabase.from('habit_completions')  .select('date, completed').eq('user_id', user.id).gte('date', from).lte('date', to),
      supabase.from('weight_logs')        .select('date').eq('user_id', user.id).gte('date', from).lte('date', to),
      supabase.from('form_checkins')      .select('date').eq('user_id', user.id).gte('date', from).lte('date', to).not('weight_kg', 'is', null),
      supabase.from('sleep_logs')         .select('date').eq('user_id', user.id).gte('date', from).lte('date', to).not('duration_hours', 'is', null),
      supabase.from('form_checkins')      .select('date').eq('user_id', user.id).gte('date', from).lte('date', to).not('sleep_hours', 'is', null),
    ]).then(([food, training, habits, weight, checkinWeight, sleepLog, checkinSleep]) => {
      const map = new Map()
      const ensure = d => {
        if (!map.has(d)) map.set(d, { food: false, training: false, habits: false, weight: false, sleep: false })
        return map.get(d)
      }

      food.data?.forEach(({ date })                  => { ensure(date).food     = true })
      training.data?.forEach(({ completed_date: d }) => { ensure(d).training   = true })
      weight.data?.forEach(({ date })                => { ensure(date).weight   = true })
      checkinWeight.data?.forEach(({ date })         => { ensure(date).weight   = true })
      sleepLog.data?.forEach(({ date })              => { ensure(date).sleep    = true })
      checkinSleep.data?.forEach(({ date })          => { ensure(date).sleep    = true })

      const habitCount = {}
      habits.data?.forEach(({ date, completed }) => {
        habitCount[date] = (habitCount[date] || 0) + (completed ? 1 : 0)
      })
      Object.entries(habitCount).forEach(([date, n]) => {
        if (n > 0) ensure(date).habits = true
      })

      setActMap(map)
      setLoading(false)
    })
  }, [user?.id, year, month])

  const { startOffset, daysInMonth } = useMemo(() => {
    const first = new Date(year, month, 1).getDay()
    return {
      startOffset: (first + 6) % 7,
      daysInMonth: new Date(year, month + 1, 0).getDate(),
    }
  }, [year, month])

  const monthStats = useMemo(() => {
    let training = 0, food = 0, habits = 0, activeDays = 0
    actMap.forEach(act => {
      const anyActive = Object.values(act).some(Boolean)
      if (anyActive) activeDays++
      if (act.training) training++
      if (act.food) food++
      if (act.habits) habits++
    })
    return { training, food, habits, activeDays }
  }, [actMap])

  function prevMonth() {
    setSelectedDay(null)
    if (month === 0) { setYear(y => y - 1); setMonth(11) }
    else setMonth(m => m - 1)
  }
  function nextMonth() {
    setSelectedDay(null)
    if (month === 11) { setYear(y => y + 1); setMonth(0) }
    else setMonth(m => m + 1)
  }

  const monthName = new Date(year, month, 1).toLocaleString(loc(), { month: 'long' })

  const cells = Array.from({ length: startOffset + daysInMonth }, (_, i) => {
    if (i < startOffset) return null
    const day     = i - startOffset + 1
    const mm      = String(month + 1).padStart(2, '0')
    const dd      = String(day).padStart(2, '0')
    const dateStr = `${year}-${mm}-${dd}`
    const act     = actMap.get(dateStr) || {}
    const count   = Object.values(act).filter(Boolean).length
    return { day, dateStr, act, count, isToday: dateStr === today, isFuture: dateStr > today }
  })

  const selAct = selectedDay ? (actMap.get(selectedDay) || {}) : null

  return (
    <div>
      {/* Monthly stats */}
      <div className={styles.stats}>
        <StatChip icon="calendar" value={monthStats.activeDays} label={t('ac.activeDays')} />
        <StatChip icon="training" value={monthStats.training}   label={t('ac.workouts')} />
        <StatChip icon="kcal" value={monthStats.food}       label={t('ac.foodDays')} />
        <StatChip icon="check" value={monthStats.habits}     label={t('ac.habitDays')} />
      </div>

      {/* Month navigation */}
      <div className={styles.header}>
        <button className={styles.navBtn} onClick={prevMonth} type="button">‹</button>
        <span className={styles.monthLabel}>{monthName.toUpperCase()} {year}</span>
        <button className={styles.navBtn} onClick={nextMonth} type="button">›</button>
      </div>

      {/* Weekday labels */}
      <div className={styles.weekdays}>
        {[0, 1, 2, 3, 4, 5, 6].map(i => <span key={i} className={styles.weekday}>{t(`daysMon.${i}`)}</span>)}
      </div>

      {/* Calendar grid */}
      <div className={styles.grid}>
        {cells.map((cell, i) => {
          if (!cell) return <div key={`e-${i}`} />
          const { day, dateStr, count, isToday, isFuture } = cell
          return (
            <button
              key={dateStr}
              type="button"
              className={[
                styles.cell,
                isToday  ? styles.todayCell    : '',
                isFuture ? styles.futureCell   : '',
                loading && !isFuture ? styles.waiting : '',
                selectedDay === dateStr ? styles.selectedCell : '',
              ].join(' ')}
              onClick={() => setSelectedDay(selectedDay === dateStr ? null : dateStr)}
              /* Днешният ден си носи фона от стила, за да няма нужда после да
                 се надвиква с !important. */
              style={isToday ? undefined : {
                background: isFuture || loading ? 'var(--surface-2)' : heatColor(count),
              }}
            >
              <span className={styles.dayNum}>{day}</span>
              {/* Денят, в който всичките пет са налице, носи отметка. Цветът
                  различава четири от пет само когато двата дни стоят един до
                  друг; знакът го казва и на ден, който стои сам. */}
              {!isFuture && !loading && count === 5 && (
                <span className={styles.cellCheck}><Pictogram name="check" size={9} /></span>
              )}
            </button>
          )
        })}
      </div>

      {/* Heat legend */}
      <div className={styles.heatLegend}>
        <span className={styles.heatLegendLabel}>{t('ac.legendLow')}</span>
        {[1, 2, 3, 4, 5].map(n => (
          <span key={n} className={styles.heatSwatch} style={{ background: heatFlat(n) }} />
        ))}
        <span className={styles.heatLegendLabel}>{t('ac.legendHigh')}</span>
      </div>

      {/* Day detail panel */}
      {selectedDay && selAct && (
        <div className={styles.detail}>
          <p className={styles.detailDate}>
            {new Date(selectedDay + 'T12:00').toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          {Object.values(selAct).every(v => !v) ? (
            <p className={styles.detailEmpty}>{t('ac.detailEmpty')}</p>
          ) : (
            <div className={styles.detailRow}>
              {CATEGORIES.map(({ key, color, labelKey, icon }) =>
                selAct[key] ? (
                  <span key={key} className={styles.detailBadge} style={{ borderColor: color + '55', color }}>
                    <Pictogram name={icon} size={13} /> {t(labelKey)}
                  </span>
                ) : null
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function StatChip({ icon, value, label }) {
  return (
    <div className={styles.statChip}>
      <span className={styles.statEmoji}><Pictogram name={icon} size={15} /></span>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  )
}
