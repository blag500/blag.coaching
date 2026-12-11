import { test, expect } from '@playwright/test'
import { signIn } from './harness.js'

/* Бележките (/belezhki/) като табло за телефона.
 *
 * Измислени бележки по формата на tablo_notes: едно закъсняло, две за днес
 * напред, утре, след седмица, без час, закачено, от Claude, застояло, и
 * отметнати през последните дни (за темпото). Снимките отиват в shots/. */

const H = 3600e3
const iso = (ms) => new Date(Date.now() + ms).toISOString()
const at = (dayOff, h, m = 0) => { const x = new Date(); x.setDate(x.getDate() + dayOff); x.setHours(h, m, 0, 0); return x.toISOString() }
const row = (o) => ({ body: '', checklist: [], area: null, pinned: false, done: false, done_at: null, remind_at: null, reminded_at: null, by_claude: false, created_at: iso(-3 * 24 * H), updated_at: iso(-H), ...o })

function seed() {
  return [
    row({ id: 'n1', title: 'Обади се на Yellow Door', area: 'si', remind_at: iso(-2 * H) }),
    row({ id: 'n2', title: 'Тренировка — гръб', area: 'body', remind_at: iso(3 * H) }),
    row({ id: 'n3', title: 'Плати тока', area: 'money', remind_at: iso(5 * H), checklist: [{ t: 'ЧЕЗ', done: true }, { t: 'Вода', done: false }] }),
    row({ id: 'n4', title: 'Смяна на маслото', area: 'moto', remind_at: at(1, 9) }),
    row({ id: 'n5', title: 'Курсовата — карта на Самоков', area: 'study', remind_at: at(3, 18) }),
    row({ id: 'n6', title: 'Подарък за рождения ден', area: 'si', remind_at: at(10, 10) }),
    row({ id: 'n7', title: 'Списък за пазаруване', area: 'home', pinned: true, checklist: [{ t: 'Яйца', done: false }, { t: 'Овес', done: true }] }),
    row({ id: 'n8', title: 'Прочети инвеститорската програма', by_claude: true, area: 'life' }),
    row({ id: 'n9', title: 'Стара идея без час', area: 'life', updated_at: iso(-30 * 24 * H), created_at: iso(-30 * 24 * H) }),
    row({ id: 'd1', title: 'Пусни пералнята', area: 'home', done: true, done_at: iso(-1 * H), remind_at: at(0, 8) }),
    row({ id: 'd2', title: 'Отговори на имейла', area: 'si', done: true, done_at: iso(-26 * H) }),
    row({ id: 'd3', title: 'Резервирай час', area: 'body', done: true, done_at: iso(-3 * 24 * H) }),
    row({ id: 'd4', title: 'Документи за СИС', area: 'money', done: true, done_at: iso(-9 * 24 * H) }),
  ]
}

test.describe('бележките', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, { tables: { tablo_notes: seed(), tablo_push: [] } })
  })

  test('таблото, агендата и списъкът', async ({ page }) => {
    await page.goto('/belezhki/')
    // „Сега“ показва закъснялото първо
    const now = page.getByRole('region', { name: 'Сега' })
    await expect(now).toContainText('Обади се на Yellow Door')
    await expect(now).toContainText('закъсняло')
    await expect(page.getByRole('region', { name: 'Седмицата напред' })).toBeVisible()
    await page.screenshot({ path: 'shots/belezhki-dash.png', fullPage: true })

    // „Готово“ от плочката маха закъснялото и дава „Върни“
    await now.getByRole('button', { name: 'Готово' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Готово' })).toBeVisible()
    await expect(now).toContainText('Тренировка — гръб')
    await page.getByRole('button', { name: 'Върни' }).click()
    await expect(now).toContainText('Обади се на Yellow Door')

    // Агендата
    await page.getByRole('navigation').getByRole('button', { name: /Агенда/ }).click()
    await expect(page.getByRole('region', { name: 'Закъснели' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Утре' })).toContainText('Смяна на маслото')
    await page.screenshot({ path: 'shots/belezhki-agenda.png', fullPage: true })

    // Плочката „Застояли“ води в списъка, филтриран
    await page.getByRole('navigation').getByRole('button', { name: /Табло/ }).click()
    await page.getByRole('button', { name: /Застояли/ }).click()
    await expect(page.getByText('Стара идея без час')).toBeVisible()
    await expect(page.getByText('Плати тока')).toHaveCount(0)

    // Търсене
    await page.getByRole('tab', { name: 'Всички', exact: true }).click()
    await page.getByRole('searchbox', { name: 'Търси' }).fill('масл')
    await expect(page.getByText('Смяна на маслото')).toBeVisible()
    await expect(page.getByText('Списък за пазаруване')).toHaveCount(0)
    await page.getByRole('searchbox', { name: 'Търси' }).fill('')
    await page.screenshot({ path: 'shots/belezhki-all.png', fullPage: true })
  })

  test('„+“ записва с час от изречението', async ({ page }) => {
    await page.goto('/belezhki/')
    await page.getByRole('button', { name: 'Нова бележка' }).click()
    const box = page.getByRole('textbox', { name: 'Нова бележка' })
    await expect(box).toBeFocused()
    await box.fill('утре в 7 вечерта купи билети')
    await expect(page.getByRole('button', { name: 'Махни напомнянето' })).toContainText('утре 19:00')
    await page.screenshot({ path: 'shots/belezhki-add.png' })
    await page.getByRole('button', { name: 'Запиши' }).click()
    await page.getByRole('navigation').getByRole('button', { name: /Агенда/ }).click()
    await expect(page.getByRole('region', { name: 'Утре' })).toContainText('купи билети')
  })

  test('плъзгане надясно отмята', async ({ page }) => {
    await page.goto('/belezhki/')
    await page.getByRole('navigation').getByRole('button', { name: /Агенда/ }).click()
    const card = page.getByRole('region', { name: 'Утре' }).locator('li').filter({ hasText: 'Смяна на маслото' })
    const box = await card.boundingBox()
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + 40, y)
    await page.mouse.down()
    for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 40 + i * 18, y)
    await page.mouse.up()
    await expect(page.getByRole('status').filter({ hasText: 'Готово' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Утре' })).toHaveCount(0)
  })

  test('нова област от „+“ и после в „Нагласи“', async ({ page }) => {
    await page.goto('/belezhki/')
    await page.getByRole('button', { name: 'Нова бележка' }).click()
    await page.getByRole('textbox', { name: 'Нова бележка' }).fill('Подготви колата за зимата')
    await page.getByRole('button', { name: '+ Нова' }).click()
    await page.getByRole('textbox', { name: 'Име на областта' }).fill('Кола')
    await page.screenshot({ path: 'shots/belezhki-new-area.png' })
    await page.getByRole('button', { name: 'Добави' }).click()
    await expect(page.getByRole('button', { name: 'Кола' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Запиши' }).click()

    const panel = page.getByRole('region', { name: 'Области' })
    await expect(panel).toContainText('Кола')
    await panel.getByRole('button', { name: 'Нагласи' }).click()
    const sheet = page.getByRole('dialog', { name: 'Области' })
    await sheet.getByRole('button', { name: 'Промени' }).click()
    await sheet.getByRole('textbox', { name: 'Име на областта' }).fill('Колата')
    await sheet.getByRole('button', { name: 'Запази' }).click()
    await expect(sheet).toContainText('Колата')
    await page.screenshot({ path: 'shots/belezhki-areas.png' })
    await sheet.getByRole('button', { name: 'Готово' }).click()
    await expect(panel).toContainText('Колата')
  })
})
