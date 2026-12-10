import { useState, useEffect, useRef } from 'react'
import styles from './DatePicker.module.css'
import { useSettings } from '../../contexts/SettingsContext'
import { loc } from '../../utils/locale'
import DateArc from './DateArc'
import { localISO } from '../../utils/date'

function todayStr() {
  return localISO()
}

/**
 * @param marks  ден → 1 (има нещо) | 2 (стигната цел). Календарът без тях е
 *               линийка: всички дни изглеждат еднакво и нищо в него не е твое.
 */
export default function DatePicker({ selectedDate, onChange, marks = {} }) {
  const { t } = useSettings()
  const [showCal, setShowCal] = useState(false)
  const wrapRef = useRef(null)

  function selectDate(dateStr) {
    onChange(dateStr)
    setShowCal(false)
  }

  useEffect(() => {
    if (!showCal) return
    function handlePointer(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setShowCal(false)
      }
    }
    document.addEventListener('pointerdown', handlePointer)
    return () => document.removeEventListener('pointerdown', handlePointer)
  }, [showCal])

  const today = todayStr()
  const isToday = selectedDate === today

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <DateArc
        selectedDate={selectedDate}
        today={today}
        onChange={onChange}
        calOpen={showCal}
        marks={marks}
        onOpenMonth={() => setShowCal(v => !v)}
      >
        {/* Връщането към днес се показва само когато си някъде другаде —
            иначе е бутон, който не води наникъде. */}
        {!isToday && (
          <button
            className={styles.backToToday}
            onClick={() => { onChange(today); setShowCal(false) }}
            type="button"
          >
            {t('dp.today')}
          </button>
        )}
      </DateArc>
      {showCal && <MiniCal selectedDate={selectedDate} onSelect={selectDate} marks={marks} />}
    </div>
  )
}

function MiniCal({ selectedDate, onSelect, marks = {} }) {
  const { t } = useSettings()
  const today = todayStr()
  const init = new Date(selectedDate + 'T12:00:00')
  const [year, setYear] = useState(init.getFullYear())
  const [month, setMonth] = useState(init.getMonth())

  const startOffset = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < startOffset; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)

  function prev() {
    const d = new Date(year, month - 1, 1)
    setYear(d.getFullYear()); setMonth(d.getMonth())
  }
  function next() {
    const d = new Date(year, month + 1, 1)
    setYear(d.getFullYear()); setMonth(d.getMonth())
  }

  const monthLabel = new Date(year, month, 1).toLocaleDateString(loc(), { month: 'long', year: 'numeric' })

  return (
    <div className={styles.calWrap}>
      <div className={styles.calHeader}>
        <button className={styles.calNavBtn} onClick={prev} type="button">‹</button>
        <span className={styles.calMonthLabel}>{monthLabel}</span>
        <button className={styles.calNavBtn} onClick={next} type="button">›</button>
      </div>
      <div className={styles.calGrid}>
        {[0, 1, 2, 3, 4, 5, 6].map(i => t(`daysMon.${i}`)).map(d => (
          <span key={d} className={styles.calWeekDay}>{d}</span>
        ))}
        {cells.map((day, i) => {
          if (!day) return <span key={`e-${i}`} />
          const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const isFuture = dateStr > today
          const isSelected = dateStr === selectedDate
          const isToday = dateStr === today
          return (
            <button
              key={dateStr}
              className={[
                styles.calDay,
                !isSelected && marks[dateStr] === 1 ? styles.calDaySome : '',
                !isSelected && marks[dateStr] === 2 ? styles.calDayFull : '',
                isSelected ? styles.calDaySelected : '',
                isToday && !isSelected ? styles.calDayToday : '',
                isFuture && !isSelected ? styles.calDayFuture : '',
              ].join(' ')}
              onClick={() => onSelect(dateStr)}
              type="button"
            >
              {/* Дотук под числото стоеше точка. Сега самата клетка носи
                  колко има в този ден — редицата се чете отдалеч, а не се
                  чака окото да намери четири пиксела под всяко число. */}
              {day}
            </button>
          )
        })}
      </div>
    </div>
  )
}
