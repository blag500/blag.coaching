import { useState, useEffect, useRef } from 'react'
import EstimateFlag from '../EstimateFlag/EstimateFlag'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useSettings } from '../../contexts/SettingsContext'
import { searchFoods } from '../../utils/openFoodFacts'
import { arrivedFromShare, takeSharedPhoto, clearShareParam } from '../../lib/sharedPhoto'
import RecipeList from '../Recipes/RecipeList'
import CarryDay from './CarryDay'
import BarcodeScanner from './BarcodeScanner'
import DraftMode from './DraftMode'
import HistoryMode from './HistoryMode'
import MealPicker from './MealPicker'
import Pictogram from '../Pictogram/Pictogram'
import styles from './FoodSearch.module.css'

/* The macro line the add card shows, with the app's own pictograms instead of
   the bare letters П/В/М — the same drawings the ring carries above, each in its
   macro's colour so the row is scannable rather than merely legible. */
function Macros({ kcal, p, c, f, prefix }) {
  const { t } = useSettings()
  return (
    <div className={styles.macroRow}>
      {prefix && <span className={styles.macroPrefix}>{prefix}</span>}
      <span className={styles.macroKcal}>{t('fs.macroKcal', { n: kcal })}</span>
      <span className={styles.macroChip} style={{ color: 'var(--macro-protein)' }}>
        <Pictogram name="protein" size={14} />{p}g
      </span>
      <span className={styles.macroChip} style={{ color: 'var(--macro-carbs)' }}>
        <Pictogram name="carbs" size={14} />{c}g
      </span>
      <span className={styles.macroChip} style={{ color: 'var(--macro-fat)' }}>
        <Pictogram name="fat" size={14} />{f}g
      </span>
    </div>
  )
}

function PlateIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="16" height="16" aria-hidden="true">
      <path d="M3 11a9 9 0 1 0 18 0"/>
      <path d="M12 2v4"/>
      <path d="M3 11h18"/>
      <path d="M9 7c0-2 1-3.5 3-4"/>
    </svg>
  )
}

function ScanLabelIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" width="16" height="16" aria-hidden="true">
      <path d="M3 7V5a2 2 0 0 1 2-2h2"/>
      <path d="M17 3h2a2 2 0 0 1 2 2v2"/>
      <path d="M21 17v2a2 2 0 0 1-2 2h-2"/>
      <path d="M7 21H5a2 2 0 0 1-2-2v-2"/>
      <line x1="7"  y1="8" x2="7"  y2="16"/>
      <line x1="10" y1="8" x2="10" y2="16"/>
      <line x1="13" y1="8" x2="13" y2="16"/>
      <line x1="16.5" y1="8" x2="16.5" y2="11"/>
      <line x1="16.5" y1="13" x2="16.5" y2="16"/>
    </svg>
  )
}

function BarcodeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" width="16" height="16" aria-hidden="true">
      <line x1="4"  y1="5" x2="4"  y2="19"/>
      <line x1="7.5" y1="5" x2="7.5" y2="19"/>
      <line x1="11" y1="5" x2="11" y2="15"/>
      <line x1="14.5" y1="5" x2="14.5" y2="19"/>
      <line x1="18" y1="5" x2="18" y2="15"/>
      <line x1="20.5" y1="5" x2="20.5" y2="19"/>
    </svg>
  )
}

// ─── Raw/Cooked classification ────────────────────────────────────────────────
// level 2 = warning + correction toggle
// level 1 = warning only
// factor: multiply user's cooked grams by this to get raw/dry equivalent
const FOOD_CLASSES = [
  { re: /пиле|пилеш|пуй|пуеш|chicken|turkey/i,          level: 2, factor: 1.35, dryCooked: false },
  { re: /говеж|телеш|beef|стек|steak/i,                   level: 2, factor: 1.25, dryCooked: false },
  { re: /свинск|pork/i,                                   level: 2, factor: 1.20, dryCooked: false },
  { re: /риба|сьомга|тон|скумрия|треска|salmon|tuna|fish/i, level: 2, factor: 1.15, dryCooked: false },
  { re: /\bориз\b|rice/i,                                 level: 2, factor: 0.37, dryCooked: true  },
  { re: /паст[аи]|спагет|макарон|pasta|spaghetti|noodle/i, level: 2, factor: 0.43, dryCooked: true  },
  { re: /леща|lentil/i,                                   level: 2, factor: 0.40, dryCooked: true  },
  { re: /нахут|chickpea/i,                                level: 2, factor: 0.38, dryCooked: true  },
  { re: /боб|bean/i,                                      level: 2, factor: 0.40, dryCooked: true  },
  { re: /яйц|egg|кайма|колбас|наденица|sausage/i,        level: 1, factor: 1,    dryCooked: false },
]

function classifyFood(name = '') {
  return FOOD_CLASSES.find(c => c.re.test(name)) ?? null
}

/**
 * Downscale to something an Edge Function will actually accept.
 *
 * Gallery photos are far larger than camera captures — a 12 MP HEIC becomes
 * megabytes of base64 and the request dies as "Failed to send a request".
 * So this shrinks by dimension first, then steps quality down until the
 * encoded payload fits comfortably under the limit.
 */
function resizeImage(file, maxDim = 900, maxBytes = 700_000) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)

    img.onload = () => {
      URL.revokeObjectURL(url)
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width  = Math.round(img.naturalWidth  * scale)
      canvas.height = Math.round(img.naturalHeight * scale)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

      const encode = (quality) => {
        const dataUrl = canvas.toDataURL('image/jpeg', quality)
        const base64  = dataUrl.split(',')[1]
        if (base64.length <= maxBytes || quality <= 0.45) {
          resolve({ base64, mediaType: 'image/jpeg' })
        } else {
          encode(quality - 0.12)
        }
      }
      encode(0.82)
    }

    img.onerror = () => {
      URL.revokeObjectURL(url)
      // Safari can decode HEIC in an <img>, most other browsers cannot.
      reject(new Error('UNSUPPORTED_IMAGE_FORMAT'))
    }
    img.src = url
  })
}

/* По ред на употреба: търсенето, после каквото вече си ял, после останалото. */
const MODES = [
  { id: 'ai' },
  { id: 'history', key: 'fs.mode.history' },
  { id: 'recipes', key: 'fs.mode.recipes' },
  { id: 'manual',  key: 'fs.mode.manual'  },
  { id: 'draft',   key: 'fs.mode.draft'   },
  { id: 'carry',   key: 'fs.mode.carry'   },
]

const MODE_PATHS = {
  ai:      <><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.2" y2="16.2" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7" /><polyline points="3 4 3 9 8 9" /><polyline points="12 7 12 12 15.5 14" /></>,
  recipes: <><path d="M4 4h12a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z" /><line x1="8" y1="9" x2="15" y2="9" /><line x1="8" y1="13" x2="13" y2="13" /></>,
  manual:  <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  draft:   <><rect x="4" y="3" width="16" height="18" rx="2" /><line x1="8" y1="8" x2="16" y2="8" /><line x1="8" y1="12" x2="16" y2="12" /><line x1="8" y1="16" x2="12" y2="16" /></>,
  carry:   <><rect x="3" y="5" width="18" height="16" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /><line x1="8" y1="3" x2="8" y2="7" /><line x1="16" y1="3" x2="16" y2="7" /><polyline points="10 15 13 17.5 10 20" transform="translate(0 -2)" /></>,
}
function ModeIcon({ id }) {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {MODE_PATHS[id]}
    </svg>
  )
}

export default function FoodSearch({ onAdd, onAddRaw, meal, onMealChange, totals = {}, targets = {}, date }) {
  const { t } = useSettings()
  const [mode, setMode] = useState('ai')

  return (
    <div className={styles.wrap}>
      {/* Начините да впишеш храна — един ред, не решетка.
          До 10.12.2026 бяха шест големи плочки на два реда над полето: сто и
          петдесет пиксела избор, преди да стигнеш до писането, а с бутона за
          търсене и трите за снимка под него — десет входа на един екран.
          Търсенето е начинът, който се ползва; останалите са на един ред,
          подредени по това колко често трябват. Знаците са рисувани —
          бяха смес от рисунки и букви (◈ ↺ ✎ ≡). */}
      <div className={styles.modeBar} role="tablist" aria-label={t('fs.modesAria')}>
        {MODES.map(m => (
          <button
            key={m.id}
            role="tab"
            aria-selected={mode === m.id}
            className={`${styles.modeBtn} ${mode === m.id ? styles.modeBtnActive : ''}`}
            onClick={() => setMode(m.id)}
            type="button"
          >
            <span className={styles.modeBtnIcon}><ModeIcon id={m.id} /></span>
            <span>{m.id === 'ai' ? 'AI' : t(m.key)}</span>
          </button>
        ))}
      </div>

      {mode === 'ai'      && <AiMode onAdd={onAdd} onAddRaw={onAddRaw} meal={meal} onMealChange={onMealChange} /* След вписване полето остава на търсенето, празно и готово за следващото.
         Дотук прехвърляше на ИСТОРИЯ — а второто нещо от същото ядене почти
         никога не е в историята. Вписаното се вижда в дневника отдолу. */
        onScanBarcode={() => setMode('barcode')} />}
      {mode === 'history' && <HistoryMode onAddRaw={onAddRaw} meal={meal} onMealChange={onMealChange} />}
      {mode === 'manual'  && <ManualMode onAddRaw={onAddRaw} meal={meal} onMealChange={onMealChange} />}
      {mode === 'barcode' && <BarcodeMode onAddRaw={onAddRaw} meal={meal} onMealChange={onMealChange} onAdded={() => setMode('ai')} onCancel={() => setMode('ai')} />}
      {mode === 'draft'   && <DraftMode onAddRaw={onAddRaw} totals={totals} targets={targets} />}
      {mode === 'recipes' && <RecipeList onAddRaw={onAddRaw} />}
      {mode === 'carry'   && <CarryDay onAddRaw={onAddRaw} date={date} />}
    </div>
  )
}

// ─── AI macro lookup mode ────────────────────────────────────────────────────

function AiMode({ onAdd, onAddRaw, meal, onMealChange, onAdded, onScanBarcode }) {
  const { t } = useSettings()
  const [query, setQuery]           = useState('')
  const [loading, setLoading]       = useState(false)
  const [labelLoading, setLabelLoading] = useState(false)
  const [foodPhotoLoading, setFoodPhotoLoading] = useState(false)
  const [error, setError]           = useState(null)
  const [result, setResult]         = useState(null)      // single food
  const [multiItems, setMultiItems] = useState(null)      // multi-food array
  const [grams, setGrams]           = useState('100')
  const [isCooked, setIsCooked]     = useState(false)
  const addPanelRef     = useRef(null)
  const photoInputRef   = useRef(null)
  const foodPhotoInputRef = useRef(null)

  useEffect(() => {
    if ((result || multiItems) && addPanelRef.current) {
      setTimeout(() => addPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60)
    }
  }, [result, multiItems])

  function resetResults() {
    setResult(null)
    setMultiItems(null)
    setError(null)
    setIsCooked(false)
  }

  async function handleSearch() {
    if (!query.trim() || loading) return
    setLoading(true)
    resetResults()
    try {
      const { data, error: fnError } = await supabase.functions.invoke('macro-lookup', {
        body: { query: query.trim() },
      })
      if (fnError) {
        let body
        try { body = await fnError.context?.json() } catch { /* ignore */ }
        if (fnError.context?.status === 422 || body?.error === 'unrecognized') {
          setError(t('fs.notRecognised'))
        } else {
          setError(t('fs.searchFailed'))
        }
        return
      }
      // Multi-food response
      if (data?.type === 'multi' && Array.isArray(data.items)) {
        setMultiItems(data.items.map(item => ({
          ...item,
          estimated: true,
          // store per-gram ratios so we can recalculate when grams change
          _pgKcal:    item.kcal    / item.grams,
          _pgProtein: item.protein / item.grams,
          _pgCarbs:   item.carbs   / item.grams,
          _pgFat:     item.fat     / item.grams,
        })))
        return
      }
      // Single food response
      if (!data?.per100g) throw new Error('invalid response')
      // Stamped at the source, so the row remembers what the panel warned about.
      setResult({ ...data, estimated: true })
      setGrams(String(data.typical_grams || 100))
    } catch {
      setError(t('fs.searchFailed'))
    } finally {
      setLoading(false)
    }
  }

  async function handleLabelPhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setLabelLoading(true)
    setError(null)
    setResult(null)
    setMultiItems(null)
    try {
      const { base64, mediaType } = await resizeImage(file)
      const { data, error: fnError } = await supabase.functions.invoke('label-scan', {
        body: { image: base64, mediaType },
      })
      if (fnError) {
        let detail = fnError.message
        try {
          const body = await fnError.context?.json()
          detail = JSON.stringify(body)
        } catch { try { detail = await fnError.context?.text() } catch {} }
        throw new Error(detail)
      }
      if (!data?.per100g) throw new Error(`invalid response: ${JSON.stringify(data)}`)
      // Stamped at the source, so the row remembers what the panel warned about.
      setResult({ ...data, estimated: true })
      setGrams(String(data.typical_grams || 100))
    } catch (err) {
      setError(err.message === 'UNSUPPORTED_IMAGE_FORMAT'
        ? t('fs.photoFormat')
        : t('fs.error', { msg: err.message }))
    } finally {
      setLabelLoading(false)
    }
  }

  async function handleAdd() {
    const g = parseFloat(grams)
    if (!g || g <= 0 || !result) return
    const fc = classifyFood(result.name)
    const effG = (isCooked && fc?.level === 2) ? g * fc.factor : g
    const ratio = effG / 100
    await onAddRaw({
      name:    result.name,
      grams:   g,
      kcal:    Math.round(result.per100g.kcal    * ratio),
      protein: Math.round(result.per100g.protein * ratio * 10) / 10,
      carbs:   Math.round(result.per100g.carbs   * ratio * 10) / 10,
      fat:     Math.round(result.per100g.fat     * ratio * 10) / 10,
    })
    setResult(null)
    setQuery('')
    setGrams('100')
    setIsCooked(false)
    onAdded?.()
  }

  /* Снимка, дошла през листа за споделяне на телефона.
     Веднъж, при първото рисуване на този екран: приложението току-що е
     тръгнало заради самото споделяне, значи разпознаването започва само —
     човекът вече е казал какво иска, когато е избрал Blag в листа. */
  useEffect(() => {
    if (!arrivedFromShare()) return
    let alive = true
    takeSharedPhoto().then(file => {
      clearShareParam()
      if (alive && file) analyseFoodPhoto(file)
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleFoodPhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    return analyseFoodPhoto(file)
  }

  /* Разпознаването, отделено от полето.
     Снимката идва по два пътя — от бутона тук и от листа за споделяне на
     телефона — а оттам нататък е едно и също. */
  async function analyseFoodPhoto(file) {
    setFoodPhotoLoading(true)
    setError(null)
    setResult(null)
    setMultiItems(null)
    try {
      const { base64, mediaType } = await resizeImage(file)
      const { data, error: fnError } = await supabase.functions.invoke('food-photo', {
        body: { image: base64, mediaType },
      })
      if (fnError) {
        let detail = fnError.message
        try {
          const body = await fnError.context?.json()
          detail = JSON.stringify(body)
        } catch { try { detail = await fnError.context?.text() } catch {} }
        throw new Error(detail)
      }
      if (data?.type === 'multi' && Array.isArray(data.items)) {
        setMultiItems(data.items.map(item => ({
          ...item,
          estimated: true,
          _pgKcal:    item.kcal    / item.grams,
          _pgProtein: item.protein / item.grams,
          _pgCarbs:   item.carbs   / item.grams,
          _pgFat:     item.fat     / item.grams,
        })))
        return
      }
      if (!data?.per100g) throw new Error(`invalid response: ${JSON.stringify(data)}`)
      // Stamped at the source, so the row remembers what the panel warned about.
      setResult({ ...data, estimated: true })
      setGrams(String(data.typical_grams || 100))
    } catch (err) {
      setError(err.message === 'UNSUPPORTED_IMAGE_FORMAT'
        ? t('fs.photoFormat')
        : t('fs.error', { msg: err.message }))
    } finally {
      setFoodPhotoLoading(false)
    }
  }

  const g = parseFloat(grams)

  return (
    <>
      <div className={styles.inputWrap}>
        <span className={styles.searchIcon} aria-hidden="true">✨</span>
        <input
          className={styles.input}
          type="text"
          value={query}
          onChange={e => { setQuery(e.target.value); resetResults() }}
          onKeyDown={e => e.key === 'Enter' && handleSearch()}
          placeholder={t('fs.queryPh')}
          aria-label={t('fs.queryAria')}
        />
        {query && (
          <button className={styles.clear} onClick={() => { setQuery(''); resetResults() }} aria-label={t('fs.clear')}>×</button>
        )}
      </div>

      <div className={styles.aiActions}>
        <button
          className={styles.aiSearchBtn}
          onClick={handleSearch}
          disabled={!query.trim() || loading}
          type="button"
        >
          {loading
            ? <><span className={styles.spinner} style={{ marginRight: 8 }} />{t('fs.analysing')}</>
            : t('fs.findMacros')}
        </button>

        <button
          className={styles.foodPhotoBtn}
          onClick={() => foodPhotoInputRef.current?.click()}
          disabled={foodPhotoLoading}
          type="button"
          title={t('fs.dishTitle')}
        >
          <PlateIcon />
          {foodPhotoLoading
            ? <><span className={styles.spinner} style={{ marginLeft: 6 }} />{t('fs.analysing')}</>
            : t('fs.dish')}
        </button>

        <button
          className={styles.labelScanBtn}
          onClick={() => photoInputRef.current?.click()}
          disabled={labelLoading}
          type="button"
          title={t('fs.labelTitle')}
        >
          <ScanLabelIcon />
          {labelLoading
            ? <><span className={styles.spinner} style={{ marginLeft: 6 }} />{t('fs.reading')}</>
            : t('fs.label')}
        </button>

        {/* Третият начин да не пишеш нищо. Баркодът не е разпознаване — той
            чете номер и пита база — но човекът, застанал с телефон пред
            храната, не търси по това кой я разчита, а по това, че не му се
            пише. */}
        <button
          className={styles.barcodeBtn}
          onClick={onScanBarcode}
          type="button"
          title={t('fs.barcodeTitle')}
        >
          <BarcodeIcon />
          {t('fs.barcode')}
        </button>
      </div>

      <input
        className={styles.photoFileInput}
        type="file"
        accept="image/*"
        ref={foodPhotoInputRef}
        onChange={handleFoodPhoto}
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        className={styles.photoFileInput}
        type="file"
        accept="image/*"
        ref={photoInputRef}
        onChange={handleLabelPhoto}
        tabIndex={-1}
        aria-hidden="true"
      />

      {error && <div className={styles.error}>{error}</div>}

      {result && (() => {
        const fc = classifyFood(result.name)
        const g = parseFloat(grams)
        const effG = (isCooked && fc?.level === 2) ? g * fc.factor : g
        const ratio = effG / 100
        return (
        <div ref={addPanelRef} className={styles.addPanel}>
          {/* Every route into this panel — a typed description, a photographed
              label, a photographed plate — ends in a machine's reading. */}
          <EstimateFlag />
          <input
            className={styles.nameInput}
            type="text"
            value={result.name}
            onChange={e => { setResult(prev => ({ ...prev, name: e.target.value })); setIsCooked(false) }}
            aria-label={t('fs.nameAria')}
          />
          <Macros prefix={t('fs.per100g')} kcal={result.per100g.kcal} p={result.per100g.protein} c={result.per100g.carbs} f={result.per100g.fat} />

          {fc?.level === 2 && (
            <div className={styles.cookingToggle}>
              <button
                className={`${styles.cookingBtn} ${!isCooked ? styles.cookingBtnActive : ''}`}
                onClick={() => setIsCooked(false)}
                type="button"
              >
                {fc.dryCooked ? t('fs.dry') : t('fs.raw')}
              </button>
              <button
                className={`${styles.cookingBtn} ${isCooked ? styles.cookingBtnActive : ''}`}
                onClick={() => setIsCooked(true)}
                type="button"
              >
                {t('fs.cooked')}
              </button>
              {isCooked && (
                <span className={styles.cookingNote}>
                  {t('fs.cookingNote', { g: Math.round(effG), state: fc.dryCooked ? t('fs.dryLower') : t('fs.rawLower') })}
                </span>
              )}
            </div>
          )}
          {fc?.level === 1 && (
            <div className={styles.cookingWarn}>
              {t('fs.cookingWarn')}
            </div>
          )}

          <div className={styles.gramRow}>
            <label className={styles.gramLabel} htmlFor="ai-grams-input">{t('fs.grams')}</label>
            <input
              id="ai-grams-input"
              className={styles.gramInput}
              type="number"
              min="1"
              max="2000"
              value={grams}
              onChange={e => setGrams(e.target.value)}
              autoFocus
            />
            <span className={styles.gramUnit}>g</span>
          </div>
          {g > 0 && (
            <Macros
              kcal={Math.round(result.per100g.kcal * effG / 100)}
              p={Math.round(result.per100g.protein * effG / 100 * 10) / 10}
              c={Math.round(result.per100g.carbs   * effG / 100 * 10) / 10}
              f={Math.round(result.per100g.fat     * effG / 100 * 10) / 10}
            />
          )}
          {onMealChange && <MealPicker value={meal} onChange={onMealChange} />}
          <div className={styles.panelActions}>
            <button className={styles.cancelBtn} onClick={() => setResult(null)} type="button"><Pictogram name="back" size={13} />{t('fs.back')}</button>
            <button className={styles.addBtn} onClick={handleAdd} type="button">{t('fs.add')}</button>
          </div>
        </div>
        )
      })()}

      {multiItems && <EstimateFlag />}
      {multiItems && (
        <div ref={addPanelRef}>
          <MultiAddPanel
            initialItems={multiItems}
            meal={meal}
            onMealChange={onMealChange}
            onAdd={(items) => {
              items.forEach(item => onAddRaw({
                name:    item.name,
                grams:   item.grams,
                kcal:    item.kcal,
                protein: item.protein,
                carbs:   item.carbs,
                fat:     item.fat,
              }))
              setMultiItems(null)
              setQuery('')
              onAdded?.()
            }}
            onCancel={() => setMultiItems(null)}
          />
        </div>
      )}
    </>
  )
}

// ─── Multi-food confirmation panel ───────────────────────────────────────────

function MultiAddPanel({ initialItems, meal, onMealChange, onAdd, onCancel }) {
  const { t } = useSettings()
  const [items, setItems] = useState(initialItems)

  function updateGrams(idx, rawVal) {
    const g = Math.max(10, parseFloat(rawVal) || 10)
    setItems(prev => prev.map((item, i) => {
      if (i !== idx) return item
      const gr = Math.round(g)
      return {
        ...item,
        grams:   gr,
        kcal:    Math.round(item._pgKcal    * gr),
        protein: Math.round(item._pgProtein * gr * 10) / 10,
        carbs:   Math.round(item._pgCarbs   * gr * 10) / 10,
        fat:     Math.round(item._pgFat     * gr * 10) / 10,
      }
    }))
  }

  function removeItem(idx) {
    setItems(prev => prev.filter((_, i) => i !== idx))
  }

  const totals = items.reduce((acc, item) => ({
    kcal:    Math.round(acc.kcal    + item.kcal),
    protein: Math.round((acc.protein + item.protein) * 10) / 10,
    carbs:   Math.round((acc.carbs   + item.carbs)   * 10) / 10,
    fat:     Math.round((acc.fat     + item.fat)     * 10) / 10,
  }), { kcal: 0, protein: 0, carbs: 0, fat: 0 })

  if (items.length === 0) {
    return (
      <div className={styles.multiPanel}>
        <p className={styles.multiEmpty}>{t('fs.multiEmpty')}</p>
        <button className={styles.cancelBtn} onClick={onCancel} type="button"><Pictogram name="back" size={13} />{t('fs.back')}</button>
      </div>
    )
  }

  return (
    <div className={styles.multiPanel}>
      <div className={styles.multiHeader}>
        <span className={styles.multiTitle}>
          {items.length === 1 ? t('fs.multiTitle.one') : t('fs.multiTitle.other', { n: items.length })}
        </span>
        <span className={styles.multiHint}>{t('fs.multiHint')}</span>
      </div>

      <div className={styles.multiList}>
        {items.map((item, i) => (
          <div key={i} className={styles.multiItem}>
            <div className={styles.multiItemHead}>
              <span className={styles.multiItemName}>{item.name}</span>
              <button
                className={styles.multiItemRemove}
                onClick={() => removeItem(i)}
                type="button"
                aria-label={t('fs.remove')}
              >×</button>
            </div>
            <div className={styles.multiItemRow}>
              <div className={styles.multiGramWrap}>
                <input
                  className={styles.gramInput}
                  type="number"
                  min="10"
                  max="2000"
                  value={item.grams}
                  onChange={e => updateGrams(i, e.target.value)}
                />
                <span className={styles.gramUnit}>g</span>
              </div>
              <span className={styles.multiItemMacros}>
                {t('fs.rowMacros', { kcal: item.kcal, p: item.protein, c: item.carbs, f: item.fat })}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className={styles.multiTotals}>
        <span className={styles.multiTotalsLabel}>{t('fs.total')}</span>
        <span className={styles.multiTotalsVal}>
          {t('fs.rowMacros', { kcal: totals.kcal, p: totals.protein, c: totals.carbs, f: totals.fat })}
        </span>
      </div>

      {onMealChange && <MealPicker value={meal} onChange={onMealChange} />}

      <div className={styles.panelActions}>
        <button className={styles.cancelBtn} onClick={onCancel} type="button"><Pictogram name="back" size={13} />{t('fs.back')}</button>
        <button className={styles.addBtn} onClick={() => onAdd(items)} type="button">
          {items.length === 1 ? t('fs.addN.one') : t('fs.addN.other', { n: items.length })}
        </button>
      </div>
    </div>
  )
}

// ─── Barcode scan mode ───────────────────────────────────────────────────────

function BarcodeMode({ onAddRaw, meal, onMealChange, onAdded, onCancel }) {
  const { t } = useSettings()
  const [scanning, setScanning] = useState(true)
  const [result, setResult]     = useState(null)
  const [grams, setGrams]       = useState('100')

  function handleFound(food) {
    setResult(food)
    setScanning(false)
  }

  async function handleAdd() {
    const g = parseFloat(grams)
    if (!g || !result) return
    const ratio = g / 100
    const name  = result.name + (result.brand ? ` (${result.brand})` : '')
    await onAddRaw({
      name,
      grams:   g,
      kcal:    Math.round(result.per100g.kcal    * ratio),
      protein: Math.round(result.per100g.protein * ratio * 10) / 10,
      carbs:   Math.round(result.per100g.carbs   * ratio * 10) / 10,
      fat:     Math.round(result.per100g.fat     * ratio * 10) / 10,
    })
    setResult(null)
    setGrams('100')
    setScanning(true)
    onAdded?.()
  }

  if (scanning) {
    return (
      /* Затварянето връща там, откъдето се е тръгнало. Досега гасеше
         камерата и оставяше екран „продуктът не е намерен" — отговор на
         въпрос, който никой не е задал. */
      <BarcodeScanner
        onFound={handleFound}
        onClose={onCancel}
      />
    )
  }

  if (!result) {
    return (
      <div className={styles.barcodeRetry}>
        <p className={styles.error}>{t('fs.notFound')}</p>
        <button className={styles.addBtn} onClick={() => setScanning(true)} type="button">
          {t('fs.tryAgain')}
        </button>
      </div>
    )
  }

  const g = parseFloat(grams) || 0

  return (
    <div className={styles.addPanel}>
      <input
        className={styles.nameInput}
        type="text"
        value={result.name}
        onChange={e => setResult(prev => ({ ...prev, name: e.target.value }))}
        aria-label={t('fs.nameAria')}
      />
      {result.brand && (
        <div className={styles.aiPer100g}>{result.brand}</div>
      )}
      <Macros prefix={t('fs.per100g')} kcal={result.per100g.kcal} p={result.per100g.protein} c={result.per100g.carbs} f={result.per100g.fat} />
      <div className={styles.gramRow}>
        <label className={styles.gramLabel} htmlFor="bc-grams-input">{t('fs.grams')}</label>
        <input
          id="bc-grams-input"
          className={styles.gramInput}
          type="number"
          min="1"
          max="2000"
          value={grams}
          onChange={e => setGrams(e.target.value)}
          autoFocus
        />
        <span className={styles.gramUnit}>g</span>
      </div>
      {g > 0 && (
        <Macros
          kcal={Math.round(result.per100g.kcal * g / 100)}
          p={Math.round(result.per100g.protein * g / 100 * 10) / 10}
          c={Math.round(result.per100g.carbs   * g / 100 * 10) / 10}
          f={Math.round(result.per100g.fat     * g / 100 * 10) / 10}
        />
      )}
      {onMealChange && <MealPicker value={meal} onChange={onMealChange} />}
      <div className={styles.panelActions}>
        <button className={styles.cancelBtn} onClick={() => setScanning(true)} type="button">{t('fs.rescan')}</button>
        <button className={styles.addBtn} onClick={handleAdd} type="button">{t('fs.add')}</button>
      </div>
    </div>
  )
}

// ─── Manual entry mode ───────────────────────────────────────────────────────

function ManualMode({ onAddRaw, meal, onMealChange }) {
  const { t } = useSettings()
  const empty = { name: '', kcal: '', protein: '', carbs: '', fat: '', grams: '' }
  const [form, setForm] = useState(empty)
  const [added, setAdded] = useState(false)

  function set(field, val) {
    setForm(prev => ({ ...prev, [field]: val }))
  }

  function handleAdd() {
    if (!form.name.trim() || !form.kcal) return
    onAddRaw({
      name:    form.name.trim(),
      grams:   parseFloat(form.grams) || 0,
      kcal:    parseFloat(form.kcal)    || 0,
      protein: parseFloat(form.protein) || 0,
      carbs:   parseFloat(form.carbs)   || 0,
      fat:     parseFloat(form.fat)     || 0,
    })
    setForm(empty)
    setAdded(true)
    setTimeout(() => setAdded(false), 1500)
  }

  const canAdd = form.name.trim() && form.kcal

  return (
    <div className={styles.manualWrap}>
      <input
        className={`${styles.input} ${styles.manualName}`}
        type="text"
        placeholder={t('fs.manualNamePh')}
        value={form.name}
        onChange={e => set('name', e.target.value)}
      />
      <div className={styles.macroGrid}>
        {/* Същите знаци и същите цветове, с които макросите стоят навсякъде
            другаде в приложението. Пет еднакви полета с надписи отгоре се
            четат едно по едно; цветът казва кое е кое, преди да е прочетено. */}
        {[
          { key: 'kcal',    label: t('fs.manualKcal'), required: true, icon: 'kcal',    tone: styles.toneKcal },
          { key: 'protein', label: t('fs.manualProtein'), icon: 'protein', tone: styles.toneProtein },
          { key: 'carbs',   label: t('fs.manualCarbs'),   icon: 'carbs',   tone: styles.toneCarbs },
          { key: 'fat',     label: t('fs.manualFat'),     icon: 'fat',     tone: styles.toneFat },
          { key: 'grams',   label: t('fs.manualGrams'),   icon: 'weight',  tone: styles.toneGrams },
        ].map(({ key, label, required, icon, tone }) => (
          <div key={key} className={styles.macroField}>
            <label className={styles.macroLabel}>
              <Pictogram name={icon} size={14} className={tone} />
              {label}{required && ' *'}
            </label>
            <input
              className={styles.macroInput}
              type="number"
              min="0"
              step="0.1"
              value={form[key]}
              onChange={e => set(key, e.target.value)}
              placeholder="0"
            />
          </div>
        ))}
      </div>
      {onMealChange && <MealPicker value={meal} onChange={onMealChange} />}
      <button
        className={`${styles.addBtn} ${added ? styles.addBtnDone : ''}`}
        onClick={handleAdd}
        disabled={!canAdd}
        type="button"
      >
        {added ? t('fs.added') : t('fs.addToLog')}
      </button>
    </div>
  )
}

// ─── Recent foods mode ───────────────────────────────────────────────────────

function RecentMode({ onAddRaw }) {
  const { t } = useSettings()
  const { user } = useAuth()
  const [recents, setRecents] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedName, setSelectedName] = useState(null)
  const [newGrams, setNewGrams] = useState('100')
  const [editedName, setEditedName] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!user) return
    supabase
      .from('food_logs')
      .select('name, grams, kcal, protein, carbs, fat, added_at')
      .eq('user_id', user.id)
      .order('added_at', { ascending: false })
      .limit(200)
      .then(({ data }) => {
        if (!data) { setLoading(false); return }
        const seen = new Set()
        const unique = []
        for (const entry of data) {
          if (!seen.has(entry.name)) {
            seen.add(entry.name)
            unique.push(entry)
            if (unique.length >= 50) break
          }
        }
        setRecents(unique)
        setLoading(false)
      })
  }, [user?.id])

  function handleSelect(item) {
    setSelectedName(item.name)
    setEditedName(item.name)
    setNewGrams(String(item.grams > 0 ? item.grams : 100))
  }

  function handleConfirm(item) {
    const g = parseFloat(newGrams)
    if (!g || g <= 0) return
    const base = item.grams > 0 ? item.grams : 100
    const ratio = g / base
    const nameToUse = editedName.trim() || item.name
    onAddRaw({
      name:    nameToUse,
      grams:   g,
      kcal:    Math.round(item.kcal    * ratio),
      protein: Math.round(item.protein * ratio * 10) / 10,
      carbs:   Math.round(item.carbs   * ratio * 10) / 10,
      fat:     Math.round(item.fat     * ratio * 10) / 10,
    })
    setSelectedName(null)
    setEditedName('')
    setQuery('')
  }

  if (loading) return <p className={styles.recentEmpty}>{t('fs.loading')}</p>
  if (recents.length === 0) return <p className={styles.recentEmpty}>{t('fs.noRecents')}</p>

  const filtered = query.trim()
    ? recents.filter(r => r.name.toLowerCase().includes(query.trim().toLowerCase()))
    : recents

  return (
    <>
      <div className={styles.recentSearchWrap}>
        <input
          className={styles.recentSearch}
          type="text"
          placeholder={t('fs.filterPh')}
          value={query}
          onChange={e => { setQuery(e.target.value); setSelectedName(null) }}
          aria-label={t('fs.filterAria')}
        />
        {query && (
          <button className={styles.recentSearchClear} onClick={() => { setQuery(''); setSelectedName(null) }} type="button" aria-label={t('fs.clear')}>×</button>
        )}
      </div>
      {filtered.length === 0 && (
        <p className={styles.recentEmpty}>{t('fs.noneFound')}</p>
      )}
    <ul className={styles.recentList}>
      {filtered.map((item, i) => {
        const isExpanded = selectedName === item.name
        const g = parseFloat(newGrams)
        const base = item.grams > 0 ? item.grams : 100
        const ratio = g > 0 ? g / base : 0

        return (
          <li key={i} className={`${styles.recentItem} ${isExpanded ? styles.recentItemExpanded : ''}`}>
            {isExpanded ? (
              <>
                <input
                  className={styles.recentNameInput}
                  type="text"
                  value={editedName}
                  onChange={e => setEditedName(e.target.value)}
                  placeholder={item.name}
                  aria-label={t('fs.recentNameAria')}
                />
                <div className={styles.gramRow}>
                  <label className={styles.gramLabel}>{t('fs.grams')}</label>
                  <input
                    className={styles.gramInput}
                    type="number"
                    min="1"
                    max="2000"
                    value={newGrams}
                    onChange={e => setNewGrams(e.target.value)}
                    autoFocus
                  />
                  <span className={styles.gramUnit}>g</span>
                </div>
                {ratio > 0 && (
                  <div className={styles.preview}>
                    {t('fs.previewMacros', {
                      kcal: Math.round(item.kcal * ratio),
                      p: Math.round(item.protein * ratio * 10) / 10,
                      c: Math.round(item.carbs   * ratio * 10) / 10,
                      f: Math.round(item.fat     * ratio * 10) / 10,
                    })}
                  </div>
                )}
                <div className={styles.panelActions}>
                  <button className={styles.cancelBtn} onClick={() => { setSelectedName(null); setEditedName('') }} type="button"><Pictogram name="back" size={13} />{t('fs.back')}</button>
                  <button className={styles.addBtn} onClick={() => handleConfirm(item)} type="button">{t('fs.add')}</button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.recentInfo}>
                  <span className={styles.recentName}>{item.name}</span>
                  <span className={styles.recentMacros}>
                    {t('fs.rowMacros', { kcal: item.kcal, p: item.protein, c: item.carbs, f: item.fat })}
                    {item.grams > 0 && <> · {item.grams}g</>}
                  </span>
                </div>
                <button
                  className={styles.recentAddBtn}
                  onClick={() => handleSelect(item)}
                  type="button"
                  aria-label={t('fs.addNamed', { name: item.name })}
                >
                  +
                </button>
              </>
            )}
          </li>
        )
      })}
    </ul>
    </>
  )
}

// ─── Suggest / Препоръки mode ─────────────────────────────────────────────────

function scoreHistoryFoods(foods, remaining) {
  if (remaining.kcal <= 30) return []
  return foods
    .map(f => {
      const base = f.grams > 0 ? f.grams : 100
      const kpg = f.kcal / base
      if (kpg <= 0) return null
      const sugG    = Math.min(600, Math.max(30, Math.round((remaining.kcal * 0.5) / kpg)))
      const kcal    = Math.round(kpg * sugG)
      const protein = Math.round((f.protein / base) * sugG * 10) / 10
      const carbs   = Math.round((f.carbs   / base) * sugG * 10) / 10
      const fat     = Math.round((f.fat     / base) * sugG * 10) / 10
      const ps      = remaining.protein > 0 ? Math.min(1, protein / remaining.protein) : 0.5
      const cs      = remaining.carbs   > 0 ? Math.min(1, carbs   / remaining.carbs)   : 0.5
      const fs      = remaining.fat     > 0 ? Math.min(1, fat     / remaining.fat)     : 0.5
      const over    = kcal > remaining.kcal * 1.1 ? 0.6 : 1
      return { name: f.name, grams: sugG, kcal, protein, carbs, fat,
               score: (ps * 0.5 + cs * 0.3 + fs * 0.2) * over }
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
}

function buildOFFQuery(remaining, targets) {
  const pctP = targets.protein > 0 ? remaining.protein / targets.protein : 0
  const pctC = targets.carbs   > 0 ? remaining.carbs   / targets.carbs   : 0
  const pctF = targets.fat     > 0 ? remaining.fat     / targets.fat     : 0
  if (pctP >= pctC && pctP >= pctF) return 'chicken eggs protein'
  if (pctC >= pctP && pctC >= pctF) return 'rice oatmeal'
  return 'nuts almonds'
}

function SuggestCard({ item, onAdd, hint }) {
  const { t } = useSettings()
  const [expanded, setExpanded] = useState(false)
  const [grams, setGrams]       = useState(String(item.grams))

  const g     = parseFloat(grams) || 0
  const ratio = item.grams > 0 ? g / item.grams : 0

  function handleAdd() {
    onAdd({
      name:    item.name,
      grams:   g,
      kcal:    Math.round(item.kcal    * ratio),
      protein: Math.round(item.protein * ratio * 10) / 10,
      carbs:   Math.round(item.carbs   * ratio * 10) / 10,
      fat:     Math.round(item.fat     * ratio * 10) / 10,
    })
  }

  return (
    <li className={`${styles.suggestCard} ${expanded ? styles.suggestCardExpanded : ''}`}>
      {expanded ? (
        <>
          <span className={styles.suggestCardName}>{item.name}</span>
          <div className={styles.gramRow}>
            <label className={styles.gramLabel}>{t('fs.grams')}</label>
            <input
              className={styles.gramInput}
              type="number" min="1" max="2000"
              value={grams}
              onChange={e => setGrams(e.target.value)}
              autoFocus
            />
            <span className={styles.gramUnit}>g</span>
          </div>
          {ratio > 0 && (
            <div className={styles.preview}>
              {t('fs.previewMacros', {
                kcal: Math.round(item.kcal * ratio),
                p: Math.round(item.protein * ratio * 10) / 10,
                c: Math.round(item.carbs   * ratio * 10) / 10,
                f: Math.round(item.fat     * ratio * 10) / 10,
              })}
            </div>
          )}
          <div className={styles.panelActions}>
            <button className={styles.cancelBtn} onClick={() => setExpanded(false)} type="button"><Pictogram name="back" size={13} />{t('fs.back')}</button>
            <button className={styles.addBtn} onClick={handleAdd} type="button">{t('fs.add')}</button>
          </div>
        </>
      ) : (
        <>
          <div className={styles.suggestCardInfo}>
            <span className={styles.suggestCardName}>{item.name}</span>
            <span className={styles.suggestCardMacros}>
              {t('fs.rowMacrosG', { kcal: item.kcal, p: item.protein, c: item.carbs, f: item.fat, g: item.grams })}
              {hint && <span className={styles.suggestCardHint}> · {hint}</span>}
            </span>
          </div>
          <button className={styles.suggestAddBtn} onClick={() => setExpanded(true)} type="button">+</button>
        </>
      )}
    </li>
  )
}

function HistorySuggestions({ remaining, onAddRaw }) {
  const { t } = useSettings()
  const { profile } = useAuth()
  const [items, setItems]     = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!profile?.id) return
    supabase
      .from('food_logs')
      .select('name, grams, kcal, protein, carbs, fat')
      .eq('user_id', profile.id)
      .order('logged_at', { ascending: false })
      .limit(200)
      .then(({ data }) => {
        if (!data) { setLoading(false); return }
        const seen = new Set()
        const unique = data.filter(r => {
          if (seen.has(r.name)) return false
          seen.add(r.name)
          return true
        })
        setItems(scoreHistoryFoods(unique, remaining))
        setLoading(false)
      })
  }, [profile?.id])

  if (loading) return <p className={styles.suggestEmpty}>{t('fs.loading')}</p>
  if (!items?.length) return <p className={styles.suggestEmpty}>{t('fs.noHistory')}</p>

  return (
    <ul className={styles.suggestList}>
      {items.map((item, i) => (
        <SuggestCard key={i} item={item} hint={t('fs.hintHistory')} onAdd={onAddRaw} />
      ))}
    </ul>
  )
}

function OFFSuggestions({ remaining, targets, onAddRaw }) {
  const { t } = useSettings()
  const [query, setQuery]     = useState('')
  const [items, setItems]     = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState(null)
  const autoRan               = useRef(false)

  useEffect(() => {
    if (autoRan.current) return
    autoRan.current = true
    const q = buildOFFQuery(remaining, targets)
    setQuery(q)
    runSearch(q)
  }, [])

  async function runSearch(q) {
    if (!q.trim()) return
    setLoading(true)
    setError(null)
    try {
      const results = await searchFoods(q.trim())
      const scored = results
        .filter(r => r.per100g.kcal > 0)
        .map(r => {
          const kpg  = r.per100g.kcal / 100
          const sugG = Math.min(600, Math.max(30, Math.round((remaining.kcal * 0.5) / kpg)))
          return {
            name:    r.name + (r.brand ? ` (${r.brand})` : ''),
            grams:   sugG,
            kcal:    Math.round(r.per100g.kcal    / 100 * sugG),
            protein: Math.round(r.per100g.protein / 100 * sugG * 10) / 10,
            carbs:   Math.round(r.per100g.carbs   / 100 * sugG * 10) / 10,
            fat:     Math.round(r.per100g.fat     / 100 * sugG * 10) / 10,
          }
        })
        .slice(0, 8)
      setItems(scored)
    } catch {
      setError(t('fs.searchError'))
    }
    setLoading(false)
  }

  return (
    <>
      <div className={styles.offSearchRow}>
        <input
          className={styles.offSearch}
          type="text"
          placeholder={t('fs.offSearchPh')}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && runSearch(query)}
        />
        <button
          className={styles.offSearchBtn}
          onClick={() => runSearch(query)}
          type="button"
          disabled={loading}
        >
          {loading ? '...' : '→'}
        </button>
      </div>
      {error && <p className={styles.suggestEmpty}>{error}</p>}
      {!loading && items?.length === 0 && <p className={styles.suggestEmpty}>{t('fs.noResults')}</p>}
      {items && items.length > 0 && (
        <ul className={styles.suggestList}>
          {items.map((item, i) => (
            <SuggestCard key={i} item={item} hint="OpenFoodFacts" onAdd={onAddRaw} />
          ))}
        </ul>
      )}
    </>
  )
}

function SuggestMode({ totals, targets, onAddRaw }) {
  const { t } = useSettings()
  const [subTab, setSubTab] = useState('history')

  const remaining = {
    kcal:    Math.max(0, (targets.kcal    || 0) - (totals.kcal    || 0)),
    protein: Math.max(0, (targets.protein || 0) - (totals.protein || 0)),
    carbs:   Math.max(0, (targets.carbs   || 0) - (totals.carbs   || 0)),
    fat:     Math.max(0, (targets.fat     || 0) - (totals.fat     || 0)),
  }

  return (
    <div className={styles.suggestWrap}>
      <div className={styles.remainingBanner}>
        <span className={styles.remainingLabel}>{t('fs.remaining')}</span>
        <div className={styles.remainingValues}>
          <span className={styles.remKcal}>{t('fs.remKcal', { n: Math.round(remaining.kcal) })}</span>
          <span className={styles.remMacro}>{t('fs.remProtein', { n: Math.round(remaining.protein) })}</span>
          <span className={styles.remMacro}>{t('fs.remCarbs', { n: Math.round(remaining.carbs) })}</span>
          <span className={styles.remMacro}>{t('fs.remFat', { n: Math.round(remaining.fat) })}</span>
        </div>
      </div>

      <div className={styles.subTabRow}>
        <button
          className={`${styles.subTabBtn} ${subTab === 'history' ? styles.subTabActive : ''}`}
          onClick={() => setSubTab('history')}
          type="button"
        >{t('fs.tabHistory')}</button>
        <button
          className={`${styles.subTabBtn} ${subTab === 'off' ? styles.subTabActive : ''}`}
          onClick={() => setSubTab('off')}
          type="button"
        >{t('fs.tabNew')}</button>
      </div>

      {subTab === 'history' && <HistorySuggestions remaining={remaining} onAddRaw={onAddRaw} />}
      {subTab === 'off'     && <OFFSuggestions remaining={remaining} targets={targets} onAddRaw={onAddRaw} />}
    </div>
  )
}
