import { geometry } from './geometry.ts'
import { chromium } from 'playwright'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import sharp from 'sharp'
import pixelmatch from 'pixelmatch'
import shots from '../spec/Fandem-MVP/design/screens/index.json' with { type: 'json' }
import { preset, profiles } from '../packages/contracts/index.ts'
import assert from 'node:assert/strict'
process.env.FD_SHOW = '1'
const { fresh, start, stop, db, origin, base } = await import('./harness.ts')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const dir = 'evidence/visual/'
mkdirSync(dir, { recursive: true })
const report = []
try {
  await fresh()
  const referenceTime = '2026-12-25T12:00:00Z'
  await start({ TEST_CLOCK: referenceTime })
  for (const s of shots) {
    const { width, height, file } = s
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    // The calendar reads the browser date. Keep it aligned with the API and reference.
    await page.clock.setFixedTime(new Date(referenceTime))
    page.setDefaultTimeout(5000)
    page.on('pageerror', (e) => console.error(file, e.message))
    const headers = { Origin: origin, 'Idempotency-Key': crypto.randomUUID() }
    const res = await page.request.post(base + '/demo/sessions', { headers, data: { profileId: s.profile } })
    assert.equal(res.status(), 200)
    const role = profiles.find((p) => p.id === s.profile)!.role
    const cfg = { ...preset(role), theme: s.theme, compact: file === 'compact.png', motion: 2 }
    const current = (await (await page.request.get(base + '/me/preferences')).json()).data
    const save = await page.request.put(base + '/me/preferences', {
      headers: {
        ...headers,
        'Idempotency-Key': crypto.randomUUID(),
        'If-Match': '"' + current.version + '"',
      },
      data: cfg,
    })
    assert.equal(save.status(), 200)
    await page.goto(origin + '/' + s.section)
    await page.waitForSelector('header')
    if (s.section === 'inbox') await page.locator('.conversation').waitFor()
    if (s.section === 'home') await page.locator('.dashboard').waitFor()
    const click = async (name: string) => page.getByRole('button', { name, exact: true }).first().click()
    if (s.panel === 'custom')
      await click(file === 'widgets.png' ? 'Настроить виджеты' : 'Настроить интерфейс')
    if (s.panel === 'give') await click('Передать чат')
    if (s.panel === 'album') await click('Backstage')
    await page.waitForTimeout(420)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((x) => x.decode().catch(() => {})))
    })
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll('body,#app,main,header,.conversation,.page,.sheetbody,.modalbody')]
        .filter((x) => x.scrollWidth > x.clientWidth + 2)
        .map((x) => x.className || x.tagName),
    )
    const actual = await page.screenshot({ path: dir + file, animations: 'disabled' })
    const ref = readFileSync('spec/Fandem-MVP/design/screens/' + file)
    const a = PNG.sync.read(ref),
      b = PNG.sync.read(actual),
      diff = new PNG({ width, height })
    const different = pixelmatch(a.data, b.data, diff.data, width, height, { threshold: 0.1 })
    const delta = PNG.sync.write(diff)
    writeFileSync(dir + 'diff-' + file, delta)
    const thumb = await Promise.all(
      [ref, actual, delta].map((buf) =>
        sharp(buf).resize(430, 300, { fit: 'contain', background: '#dddddd' }).toBuffer(),
      ),
    )
    await sharp({ create: { width: 1290, height: 300, channels: 3, background: '#fff' } })
      .composite(thumb.map((input, i) => ({ input, left: 430 * i, top: 0 })))
      .webp()
      .toFile(dir + file + '.webp')
    const item = {
      file,
      width,
      height,
      overflow,
      different,
      percent: +((different * 100) / width / height).toFixed(2),
    }
    console.log(file, item.percent, overflow)
    report.push(item)
    writeFileSync(dir + 'visual.json', JSON.stringify(report, null, 2))
    await page.close()
  }
  const p = await browser.newPage()
  const login = await p.request.post(base + '/demo/sessions', {
    headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
    data: { profileId: 'mark' },
  })
  assert.equal(login.status(), 200)
  // The last desktop shot has compact mode on. Restore Mark's regular
  // density explicitly before comparing the two live DOMs.
  const pref = (await (await p.request.get(base + '/me/preferences')).json()).data
  assert.ok(
    (
      await p.request.put(base + '/me/preferences', {
        headers: {
          Origin: origin,
          'Idempotency-Key': crypto.randomUUID(),
          'If-Match': '"' + pref.version + '"',
        },
        data: { ...preset('owner'), theme: 'light', motion: 2, compact: false },
      })
    ).ok(),
  )
  const dimensions = []
  for (const [width, height] of [
    [320, 720],
    [390, 844],
    [768, 1024],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    await p.setViewportSize({ width, height })
    for (const section of ['home', 'inbox', 'money', 'calendar', 'vault', 'tasks', 'settings']) {
      await p.goto(origin + '/' + section)
      await p.locator('header').waitFor()
      await p.waitForTimeout(150)
      const overflow = await p.evaluate(() =>
        [...document.querySelectorAll('#app,main,header,.page,.conversation')]
          .filter((x) => x.scrollWidth > x.clientWidth + 2)
          .map((x) => x.className || x.tagName),
      )
      dimensions.push({ width, height, section, overflow })
    }
  }
  writeFileSync(dir + 'responsive.json', JSON.stringify(dimensions, null, 2))
  console.log(
    'overflow',
    dimensions.filter((x) => x.overflow.length),
  )
  await geometry(browser, p, dir)
  assert.equal(report.length, 31)
  assert.deepEqual(
    [...report, ...dimensions].filter((x) => x.overflow.length > 0),
    [],
  )
} finally {
  await browser.close()
  await stop()
  await db.end()
}
