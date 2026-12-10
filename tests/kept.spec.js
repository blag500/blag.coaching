import { test, expect } from '@playwright/test'
import { enterApp } from './harness.js'

/* Връщането към раздел показва каквото вече е било прочетено, докато новата
   заявка пътува — не нула вода и празни навици за половин секунда.
   Мрежата тук е нарочно увиснала: ако екранът чакаше нея, числото нямаше да
   се появи изобщо. */
test('„Днес“ помни водата и навиците, докато мрежата мълчи', async ({ page }) => {
  test.setTimeout(90000)
  await enterApp(page)
  const water = page.locator('[class*="waterCount"]').first()
  await expect(water).toHaveText(/^5\//, { timeout: 15000 })
  const habits = await page.locator('[class*="habitsCount"]').first().innerText()

  await page.locator('nav button', { hasText: 'ПОТОК' }).first().click()
  await page.waitForTimeout(800)

  // Оттук нататък тези две таблици не отговарят.
  await page.route(/\/rest\/v1\/(water_logs|habit_completions)/, () => {})

  await page.locator('nav button', { hasText: 'ДНЕС' }).first().click()
  await expect(water).toHaveText(/^5\//, { timeout: 3000 })
  await expect(page.locator('[class*="habitsCount"]').first()).toHaveText(habits)
})
