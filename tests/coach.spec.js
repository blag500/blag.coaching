import { test, expect } from '@playwright/test'
import { enterApp, today } from './harness.js'
import { attention, byAttention } from '../src/components/Coach/attention.js'

/* Треньорската страна нямаше нито един тест, а там се сменят целите на чужди
   хора. Тук са: къде каца треньорът, как е подреден списъкът, има ли изход от
   всеки негов екран и отваря ли се всеки раздел в картона на клиент. */

test.describe('Кой клиент иска внимание', () => {
  const T = '2026-12-10'
  test('писалият е пръв, после мълчалият, после останалите', () => {
    expect(attention({ unread: 2, lastActive: T }, T)).toEqual({ rank: 0, why: 'wrote' })
    expect(attention({ lastActive: null }, T)).toEqual({ rank: 1, why: 'never' })
    expect(attention({ lastActive: '2026-12-05' }, T)).toEqual({ rank: 1, why: 'quiet', days: 5 })
    expect(attention({ lastActive: '2026-12-08' }, T)).toEqual({ rank: 2, why: null, days: 2 })
    expect(attention({ lastActive: T }, T)).toEqual({ rank: 3, why: null, days: 0 })
  })

  test('вътре в една спешност по-дълго мълчалият е по-напред', () => {
    const rows = [
      { name: 'А', att: attention({ lastActive: T }, T) },
      { name: 'Б', att: attention({ lastActive: '2026-12-06' }, T) },
      { name: 'В', att: attention({ lastActive: '2026-12-01' }, T) },
      { name: 'Г', att: attention({ unread: 1, lastActive: T }, T) },
    ]
    expect(rows.sort(byAttention).map(r => r.name)).toEqual(['Г', 'В', 'Б', 'А'])
  })
})

const ME = '00000000-0000-4000-8000-000000000001'
const CLIENTS = [
  { id: 'c-ana',   role: 'client', name: 'Ана Тест',   email: 'ana@primer.bg',   plan: 'pro', plan_pending: false, calories: 1800, protein: 130, carbs: 180, fat: 55, habits: [], training_plan: [] },
  { id: 'c-boris', role: 'client', name: 'Борис Тест', email: 'boris@primer.bg', plan: 'pro', plan_pending: false, calories: 2600, protein: 190, carbs: 280, fat: 80, habits: [], training_plan: [] },
  { id: 'c-vera',  role: 'client', name: 'Вера Тест',  email: 'vera@primer.bg',  plan: 'pro', plan_pending: false, calories: 2000, protein: 140, carbs: 200, fat: 60, habits: [], training_plan: [] },
]
const SEED = {
  profile: { role: 'coach' },
  tables: {
    profiles: CLIENTS,
    food_logs: [
      { id: 'a1', user_id: 'c-ana',   date: today(),  name: 'Овес', grams: 80, kcal: 300, protein: 10, carbs: 50, fat: 5, meal_type: 'breakfast' },
      { id: 'b1', user_id: 'c-boris', date: today(5), name: 'Ориз', grams: 200, kcal: 260, protein: 5, carbs: 56, fat: 1, meal_type: 'lunch' },
      { id: 'v1', user_id: 'c-vera',  date: today(1), name: 'Яйца', grams: 120, kcal: 180, protein: 15, carbs: 1, fat: 13, meal_type: 'breakfast' },
    ],
    messages: [
      { id: 'mv', from_user_id: 'c-vera', to_user_id: ME, content: 'Може ли да сменим четвъртък?', photo_url: null, read_at: null, created_at: new Date().toISOString() },
    ],
  },
}

test.describe('Треньорът', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120000)
    await enterApp(page, SEED)
  })

  test('каца при клиентите, а лентата започва с тях', async ({ page }) => {
    const tab = page.locator('nav').first().locator('button', { hasText: 'КЛИЕНТИ' }).first()
    await expect(tab).toHaveAttribute('aria-current', 'page', { timeout: 10000 })
    await expect(page.locator('nav').first().locator('button', { hasText: 'ДНЕС' })).toHaveCount(0)
    await expect(page.getByText('Ана Тест')).toBeVisible()
  })

  test('списъкът е по спешност: писалата, мълчалият, останалите', async ({ page }) => {
    await expect(page.getByText('Вера Тест')).toBeVisible({ timeout: 10000 })
    const names = await page.locator('[class*="clientName"]').allTextContents()
    const order = ['Вера Тест', 'Борис Тест', 'Ана Тест'].map(n => names.indexOf(n))
    expect(order.every(i => i >= 0), names.join(' | ')).toBeTruthy()
    expect(order[0]).toBeLessThan(order[1])
    expect(order[1]).toBeLessThan(order[2])
    await expect(page.locator('[data-attention="wrote"]')).toHaveText('писа ти')
    await expect(page.locator('[data-attention="quiet"]')).toHaveCount(1)
  })

  test('всеки негов екран има меню', async ({ page }) => {
    for (const name of ['ДНЕС', 'ПОРЪЧКИ', 'МАГАЗИН', 'КЛИЕНТИ']) {
      await page.locator('header button[aria-label="Меню"]').first().click()
      await page.waitForTimeout(500)
      await page.locator('[role="navigation"]').getByText(name, { exact: true }).first().click()
      await page.waitForTimeout(1200)
      await expect(page.getByText('Нещо се счупи'), name).toHaveCount(0)
      await expect(page.locator('header button[aria-label="Меню"]').first(), name).toBeVisible()
    }
  })

  test('„Мой ден“ го няма; писалият клиент отваря на разговора', async ({ page }) => {
    await page.locator('header button[aria-label="Меню"]').first().click()
    await page.waitForTimeout(500)
    await expect(page.locator('[role="navigation"]').getByText('МОЙ ДЕН', { exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.goto('/')
    await page.getByText('Вера Тест').first().click()
    const groups = page.getByRole('tablist', { name: 'Групи в картона' }).getByRole('tab')
    await expect(groups.nth(1)).toHaveAttribute('aria-selected', 'true')
    await page.locator('[class*="backBtn"]').first().click()
    await page.getByText('Ана Тест').first().click()
    await expect(groups.nth(0)).toHaveAttribute('aria-selected', 'true')
  })

  test('картонът: четири групи, всеки раздел се отваря', async ({ page }) => {
    test.setTimeout(180000)
    await page.getByText('Ана Тест').first().click()
    const groups = page.getByRole('tablist', { name: 'Групи в картона' }).getByRole('tab')
    await expect(groups).toHaveCount(4)
    let seen = 0
    for (let g = 0; g < 4; g++) {
      await groups.nth(g).click()
      await page.waitForTimeout(500)
      const subs = page.locator('[class*="tabBar"] button')
      const n = await subs.count()
      for (let i = 0; i < Math.max(n, 1); i++) {
        if (n) { await subs.nth(i).click(); await page.waitForTimeout(700) }
        seen += 1
        await expect(page.getByText('Нещо се счупи'), `група ${g}, раздел ${i}`).toHaveCount(0)
      }
    }
    // Тринайсетте раздела са на мястото си — само са подредени в групи.
    expect(seen).toBe(13)
  })

  test('целите на клиента се записват на неговия ред', async ({ page }) => {
    const sent = []
    page.on('request', r => {
      if (r.method() === 'PATCH' && r.url().includes('/rest/v1/profiles')) sent.push({ url: decodeURIComponent(r.url()), body: r.postData() })
    })
    await page.getByText('Ана Тест').first().click()
    const kcal = page.locator('[class*="macroBar"] input').first()
    await expect(kcal).toHaveValue('1800')
    await kcal.fill('1750')
    await page.locator('[class*="macroSaveBtn"]').click()
    await expect.poll(() => sent.length).toBeGreaterThan(0)
    expect(sent[0].url).toContain('id=eq.c-ana')
    expect(JSON.parse(sent[0].body)).toMatchObject({ calories: 1750, protein: 130, carbs: 180, fat: 55 })
  })
})
