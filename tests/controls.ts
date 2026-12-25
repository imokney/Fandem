import { chromium, expect, type Page } from '@playwright/test'
import { profiles, sections, ui } from '../packages/contracts/index.ts'
process.env.FD_SHOW = '1'
const { fresh, start, stop, db, origin, base } = await import('./harness.ts')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const button = (p: Page, title: string) => p.getByRole('button', { name: title, exact: true }).first()
const click = (p: Page, title: string) => button(p, title).click()
const errors: string[] = []
try {
  await fresh()
  await start({ TEST_CLOCK: '2026-12-25T18:00:00Z' })
  for (const { id, role } of profiles) {
    const page = await browser.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    const response = await page.request.post(base + '/demo/sessions', {
      headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
      data: { profileId: id },
    })
    expect(response.status()).toBe(200)
    const denied = ui.navigation.filter((x) => !sections(role).includes(x.id))
    for (const item of denied) {
      await page.goto(origin + item.route)
      await expect(page).toHaveURL(origin + '/home')
      await expect(page.locator('.navitem[title="' + item.label + '"]')).toHaveCount(0)
    }
    console.log(id, denied.length, 'restricted routes redirected to /home')
    if (id === 'mark') {
      page.setDefaultTimeout(5500)
      for (const [width, height] of [
        [320, 720],
        [390, 844],
        [768, 1024],
        [1366, 768],
        [1440, 900],
        [1920, 1080],
      ]) {
        await page.setViewportSize({ width, height })
        await page.goto(origin + '/home')
        const open = async (title: string) => {
          if (width <= 1050) await click(page, 'Открыть меню')
          await page.locator('.navitem[title="' + title + '"]').click()
        }
        await open('Задачи')
        await click(page, 'Новая задача')
        await page.keyboard.press('Tab')
        await expect(page.locator('dialog :focus')).toHaveCount(1)
        const name = 'Контроль ' + width
        await page.locator('dialog input[name=title]').fill(name)
        await page.locator('dialog select[name=user]').selectOption('lera')
        await click(page, 'Сохранить')
        await expect(page.getByText(name, { exact: true })).toBeVisible()
        await click(page, 'Новая задача')
        await page.keyboard.press('Escape')
        await expect(button(page, 'Новая задача')).toBeFocused()
        await open('Аналитика')
        await page.getByLabel('Период').selectOption('7')
        await click(page, 'Контент')
        await expect(page.locator('table')).toContainText('Категория')
        await click(page, 'Операторы')
        await expect(page.locator('table')).toContainText('Сотрудник')
        await page.locator('.metric').first().click()
        await expect(page).toHaveURL(/money.*from=.*to=.*filter=sale/)
        await expect(page.locator('table').first()).toContainText('Продажа')
        const row = page.locator('tbody button.link').first()
        await row.click()
        await expect(page.locator('dialog')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(row).toBeFocused()
        await expect(page.locator('dialog')).toHaveCount(0)
        await click(page, 'Настроить интерфейс')
        await click(page, 'Тёмная')
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
        await click(page, 'Светлая')
        await expect(page.locator('dialog').getByText(/сохранено/)).toBeVisible()
        await click(page, 'Готово')
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        console.log(width, height, 'task assigned, focus returned, analytics → sale → register, themes OK')
      }
    }
    await page.close()
  }
  expect(errors).toEqual([])
  console.log('FD-T09,33,36,37 OK')
} finally {
  await browser.close()
  await stop()
  await db.end()
}
