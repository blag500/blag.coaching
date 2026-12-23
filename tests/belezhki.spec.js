import { test, expect } from '@playwright/test'
import { signIn } from './harness.js'

/* Бележките (/belezhki/) като табло за телефона.
 *
 * Измислени бележки по формата на tablo_notes: едно закъсняло, две за днес
 * напред, утре, след седмица, без час, закачено, от Claude, застояло, и
 * отметнати през последните дни (за темпото). Снимките отиват в shots/. */

// service worker-ът за известията пуска заявките покрай фалшивата база в WebKit
test.use({ serviceWorkers: 'block' })

const H = 3600e3
const iso = (ms) => new Date(Date.now() + ms).toISOString()
// „по-късно днес“, но никога след полунощ — иначе вечер пускът мести бележката в „Утре“
const soon = (h) => { const end = new Date(); end.setHours(23, 50, 0, 0); return new Date(Math.min(Date.now() + h * H, Math.max(Date.now() + 5 * 60e3, end.getTime()))).toISOString() }
const at = (dayOff, h, m = 0) => { const x = new Date(); x.setDate(x.getDate() + dayOff); x.setHours(h, m, 0, 0); return x.toISOString() }
const row = (o) => ({ body: '', checklist: [], area: null, pinned: false, done: false, done_at: null, remind_at: null, reminded_at: null, by_claude: false, created_at: iso(-3 * 24 * H), updated_at: iso(-H), ...o })

function seed() {
  return [
    row({ id: 'n1', title: 'Обади се на Yellow Door', area: 'si', remind_at: iso(-2 * H) }),
    row({ id: 'n2', title: 'Тренировка — гръб', area: 'body', remind_at: soon(3) }),
    row({ id: 'n3', title: 'Плати тока', area: 'money', remind_at: soon(5), checklist: [{ t: 'ЧЕЗ', done: true }, { t: 'Вода', done: false }] }),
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

const P = (kcal, protein, carbs, fat) => ({ kcal, protein, carbs, fat })
const rec = (o) => ({ author: null, url: null, photo: null, prep_min: null, servings: 1, ingredients: [], steps: [], macros: null, tags: [], notes: null, fav: false, cooked: 0, cooked_at: null, by_claude: false, created_at: iso(-9 * 24 * H), updated_at: iso(-H), ...o })
function recipes() {
  return [
    rec({ id: 'r1', title: 'Телешки боул', kind: 'main', source: 'cheatcode', photo: '/cheatcode/kayma.jpg', prep_min: 25, fav: true,
      ingredients: [{ name: 'Телешка кайма', qty: 250, unit: 'г', note: 'сурова', per100: P(156, 22.51, 0.5, 6.96) }, { name: 'Ориз', qty: 100, unit: 'г', per100: P(339, 8.5, 75, 0) }, { name: 'Подправки', qty: 0, unit: 'на вкус' }],
      steps: ['Сваряваш ориза.', 'Запържваш каймата без олио.'] }),
    rec({ id: 'r2', title: 'Анаболно кремче', kind: 'breakfast', source: 'cheatcode', photo: '/cheatcode/yagodi.jpg', prep_min: 7,
      ingredients: [{ name: 'Овесени трици', qty: 100, unit: 'г', per100: P(246, 17.3, 66.2, 7) }, { name: 'Какао', qty: 20, unit: 'г', per100: P(228, 19.6, 57.9, 13.7) }] }),
    rec({ id: 'r3', title: 'Палачинки с банан', kind: 'breakfast', source: 'own', cooked: 2, cooked_at: iso(-20 * 24 * H) }),
    rec({ id: 'r4', title: 'Мусака на мама', kind: 'main', source: 'other', author: 'мама', macros: P(520, 28, 40, 26) }),
  ]
}

test.describe('бележките', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, { tables: { tablo_notes: seed(), tablo_push: [], tablo_recipes: recipes(), tablo_money: [] } })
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
    // в средата — иначе картата остава под долната лента и жестът пада върху нея
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const box = await card.boundingBox()
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + 40, y)
    await page.mouse.down()
    for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 40 + i * 18, y)
    await page.mouse.up()
    await expect(page.getByRole('status').filter({ hasText: 'Готово' })).toBeVisible()
    // само картата — вечер „Плати тока“ (сега + 5 ч) също се пада утре
    await expect(page.getByRole('region', { name: 'Утре' }).locator('li').filter({ hasText: 'Смяна на маслото' })).toHaveCount(0)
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

  test('за пробване: отделен раздел, копие в моите с моя снимка', async ({ page }) => {
    const list = [...recipes(), rec({ id: 't1', title: 'Мак енд чийз с котидж', kind: 'main', source: 'other', author: 'Alex Kirov', to_try: true, photo: '/cheatcode/kayma.jpg', macros: P(398, 26, 32, 18) })]
    await signIn(page, { tables: { tablo_notes: seed(), tablo_push: [], tablo_recipes: list, tablo_money: [] } })
    const uploads = []
    await page.route('**/storage/v1/object/recipe-photos/**', (r) => { uploads.push(r.request().url()); return r.fulfill({ json: { Key: 'x' } }) })
    await page.goto('/belezhki/')
    await page.getByRole('button', { name: 'Рецепти' }).click()
    const book = page.getByRole('group', { name: 'Книга' })
    await expect(page.getByRole('list').getByRole('button', { name: /Мусака/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Мак енд чийз/ })).toHaveCount(0)
    await book.getByRole('button', { name: 'За пробване · 1' }).click()
    await expect(page.getByRole('button', { name: /Мусака/ })).toHaveCount(0)
    await page.screenshot({ path: 'shots/belezhki-try.png' })
    await page.getByRole('list').getByText('Мак енд чийз с котидж').click()
    const sheet = page.getByRole('dialog', { name: 'Мак енд чийз с котидж' })
    await expect(sheet).toContainText('Не съм я правил още.')
    await sheet.getByRole('button', { name: /Копирай в моите/ }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: 'shots/belezhki-try-sheet.png' })
    await sheet.getByRole('button', { name: /Копирай в моите/ }).click()
    const ed = page.getByRole('dialog', { name: 'Копие в моите' })
    await ed.locator('input[type=file]').setInputFiles('public/cheatcode/yagodi.jpg')
    await page.screenshot({ path: 'shots/belezhki-copy.png' })
    await ed.getByRole('button', { name: 'Запиши' }).click()
    await expect(page.getByRole('dialog', { name: 'Мак енд чийз с котидж' })).toContainText('Мои · по Alex Kirov')
    expect(uploads).toHaveLength(1)
    await expect(page.locator('img[src*="recipe-photos"]').first()).toBeAttached()
    await page.getByRole('dialog', { name: 'Мак енд чийз с котидж' }).getByRole('button', { name: 'Затвори' }).click()
    await expect(book.getByRole('button', { name: 'Рецепти' })).toHaveAttribute('aria-pressed', 'true')
    await expect(book.getByRole('button', { name: 'За пробване · 1' })).toBeVisible()   // оригиналът остава
  })

  test('рецептите: предложение, порции, пазар и нова рецепта', async ({ page }) => {
    await page.goto('/belezhki/')
    await page.getByRole('button', { name: 'Рецепти' }).click()
    await expect(page.getByRole('heading', { name: 'Рецепти' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Какво да ядем' })).toBeVisible()
    await page.screenshot({ path: 'shots/belezhki-recipes.png' })

    // филтър по източник и търсене по съставка
    await page.getByRole('group', { name: 'Откъде' }).getByRole('button', { name: 'Чужди' }).click()
    await expect(page.getByRole('button', { name: /Мусака на мама/ })).toBeVisible()
    await expect(page.getByRole('list').getByRole('button', { name: /Палачинки/ })).toHaveCount(0)
    await page.getByRole('group', { name: 'Откъде' }).getByRole('button', { name: 'Всички' }).click()
    await page.getByRole('searchbox', { name: 'Търси рецепта' }).fill('кайма')
    await expect(page.getByRole('list').getByRole('button', { name: /Телешки боул/ })).toBeVisible()
    await expect(page.getByRole('list').getByRole('button', { name: /Анаболно/ })).toHaveCount(0)

    // снимката в решетката се отваря на цял екран, оттам — към рецептата
    await page.getByRole('list').getByRole('button', { name: /Телешки боул/ }).locator('img').click()
    const zoom = page.getByRole('dialog', { name: 'Снимката на Телешки боул' })
    await expect(zoom.getByRole('img', { name: 'Телешки боул' })).toBeVisible()
    await page.screenshot({ path: 'shots/belezhki-recipe-zoom.png', animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(zoom).toHaveCount(0)

    // листът: порциите мерят съставките и макросите
    await page.getByRole('list').getByRole('button', { name: /Телешки боул/ }).getByText('Телешки боул').click()
    const sheet = page.getByRole('dialog', { name: 'Телешки боул' })
    await expect(sheet.getByRole('region', { name: 'Макроси' })).toContainText('729')
    await sheet.getByRole('button', { name: 'Повече порции' }).click()
    await expect(sheet).toContainText('500 г')
    await expect(sheet.getByRole('region', { name: 'Макроси' })).toContainText('1458')
    await page.screenshot({ path: 'shots/belezhki-recipe.png' })
    await sheet.getByRole('button', { name: 'Снимката на цял екран' }).click()
    await page.getByRole('dialog', { name: 'Снимката на Телешки боул' }).getByRole('button', { name: 'Затвори снимката' }).click()
    await expect(sheet).toBeVisible()

    // „За пазара“ без ориза (имаш го) → бележка със списък
    await sheet.getByRole('button', { name: /Ориз/ }).click()
    await sheet.getByRole('button', { name: 'За пазара' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'за пазара' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Сготвих го' }).click()
    await expect(sheet).toContainText('Сготвено 1 път')

    // „Къстъм“: начин да го направиш някой път
    await sheet.getByRole('group', { name: 'Изглед' }).getByRole('button', { name: /Къстъм/ }).click()
    await expect(sheet).toContainText('Още няма варианти')
    await sheet.getByRole('textbox', { name: 'Нов вариант' }).fill('С пуешка кайма и киноа вместо ориз')
    await sheet.getByRole('button', { name: 'Добави' }).click()
    await expect(sheet).toContainText('С пуешка кайма и киноа')
    await expect(sheet.getByRole('button', { name: 'Къстъм · 1' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Пробвах го' }).click()
    await expect(sheet).toContainText('Пробвано 1 път')
    await page.screenshot({ path: 'shots/belezhki-recipe-custom.png' })
    await sheet.getByRole('button', { name: 'Затвори' }).click()

    // нова рецепта от „+“
    await page.getByRole('button', { name: 'Нова рецепта' }).click()
    const ed = page.getByRole('dialog', { name: 'Нова рецепта' })
    await ed.getByRole('textbox', { name: 'Име' }).fill('Овесена каша с ябълка')
    await ed.getByRole('button', { name: 'Закуска' }).click()
    await ed.getByRole('textbox', { name: /Съставки/ }).fill('60 г овесени ядки\n1 бр ябълка, настъргана\n200 мл мляко\nканела')
    await expect(ed).toContainText('Разчетох 4')
    await page.screenshot({ path: 'shots/belezhki-recipe-new.png' })
    await ed.getByRole('button', { name: 'Запиши' }).click()
    const made = page.getByRole('dialog', { name: 'Овесена каша с ябълка' })
    await expect(made).toContainText('60 г')
    await expect(made).toContainText('канела')
    await made.getByRole('button', { name: 'Затвори' }).click()

    // бележката от пазара е в „Всички“
    await page.getByRole('navigation', { name: 'Изгледи' }).getByRole('button', { name: 'Всички' }).click()
    await expect(page.getByText('Пазар: Телешки боул')).toBeVisible()
  })

  test('парите се отварят от лентата', async ({ page }) => {
    await page.goto('/belezhki/')
    await page.getByRole('button', { name: 'Пари' }).click()
    await expect(page.getByRole('heading', { name: 'Пари' })).toBeVisible()
    await expect(page.getByText(/Още няма данни|Зарежда/)).toBeVisible()
  })
})
