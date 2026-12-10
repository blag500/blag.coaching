import { useState } from 'react'
import { useShop } from '../../hooks/useShop'
import { useCart } from '../../hooks/useCart'
import { useAuth } from '../../contexts/AuthContext'
import { useSettings } from '../../contexts/SettingsContext'
import CartDrawer from './CartDrawer'
import CatalogManager from './CatalogManager'
import Pictogram from '../Pictogram/Pictogram'
import styles from './ShopPage.module.css'
import AppHeader from '../AppHeader/AppHeader'

const CATEGORIES = [
  { id: 'all',         labelKey: 'shop.cat.all'         },
  { id: 'bars_snacks', labelKey: 'shop.cat.bars'        },
  { id: 'pantry',      labelKey: 'shop.cat.pantry'      },
  { id: 'supplements', labelKey: 'shop.cat.supplements' },
]

export default function ShopPage({ initialOrderSuccess, onMenuOpen }) {
  const { products, loading } = useShop()
  const cart = useCart()
  const { profile } = useAuth()
  const { t } = useSettings()
  const formatPrice = stotinki => t('cart.currency', { amount: (stotinki / 100).toFixed(2) })
  const isCoach = profile?.role === 'coach'
  const [category, setCategory] = useState('all')
  const [cartOpen,     setCartOpen]     = useState(false)
  const [managerOpen,  setManagerOpen]  = useState(false)
  const [orderSuccess, setOrderSuccess] = useState(initialOrderSuccess ?? false)

  const visible = category === 'all'
    ? products
    : products.filter(p => p.category === category)

  if (loading) return null

  return (
    <div className={styles.page}>
      <AppHeader flush onMenuOpen={onMenuOpen} title={t('shop.title')} />
      <header className={styles.header}>
        <div>
          <p className={styles.subtitle}>{t('shop.subtitle')}</p>
        </div>
        <div className={styles.headerBtns}>
          {isCoach && (
            <button className={styles.manageBtn} onClick={() => setManagerOpen(true)} type="button" aria-label={t('shop.manage')}>
              ⚙
            </button>
          )}
          <button
            className={`${styles.cartBtn} ${cart.itemCount > 0 ? styles.cartBtnActive : ''}`}
            onClick={() => setCartOpen(true)}
            type="button"
            aria-label={t('shop.cart')}
          >
            🛒
            {cart.itemCount > 0 && (
              <span className={styles.cartBadge}>{cart.itemCount}</span>
            )}
          </button>
        </div>
      </header>

      {orderSuccess && (
        <div className={styles.successBanner}>
          <span>{t('shop.confirmed')}</span>
          <button onClick={() => setOrderSuccess(false)} type="button" className={styles.successClose}>×</button>
        </div>
      )}

      {/* Category tabs */}
      <div className={styles.catRow}>
        {CATEGORIES.map(c => (
          <button
            key={c.id}
            type="button"
            className={`${styles.catBtn} ${category === c.id ? styles.catBtnActive : ''}`}
            onClick={() => setCategory(c.id)}
          >
            {t(c.labelKey)}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className={styles.empty}>{t('shop.emptyCat')}</div>
      ) : (
        <div className={styles.grid}>
          {visible.map((p, i) => {
            const inCart = cart.items.find(i => i.product_id === p.id)
            return (
              <div
                key={p.id}
                className={styles.card}
                /* Таван на петата: една решетка може да е от трийсет продукта,
                   а редът се усеща от първите няколко — останалите биха само
                   карали страницата да се сглобява пред очите на човека. */
                style={{ animationDelay: `${Math.min(i, 5) * 50}ms` }}
              >
                {p.image_url ? (
                  <img src={p.image_url} className={styles.cardImg} alt={p.name} />
                ) : (
                  <div className={styles.cardImgPlaceholder}>
                    {p.category === 'protein' ? '🥛' : p.category === 'carbs' ? '🌾' : p.category === 'snacks' ? '🍫' : '📦'}
                  </div>
                )}
                <div className={styles.cardBody}>
                  <span className={styles.cardName}>{p.name}</span>
                  {p.description && <span className={styles.cardDesc}>{p.description}</span>}
                  <div className={styles.cardMacros}>
                    {/* Каноничните цветове, не преписани на ръка: тук стояха
                        сини и зелени числа, набрани като шестнайсетични, и
                        мазнините в акцента — тоест същият макрос с различен
                        цвят според екрана. */}
                    <span className={styles.macroChip} style={{ color: 'var(--macro-protein)' }}>
                      <Pictogram name="protein" size={11} />{p.protein_per_serving}g
                    </span>
                    <span className={styles.macroChip} style={{ color: 'var(--macro-carbs)' }}>
                      <Pictogram name="carbs" size={11} />{p.carbs_per_serving}g
                    </span>
                    <span className={styles.macroChip} style={{ color: 'var(--macro-fat)' }}>
                      <Pictogram name="fat" size={11} />{p.fat_per_serving}g
                    </span>
                    <span className={styles.macroChip} style={{ color: 'var(--muted)' }}>{p.kcal_per_serving} {t('unit.kcal')}</span>
                  </div>
                  <div className={styles.cardServing}>
                    {t('shop.perServing', { n: p.serving_size, unit: p.serving_unit })}
                  </div>
                </div>
                <div className={styles.cardFooter}>
                  <span className={styles.price}>{formatPrice(p.price_stotinki)}</span>
                  {inCart ? (
                    <div className={styles.qtyRow}>
                      <button type="button" className={styles.qtyBtn} onClick={() => cart.updateQty(p.id, inCart.qty - 1)}>−</button>
                      <span className={styles.qtyNum}>{inCart.qty}</span>
                      <button type="button" className={styles.qtyBtn} onClick={() => cart.updateQty(p.id, inCart.qty + 1)}>+</button>
                    </div>
                  ) : (
                    <button type="button" className={styles.addBtn} onClick={() => cart.addItem(p)}>
                      {t('shop.add')}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {cartOpen && (
        <CartDrawer cart={cart} onClose={() => setCartOpen(false)} onOrderSuccess={() => { setOrderSuccess(true); setCartOpen(false) }} />
      )}

      {managerOpen && (
        <CatalogManager onClose={() => setManagerOpen(false)} />
      )}
    </div>
  )
}
