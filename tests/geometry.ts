import { type Browser, type Page, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const sizes = [
  [320, 720],
  [390, 844],
  [768, 1024],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
]
const sections = { inbox: 'Чаты', team: 'Команда', shifts: 'Смены' }
export async function geometry(browser: Browser, app: Page, dir: string) {
  const reference = await browser.newPage({ reducedMotion: 'reduce' })
  await app.emulateMedia({ reducedMotion: 'reduce' })
  await reference.goto(pathToFileURL('spec/Fandem-MVP/design/Fandem-Motion.html').href)
  const items = []
  const errors: string[] = []
  const pages = [reference, app]
  for (const theme of ['light', 'dark']) {
    for (const p of pages) {
      if ((await p.locator('html').getAttribute('data-theme')) !== theme)
        await p.locator('.themebtn').evaluate((n: HTMLButtonElement) => n.click())
      await expect(p.locator('html')).toHaveAttribute('data-theme', theme)
    }
    for (const [width, height] of sizes) {
      for (const p of pages) await p.setViewportSize({ width, height })
      for (const [section, label] of Object.entries(sections)) {
        const records = await Promise.all(
          pages.map(async (p) => {
            await p
              .locator('.navitem[title="' + label + '"]')
              .first()
              .evaluate((el: HTMLButtonElement) => el.click())
            const table = section !== 'inbox'
            await p
              .locator(table ? 'tbody tr' : '.thread .msg')
              .first()
              .waitFor({ timeout: 5000 })
            await p.evaluate(() => document.fonts.ready)
            const dimensions = async (selector: string) => {
              const el = p.locator(selector).first()
              const box = await el.boundingBox()
              assert.ok(box && box.width > 0 && box.height > 0, selector + ' ' + width + ' ' + section)
              return Object.fromEntries(Object.entries(box).map(([k, v]) => [k, Math.round(v)])) as {
                x: number
                y: number
                width: number
                height: number
              }
            }
            const result: Record<string, Awaited<ReturnType<typeof dimensions>>> = {}
            if (table) {
              for (const selector of ['.scroll', 'thead', 'tbody tr'])
                result[selector] = await dimensions(selector)
              const cols = await p
                .locator('table')
                .first()
                .evaluate((t) => [...t.querySelectorAll('th')].map((n) => n.textContent))
              assert.ok(cols.includes('Сотрудник') && cols.length >= 4)
              assert.ok(
                Math.abs((await p.locator('tbody tr').first().locator('td').count()) - cols.length) === 0,
              )
              const scroll = result['.scroll']
              assert.ok(scroll.x >= -1 && scroll.x + scroll.width <= width + 1)
              if (width >= 1366)
                assert.ok(
                  await p
                    .locator('.scroll')
                    .first()
                    .evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
                )
            } else {
              for (const selector of ['.thread', '.composer', '.composer textarea', '.comptools', '.give']) {
                const box = (result[selector] = await dimensions(selector))
                assert.ok(
                  box.y >= -1 &&
                    box.y + box.height <= height + 1 &&
                    box.x >= -1 &&
                    box.x + box.width <= width + 1,
                  selector + ' ' + width,
                )
              }
              assert.ok(result['.thread'].y + result['.thread'].height <= result['.composer'].y)
              await p.locator('.give').click()
              for (const selector of [
                '.modal',
                '.modalbody',
                '.modalbody select',
                '.modalbody textarea',
                '.sheetfoot',
                '.sheetfoot button.primary',
              ]) {
                const box = (result[selector] = await dimensions(selector))
                assert.ok(
                  box.x >= -1 &&
                    box.x + box.width <= width + 1 &&
                    box.y >= -1 &&
                    box.y + box.height <= height + 1,
                  selector + ' ' + width,
                )
              }
              await p.keyboard.press('Escape')
              await expect(p.locator('.modal')).toHaveCount(0)
            }
            return result
          }),
        )
        const delta = Object.fromEntries(
          Object.keys(records[0]).map((k) => [
            k,
            [
              records[1][k].width - records[0][k].width,
              records[1][k].height - records[0][k].height,
              records[1][k].y - records[0][k].y,
            ],
          ]),
        )
        for (const [k, [w, h, y]] of Object.entries(delta)) {
          if (
            section === 'inbox'
              ? Math.abs(h) > 8 || Math.abs(y) > 8 || Math.abs(w) > 12
              : k === 'tbody tr' && Math.abs(h) > 12
          )
            errors.push([width, k, w, h, y].join(' '))
        }
        items.push({ theme, width, height, section, delta, reference: records[0], app: records[1] })
      }
    }
  }
  writeFileSync(dir + 'geometry.json', JSON.stringify(items, null, 2))
  console.log('Geometry', items.length, errors)
  await reference.close()
  assert.deepEqual(errors, [])
}
