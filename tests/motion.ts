import { chromium, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
process.env.FD_SHOW = '1'
const { fresh, start, stop, db, origin, base } = await import('./harness.ts')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const viewport = { width: 1440, height: 900 }
const reference = pathToFileURL('spec/Fandem-MVP/design/Fandem-Motion.html').href
const dir = 'evidence/revision/'
mkdirSync(dir, { recursive: true })
type Capture = {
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
    trace: Capture[]
  }
}
async function instrument(page: Page) {
  await page.addInitScript(() => {
    window.trace = []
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
      window.trace.push({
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
  const report = { left, right }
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
} finally {
  await browser.close()
  await stop()
  await db.end()
}
