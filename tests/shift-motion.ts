import { chromium, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fresh, start, user, stop, db, origin, base, A } from './harness.ts'
const out = 'evidence/0.1.1/'
const dir = resolve('.local/shift-motion')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const viewports = [
  [1440, 900],
  [320, 720],
  [390, 844],
  [768, 1024],
  [1366, 768],
  [1920, 1080],
]
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' })
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const menu = (name: string) => page.locator('.nav').getByRole('button', { name, exact: true })
const frames: { file: string; t: number }[] = []
const video = process.env.FD_FFMPEG
const cdp = await page.context().newCDPSession(page)
const sizes: unknown[] = []
const failures: string[] = []
page.on('pageerror', (e) => failures.push(e.message))
page.setDefaultTimeout(7500)
try {
  mkdirSync(out, { recursive: true })
  await fresh()
  await start()
  const lead = await user('mark')
  const op = await user('lera')
  const response = await page.request.post(base + '/demo/sessions', {
    headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
    data: { profileId: 'lera' },
  })
  expect(response.status()).toBe(200)
  await page.goto(origin + '/home')
  await page.locator('.dashboard').waitFor()
  await page.waitForTimeout(600)
  if (video) {
    mkdirSync(dir, { recursive: true })
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
      const file = frames.length + '.jpg'
      writeFileSync(resolve(dir, file), Buffer.from(data, 'base64'))
      frames.push({ file, t: metadata.timestamp! * 1000 })
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92 })
  }
  await page.evaluate(() => {
    const trace = { max: 0, durations: [] as number[], active: '' }
    Object.assign(window, { navTrace: trace })
    const seen = new Set<Animation>()
    function frame() {
      const nav = document.querySelector('.nav')!
      const moves = nav
        .getAnimations({ subtree: true })
        .filter((a) => (a.effect as KeyframeEffect).pseudoElement === '::before')
      trace.max = Math.max(trace.max, moves.length)
      for (const a of moves)
        if (!seen.has(a)) {
          seen.add(a)
          trace.durations.push(Number(a.effect!.getTiming().duration))
        }
      trace.active = nav.querySelector('.active')!.getAttribute('aria-label')!
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  const trace = () =>
    page.evaluate(
      () =>
        (window as unknown as { navTrace: { max: number; durations: number[]; active: string } }).navTrace,
    )
  const list = [
    'Чаты',
    'Подписчики',
    'Задачи',
    'Подписчики',
    'Чаты',
    'Задачи',
    'Медиатека',
    'Шаблоны',
    'Смены',
    'Задачи',
    'Медиатека',
    'Подписчики',
    'Задачи',
    'Обзор',
  ]
  for (const [index, title] of list.entries()) {
    if (index === 7) {
      await click('Сменить тему')
      await page.waitForTimeout(540)
    }
    const el = menu(title)
    if (index === 0) await el.press('Enter')
    else await el.click()
    await expect(el).toHaveClass(/active/)
    await page.waitForTimeout(96)
  }
  await page.waitForTimeout(285)
  const observed = await trace()
  expect(observed.max).toBe(1)
  expect(observed.durations).toEqual(list.map(() => 235))
  await menu('Обзор').click()
  await page.waitForTimeout(100)
  expect(await trace()).toEqual(observed)
  await menu('Чаты').click()
  await click('Начать смену')
  await click('Взять чат')
  await page.getByPlaceholder('Написать сообщение…').fill('Спасибо за покупку!')
  await click('Отправить в демо')
  await page.locator('.msg.out').first().waitFor()
  const path = A + '/chats/c01/offers'
  const priceMinor = 4000
  const { previewId, fileIds } = await op.api(path + '/preview', {
    albumId: 'album0',
    priceMinor,
    allowRepeat: false,
  })
  const offer = await op.api(path, { previewId, fileIds, priceMinor }, 2)
  await lead.api(A + '/source/control', { action: 'purchase', offerId: offer.id, eventId: 'check' })
  // Derive the refund time from the sale. Windows processes can sample different wall clocks.
  const [sale] = await lead.api(A + '/ledger')
  expect(sale.externalId).toBe('demo-check')
  const f = new FormData()
  f.append(
    'file',
    new Blob([
      'account,external_id,kind,parent_id,occurred_at,currency,amount_minor\nstudio-a,r,refund,demo-check,' +
        new Date(Date.parse(sale.occurredAt) + 1).toISOString() +
        ',USD,-1000\n',
    ]),
    'refund.csv',
  )
  const batch = await lead.api(A + '/imports', f)
  expect(batch.errors).toEqual([])
  await lead.api(A + '/imports/' + batch.id + '/confirm', {}, 1)
  await menu('Смены').click()
  await page.waitForTimeout(525)
  page.once('dialog', async (d) => {
    expect(d.message()).toContain('c01')
    await d.accept()
  })
  await click('Завершить смену')
  const result = page.getByRole('dialog', { name: 'Итоги смены' })
  await expect(result.locator('.shift-money dd')).toHaveText(['$30', '$3'])
  await expect(result.locator('.shift-stats dd').first()).toHaveText('1')
  await page.waitForTimeout(1700)
  if (video) {
    await cdp.send('Page.stopScreencast')
    frames.sort((a, b) => a.t - b.t)
    const files = []
    for (let i = 0, t = frames[0].t; t < frames.at(-1)!.t + 1450; t += 40) {
      while (i + 1 < frames.length && frames[i + 1].t <= t) i++
      files.push("file '" + frames[i].file + "'")
    }
    writeFileSync(resolve(dir, 'frames.txt'), files.join('\n') + '\n')
    execFileSync(
      video,
      [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'concat',
        '-safe',
        '1',
        '-i',
        'frames.txt',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        resolve('.local/Fandem-0.1.1.mp4'),
      ],
      { cwd: dir },
    )
  }
  await page.keyboard.press('Escape')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const theme of ['dark', 'light']) {
    await page.setViewportSize({ width: 1440, height: 900 })
    if (theme === 'light') await click('Сменить тему')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await click('Итоги')
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height })
      await expect(result.locator('.shift-money dd')).toHaveText(['$30', '$3'])
      await expect(result.getByText('Готово')).toBeInViewport()
      expect(
        await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll('dialog,.shift-money dd,.shift-stats dd'),
          ].every((el) => el.scrollWidth <= el.clientWidth + 1),
        ),
      ).toBe(true)
      sizes.push({ theme, width, height })
      await page.screenshot({ path: out + theme + '-' + width + '.png' })
    }
    await page.keyboard.press('Escape')
    await expect(result).toHaveCount(0)
  }
  await page.setViewportSize({ width: 320, height: 720 })
  await click('Открыть меню')
  await menu('Чаты').press('Enter')
  await expect(page.locator('.chatroot .empty')).toBeVisible()
  expect(failures).toEqual([])
  writeFileSync(out + 'motion.json', JSON.stringify({ observed, sizes, failures }, null, 2))
  console.log('A1/A2', observed, sizes.length)
} finally {
  await browser.close()
  await stop()
  await db.end()
}
