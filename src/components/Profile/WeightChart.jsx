import { useState } from 'react'
import { smoothPath } from '../../utils/smoothPath'
import styles from './WeightChart.module.css'
import { useSettings } from '../../contexts/SettingsContext'
import { localISOOffset } from '../../utils/date'

const RANGES = [
  { key: '2W',  labelKey: 'wc.range2w',  days: 14  },
  { key: '1M',  labelKey: 'wc.range1m',  days: 30  },
  { key: '3M',  labelKey: 'wc.range3m',  days: 90  },
  { key: 'ALL', labelKey: 'wc.rangeAll', days: null },
]

const W = 300
const H = 160
const PAD_L = 38
const PAD_R = 10
const PAD_T = 14
const PAD_B = 24

export default function WeightChart({ weights, targetWeight, gradId = 'wcGrad', range: rangeProp, onRange: onRangeProp }) {
  const { t } = useSettings()
  const [rangeInternal, setRangeInternal] = useState('1M')
  const range    = rangeProp    ?? rangeInternal
  const setRange = onRangeProp  ?? setRangeInternal

  const rangeObj = RANGES.find(r => r.key === range)
  const cutoff = rangeObj.days
    ? localISOOffset(-rangeObj.days)
    : null
  const data = cutoff ? weights.filter(w => w.date >= cutoff) : weights

  const chartW = W - PAD_L - PAD_R
  const chartH = H - PAD_T - PAD_B

  if (data.length < 2) {
    return (
      <div className={styles.wrap}>
        <RangePills range={range} onRange={setRange} />
        <p className={styles.empty}>{t('wc.empty')}</p>
      </div>
    )
  }

  const vals = data.map(d => d.kg)
  const minKg = Math.min(...vals, targetWeight ?? Infinity)
  const maxKg = Math.max(...vals, targetWeight ?? -Infinity)
  const pad = Math.max((maxKg - minKg) * 0.15, 1)
  const minVal = minKg - pad
  const maxVal = maxKg + pad
  const rangeVal = maxVal - minVal

  function toX(i) {
    return PAD_L + (i / (data.length - 1)) * chartW
  }
  function toY(kg) {
    return PAD_T + (1 - (kg - minVal) / rangeVal) * chartH
  }

  const points = data.map((d, i) => ({ x: toX(i), y: toY(d.kg), ...d }))
  const last = points[points.length - 1]

  const linePath = smoothPath(points)
  const areaPath = `${linePath} L${last.x},${H - PAD_B} L${points[0].x},${H - PAD_B} Z`

  const yTicks = []
  for (let i = 0; i <= 3; i++) {
    const kg = minVal + (i / 3) * rangeVal
    yTicks.push({ kg: Math.round(kg * 10) / 10, y: toY(kg) })
  }

  const n = data.length
  const xLabelIdxs = n <= 3
    ? [...Array(n).keys()]
    : [0, Math.round((n - 1) / 2), n - 1]

  const goalY = targetWeight != null ? toY(targetWeight) : null
  const goalInRange = goalY != null && goalY >= PAD_T && goalY <= H - PAD_B

  const lastKg   = data[data.length - 1].kg
  const prevKg   = data.length >= 2 ? data[data.length - 2].kg : null
  const delta    = prevKg != null ? Math.round((lastKg - prevKg) * 10) / 10 : null
  const deltaPos = delta != null && delta > 0
  const deltaNeg = delta != null && delta < 0

  return (
    <div className={styles.wrap}>
      <div className={styles.statRow}>
        <div className={styles.stat}>
          <span className={styles.statLabel}>{t('wc.current')}</span>
          <span className={styles.statVal}>{t('wc.kg', { n: lastKg })}</span>
        </div>
        {delta != null && (
          <div className={styles.stat}>
            <span className={styles.statLabel}>{t('wc.change')}</span>
            <span className={`${styles.statVal} ${deltaPos ? styles.statPos : deltaNeg ? styles.statNeg : ''}`}>
              {t('wc.delta', { sign: delta > 0 ? '+' : '', n: delta })}
            </span>
          </div>
        )}
        {targetWeight != null && (
          <div className={styles.stat}>
            <span className={styles.statLabel}>{t('wc.goal')}</span>
            <span className={styles.statVal}>{t('wc.kg', { n: targetWeight })}</span>
          </div>
        )}
      </div>
      <RangePills range={range} onRange={setRange} />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   style={{ stopColor: 'var(--accent)', stopOpacity: 0.28 }} />
            <stop offset="100%" style={{ stopColor: 'var(--accent)', stopOpacity: 0 }} />
          </linearGradient>
        </defs>

        {yTicks.map((t, i) => (
          <g key={i}>
            <line
              x1={PAD_L} y1={t.y} x2={W - PAD_R} y2={t.y}
              stroke="rgba(255,255,255,0.05)" strokeWidth="1"
            />
            <text x={PAD_L - 5} y={t.y + 3} fontSize="7.5" fill="#666" textAnchor="end">
              {t.kg}
            </text>
          </g>
        ))}

        {goalInRange && (
          <>
            <line
              x1={PAD_L} y1={goalY} x2={W - PAD_R} y2={goalY}
              style={{ stroke: 'var(--accent)' }} strokeWidth="1.2" strokeDasharray="5,4" opacity="0.5"
            />
            <text x={W - PAD_R + 2} y={goalY + 3} fontSize="7" style={{ fill: 'var(--accent)' }} opacity="0.7">{t('wc.goalTick')}</text>
          </>
        )}

        <path d={areaPath} fill={`url(#${gradId})`} />

        <path
          d={linePath}
          fill="none"
          style={{ stroke: 'var(--accent)' }}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <circle cx={last.x} cy={last.y} r="7" fill="none" style={{ stroke: 'var(--accent)' }} strokeOpacity="0.22" strokeWidth="2" />
        <circle cx={last.x} cy={last.y} r="3.5" style={{ fill: 'var(--accent)' }} />

        {xLabelIdxs.map(idx => (
          <text
            key={idx}
            x={toX(idx)}
            y={H - 5}
            fontSize="7.5"
            fill="#666"
            textAnchor={idx === 0 ? 'start' : idx === n - 1 ? 'end' : 'middle'}
          >
            {data[idx].date.slice(5)}
          </text>
        ))}
      </svg>
    </div>
  )
}

function RangePills({ range, onRange }) {
  const { t } = useSettings()
  return (
    <div className={styles.pills}>
      {RANGES.map(r => (
        <button
          key={r.key}
          className={`${styles.pill} ${range === r.key ? styles.pillActive : ''}`}
          onClick={() => onRange(r.key)}
          type="button"
        >
          {t(r.labelKey)}
        </button>
      ))}
    </div>
  )
}
