import { chromium, expect, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
process.env.FD_SHOW = '1'
const { fresh, start, stop, db, origin, base, A, user } = await import('./harness.ts')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const viewport = { width: 1440, height: 900 }
const reference = pathToFileURL('spec/Fandem-MVP/design/Fandem-Motion.html').href
const dir = 'evidence/revision/'
mkdirSync(dir, { recursive: true })
type Capture = {
  samples?: Array<{ opacity: string; transform: string; progress: number | null }>
  widgets?: number[]
  widgetIndex?: number
  node: string
  ms: number
  delay: number
  ease: string
  frames: Record<string, string | number | null | undefined>[]
  width: number
  pseudo: string | null
}
declare global {
  interface Window {
    releaseTheme?: () => void
    trace: Capture[]
    circles: { duration: number; x: string; y: string; radius: string; ease?: string }[]
  }
}
async function instrument(page: Page) {
  await page.addInitScript(() => {
    window.trace = []
    window.circles = []
    if (document.startViewTransition) {
      const original = document.startViewTransition.bind(document)
      document.startViewTransition = (update) => {
        const tx = original(update)
        tx.ready.then(
          () => {
            const root = document.documentElement
            const style = getComputedStyle(root, '::view-transition-new(root)')
            const v = (s: string) => root.style.getPropertyValue(s)
            window.circles.push({
              duration: parseFloat(style.animationDuration) * 1000,
              x: v('--from-x'),
              y: v('--from-y'),
              radius: v('--radius'),
              ease: style.animationTimingFunction,
            })
          },
          () => {},
        )
        return tx
      }
    }
    const widgets = () =>
      Array.from(
        document.querySelectorAll(
          '.page>.card,.page>.tabs,.page>.twogrid>.card,.wd>.card,.page>.metrics>.metric,.wd .metric,.page>.twogrid>.vert,.vaultgrid>.albumcard',
        ),
      )
    function record(el: Element, a: Animation) {
      const effect = a.effect as KeyframeEffect
      if (!effect) return
      const timing = effect.getTiming()
      const frames = effect
        .getKeyframes()
        .map((f) =>
          Object.fromEntries(
            Object.entries(f).filter(([k]) =>
              [
                'transform',
                'opacity',
                'clipPath',
                'strokeDasharray',
                'd',
                'scale',
                'computedOffset',
              ].includes(k),
            ),
          ),
        )
      const samples: Capture['samples'] = []
      if (el.matches('.sheet,.thread,.fd-ghost') && !effect.pseudoElement) {
        const time = a.currentTime
        for (const t of [0, 0.5, 0.99999]) {
          a.currentTime = (timing.delay || 0) + t * Number(timing.duration)
          const style = getComputedStyle(el)
          samples.push({
            opacity: style.opacity,
            transform: style.transform,
            progress: effect.getComputedTiming().progress ?? null,
          })
        }
        a.currentTime = time
      }
      window.trace.push({
        widgets:
          el.matches('.headline') && timing.duration === 210
            ? widgets().map((n) => n.getBoundingClientRect().top)
            : undefined,
        widgetIndex: timing.duration === 300 ? widgets().indexOf(el) : undefined,
        samples: samples.length ? samples : undefined,
        node: el.getAttribute('class') || el.tagName,
        ms: Number(timing.duration),
        delay: timing.delay ?? 0,
        ease: timing.easing ?? 'linear',
        frames,
        width: el.getBoundingClientRect().width,
        pseudo: effect.pseudoElement,
      })
    }
    const original = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const a = original.apply(this, args)
      record(this, a)
      return a
    }
    document.addEventListener('animationstart', (e) => {
      const target = e.target as Element
      for (const a of target.getAnimations())
        if (a instanceof CSSAnimation && a.animationName === e.animationName) record(target, a)
    })
  })
}
const wait = (p: Page, n = 400) => p.waitForTimeout(n)
const read = (p: Page) => p.evaluate(() => window.trace.splice(0))
async function open(ref: boolean) {
  const page = await browser.newPage({ viewport, reducedMotion: 'no-preference', deviceScaleFactor: 1 })
  page.setDefaultTimeout(5200)
  await instrument(page)
  if (!ref) {
    const r = await page.request.post(base + '/demo/sessions', {
      headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
      data: { profileId: 'mark' },
    })
    assert.equal(r.status(), 200)
  }
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(ref ? reference : origin + '/home')
  await page.locator('.graph').first().waitFor()
  await wait(page, 1150)
  return page
}
const go = (page: Page, title: string) => page.locator('.navitem').filter({ hasText: title }).first().click()
async function tour(page: Page) {
  const result: Record<string, Capture[]> = { home: await read(page) }
  await go(page, 'Чаты')
  await page.locator('.thread .msg').first().waitFor()
  await wait(page, 540)
  result.inbox = await read(page)
  await page.locator('.convo').filter({ hasText: 'Daniel Kim' }).first().click()
  await wait(page)
  result.chat = await read(page)
  await page.locator('.tune').click()
  await wait(page)
  result.panel = await read(page)
  await page.keyboard.press('Escape')
  await wait(page, 200)
  result.close = await read(page)
  await page.locator('.themebtn').click()
  await wait(page, 650)
  result.dark = await read(page)
  await go(page, 'Обзор')
  await wait(page, 1150)
  result.back = await read(page)
  await page.locator('.themebtn').click()
  await wait(page, 650)
  result.light = await read(page)
  return result
}
const before = process.argv.includes('--before')
try {
  await fresh()
  await start({ TEST_CLOCK: '2026-12-25T18:00:00Z' })
  const ref = await open(true),
    app = await open(false)
  const left = await tour(ref),
    right = await tour(app)
  const circles = await Promise.all([ref, app].map((p) => p.evaluate(() => window.circles)))
  console.log('themes', circles)
  const report = { left, right, circles }
  writeFileSync(dir + (before ? 'motion-before' : 'motion') + '.json', JSON.stringify(report, null, 2))
  for (const [stage, events] of Object.entries(right))
    console.log(stage, left[stage].map((e) => e.ms).join(','), '/', events.map((e) => e.ms).join(','))
  const checks = [
    ['panel', 'sheet', 268],
    ['chat', 'thread', 178],
    ['close', 'fd-ghost', 136],
  ] as const
  const failures = checks.filter(([stage, node, ms]) => {
    const entry = (list: Capture[]) => list.find((e) => e.ms === ms && e.node.split(' ').includes(node))
    const r = entry(left[stage]),
      a = entry(right[stage])
    assert.ok(r, node)
    console.log(node, r.frames[0].transform, a?.frames[0].transform)
    return !a || r.frames[0].transform !== a.frames[0].transform
  })
  assert.deepEqual(failures, [])
  // A bottom row can cross the fold during font loading. Check every visible widget
  // against the prototype, including position, sequence, frames and capped delay.
  const validateEntry = (list: Capture[], referenceBlock: Capture) => {
    const tops = list.find((e) => e.widgets)?.widgets
    assert.ok(tops)
    const expected = tops.flatMap((top, index) => (top < viewport.height ? [index] : [])).slice(0, 12)
    assert.ok(expected.length >= 8)
    const blocks = list.filter((e) => e.ms === 300)
    assert.deepEqual(
      blocks.map((e) => e.widgetIndex),
      expected,
    )
    blocks.forEach((block, i) => {
      assert.equal(block.delay, Math.min(150, i * 27))
      assert.equal(block.ease, referenceBlock.ease)
      assert.deepEqual(block.frames, referenceBlock.frames)
    })
    return list.filter((e) => e.ms !== 300 || blocks.indexOf(e) < 8)
  }
  for (const [stage, captured] of Object.entries(left)) {
    const block = captured.find((e) => e.ms === 300)
    const checked = (list: Capture[]) =>
      ['home', 'back'].includes(stage) ? validateEntry(list, block!) : list
    // Navigation starts on the route commit, independently of data loading.
    // Compare its own timing and transforms, then the full page sequence.
    const isNav = (e: Capture) => e.node.split(' ').includes('navitem')
    const navigation = (list: Capture[]) =>
      list.filter(isNav).map(({ ms, delay, ease, pseudo, frames }) => ({ ms, delay, ease, pseudo, frames }))
    assert.deepEqual(navigation(right[stage]), navigation(captured), stage + ' sidebar')
    const events = checked(captured).filter((e) => !isNav(e))
    const observed = checked(right[stage]).filter((e) => !isNav(e))
    const timing = (list: Capture[]) => list.map((e) => [e.ms, e.delay, e.ease])
    assert.deepEqual(timing(observed), timing(events), stage)
    events.forEach((e, i) => {
      const actual = observed[i]
      if (e.pseudo) assert.equal(actual.pseudo, e.pseudo)
      if (!e.pseudo && e.ms !== 910) assert.deepEqual(actual.frames, e.frames, stage + ' ' + e.node)
      if (e.samples) {
        assert.equal(actual.samples?.length, 3)
        for (const [j, sample] of e.samples.entries()) {
          const other: typeof sample = actual.samples![j]
          assert.ok(Math.abs(Number(other.opacity) - Number(sample.opacity)) < 0.015)
          assert.ok(Math.abs(Number(other.progress) - Number(sample.progress)) < 0.015)
          assert.equal(other.transform, sample.transform)
        }
      }
    })
  }
  assert.equal(circles[0].length, 2)
  for (const group of circles)
    for (const circle of group) {
      assert.equal(circle.duration, 420)
      const x = parseFloat(circle.x),
        y = parseFloat(circle.y)
      assert.equal(
        parseFloat(circle.radius),
        Math.ceil(Math.hypot(Math.max(x, 1440 - x), Math.max(y, 900 - y))),
      )
    }
  const extended: Record<string, number[]> = {}
  async function check(stage: string, times: number[], p = app) {
    await wait(p, 230)
    const actual = await read(p)
    const durations = actual.map((e) => e.ms)
    extended[stage] = durations
    console.log(stage, durations.join(','))
    for (const ms of times)
      assert.ok(
        durations.some((t) => Math.abs(t - ms) < 0.02),
        stage + ' ' + ms,
      )
    return actual
  }
  const button = (name: string) => app.getByRole('button', { name, exact: true }).first()
  const tune = () => app.locator('.tune').click()
  const esc = () => app.keyboard.press('Escape')
  const theme = async (name: string) => {
    const el = button(name),
      box = (await el.boundingBox())!
    await el.click()
    await wait(app, 590)
    const circle = await app.evaluate(() => window.circles.at(-1)!)
    assert.ok(Math.abs(parseFloat(circle.x) - box.x - box.width / 2) < 1)
  }
  await tune()
  await wait(app)
  await app.keyboard.press('Tab')
  await expect(app.locator('dialog :focus')).toHaveCount(1)
  await button('Предпросмотр анимации текущего экрана').click()
  await check('preview', [430, 870])
  await theme('Тёмная')
  await theme('Светлая')
  await button('Быстро').click()
  await esc()
  await check('fast-close', [135 * 0.49, 136 * 0.49])
  await expect(app.locator('.tune')).toBeFocused()
  await tune()
  const fast = await check('fast-open', [185 * 0.49, 268 * 0.49, 240 * 0.49])
  assert.ok(fast.some((x) => Math.abs(x.delay - 40 * 0.49) < 0.02))
  await button('Выкл.').click()
  await esc()
  await wait(app)
  await read(app)
  await tune()
  assert.deepEqual(await check('off', []), [])
  await button('Плавно').click()
  await esc()
  await wait(app)
  await tune()
  await app.emulateMedia({ reducedMotion: 'reduce' })
  await expect(app.locator('html')).toHaveAttribute('data-motion', 'off')
  assert.equal(await app.evaluate(() => document.getAnimations().length), 0)
  await expect(app.getByText('Система ограничивает движение.', { exact: false })).toBeVisible()
  await esc()
  await read(app)
  await tune()
  assert.deepEqual(await check('reduce', []), [])
  await app.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(app.locator('html')).toHaveAttribute('data-motion', 'smooth')
  await app.locator('.sheetbody>.tabs').getByText('Обзор', { exact: true }).click()
  await check('drawer tab', [170, 235])
  await app.locator('.widgetrow').first().getByTitle('Ниже').click()
  await check('reorder', [295])
  await app.locator('.widgetrow [role=switch]').last().click()
  await check('switch', [210])
  await esc()
  await wait(app)
  await app.getByLabel('Период', { exact: true }).selectOption('30')
  await app.locator('.graph').waitFor()
  await check('period', [545, 510, 345])
  await app.getByLabel('Период', { exact: true }).selectOption('0')
  await app.getByLabel('По', { exact: true }).fill('2026-12-23')
  await app.locator('.graph').waitFor()
  await app.getByLabel('С', { exact: true }).fill('2026-12-17')
  await app.locator('.graph').waitFor()
  await wait(app, 250)
  await read(app)
  await app.getByLabel('Период', { exact: true }).selectOption('7')
  await app.locator('.graph').waitFor()
  const morph = await check('morph', [460])
  assert.equal(morph.filter((e) => e.ms === 460).length, 3)
  await app.getByLabel('Период', { exact: true }).selectOption('1')
  await app.locator('.barpair').waitFor()
  await check('day', [450])
  await go(app, 'Чаты')
  await app.locator('.thread .msg').first().waitFor()
  await wait(app, 550)
  await read(app)
  const m = await user('mark')
  await m.api(A + '/source/control', { action: 'gap', chatId: 'c01' })
  await m.api(A + '/source/control', { action: 'sync' })
  await expect.poll(() => app.evaluate(() => window.trace.some((a) => a.ms === 250))).toBe(true)
  await check('message', [250])
  await m.api(A + '/source/control', { action: 'sync' })
  await wait(app, 550)
  assert.ok(!(await read(app)).some((e) => [250, 248, 308].includes(e.ms)))
  await button('Перевести чат').click()
  await check('translate', [180])
  await app.locator('.inspector .tabs').getByText('Медиа', { exact: true }).click()
  await check('profile', [190, 230])
  await button('Передать чат').click()
  await check('modal', [225])
  await esc()
  await wait(app, 230)
  await app.locator('.personbtn').click()
  await check('popover', [175])
  await esc()
  await wait(app)
  await go(app, 'Обзор')
  await app.locator('.dashboard').waitFor()
  await wait(app, 1200)
  await read(app)
  await tune()
  await wait(app)
  await app.locator('.presets button').filter({ hasText: 'Максимум' }).click()
  await check('preset', [320])
  await app.locator('.swatch').nth(1).click()
  await check('accent', [320])
  await esc()
  await wait(app, 240)
  await go(app, 'Задачи')
  await app.locator('.taskcheck').first().click()
  await check('done', [425])
  await go(app, 'Медиатека')
  await app.locator('.star').first().click()
  await check('favorite', [320])
  await go(app, 'Календарь')
  await button('Следующая неделя').click()
  await check('week', [220, 200])
  await go(app, 'Чаты')
  await app.locator('.thread .msg').first().waitFor()
  await wait(app, 580)
  await read(app)
  await app.setViewportSize({ width: 390, height: 844 })
  await button('Список чатов').click()
  await check('mobile-list', [195])
  await app.locator('.convo').filter({ hasText: 'Daniel Kim' }).first().click()
  await check('mobile-chat', [178, 145])
  await button('Профиль подписчика').click()
  await check('mobile-profile', [235])
  await app.setViewportSize(viewport)
  // A deferred View Transition must merge its theme with preferences
  // already changed while the browser was preparing the old snapshot.
  await tune()
  await app.evaluate(() => {
    const native = document.startViewTransition.bind(document)
    document.startViewTransition = (update) => {
      const gate = new Promise<void>((resolve) => {
        window.releaseTheme = resolve
      })
      document.startViewTransition = native
      return native(async () => {
        await gate
        if (typeof update === 'function') await update()
      })
    }
  })
  await button('Тёмная').click()
  await app.locator('dialog').getByRole('combobox').selectOption('tasks')
  await app.evaluate(() => window.releaseTheme?.())
  await expect(app.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(app.locator('dialog').getByRole('combobox')).toHaveValue('tasks')
  await expect
    .poll(async () => (await (await app.request.get(base + '/me/preferences')).json()).data.config.start)
    .toBe('tasks')
  await esc()
  await wait(app, 550)
  const beforeRapid = await app.locator('html').getAttribute('data-theme')
  await app.evaluate(() => {
    const el = document.querySelector<HTMLButtonElement>('.themebtn')!
    el.click()
    el.click()
    el.click()
  })
  await wait(app, 680)
  await expect(app.locator('html')).not.toHaveAttribute('data-theme', beforeRapid!)
  await app.evaluate(() => {
    const el = document.querySelector<HTMLButtonElement>('.themebtn')!
    el.click()
    el.click()
  })
  await wait(app, 580)
  await expect(app.locator('html')).not.toHaveAttribute('data-theme', beforeRapid!)
  await expect(app.locator('.fd-theme,.fd-ghost,[inert]')).toHaveCount(0)
  // Change the OS preference during a real chart animation with the drawer closed.
  await app.goto(origin + '/home?days=7')
  await app.waitForFunction(() =>
    document.getAnimations().some((a) => a.effect?.getTiming().duration === 870),
  )
  await app.emulateMedia({ reducedMotion: 'reduce' })
  await expect(app.locator('html')).toHaveAttribute('data-motion', 'off')
  await expect.poll(() => app.evaluate(() => document.getAnimations().length)).toBe(0)
  await expect(app.locator('.fd-ghost,.fd-check')).toHaveCount(0)
  await app.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(app.locator('html')).toHaveAttribute('data-motion', 'smooth')
  await app.evaluate(() => {
    Object.defineProperty(document, 'startViewTransition', { value: undefined })
    Object.defineProperty(Element.prototype, 'animate', { value: undefined })
  })
  const previous = await app.locator('html').getAttribute('data-theme')
  await app.locator('.themebtn').click()
  await expect(app.locator('html')).not.toHaveAttribute('data-theme', previous!)
  await tune()
  await esc()
  await expect(app.locator('.fd-ghost')).toHaveCount(0)
  writeFileSync(dir + 'motion-extra.json', JSON.stringify(extended, null, 2))
} finally {
  await browser.close()
  await stop()
  await db.end()
}
