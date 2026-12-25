// Optional owner recording. The same isolated showcase and real API as test:motion.
import { chromium, type Page, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
import sharp from 'sharp'
import assert from 'node:assert/strict'
process.env.FD_SHOW = '1'
const { fresh, start, stop, db, origin, base, A, user } = await import('./harness.ts')
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : undefined })
const viewport = { width: 1440, height: 900 }
const sha = (
  process.env.FD_BUILD_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
).slice(0, 12)
assert.match(sha, /^[a-f0-9]{7,12}$/)
const dir = resolve('.local', 'motion-' + sha)
mkdirSync(dir, { recursive: true })
const video = resolve('.local', 'Fandem-PR2-' + sha + '.mp4')
const mark: { action: string; at: number }[] = []
async function record(p: Page, prefix: string) {
  const client = await p.context().newCDPSession(p)
  const frames: { file: string; time: number }[] = []
  client.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    void client.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    const file = prefix + frames.length + '.jpg'
    writeFileSync(resolve(dir, file), Buffer.from(data, 'base64'))
    frames.push({ file, time: metadata.timestamp! * 1000 })
  })
  await client.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 94,
    everyNthFrame: 1,
    maxWidth: 1440,
    maxHeight: 900,
  })
  return async (start: number, end: number) => {
    await client.send('Page.stopScreencast')
    assert.ok(frames.length > 45, prefix + ' frames ' + frames.length)
    const meta = await sharp(resolve(dir, frames[0].file)).metadata()
    assert.equal(meta.width, 1440)
    assert.equal(meta.height, 900)
    // Chromium can deliver JPEG frames out of timestamp order. Use the same
    // wall-clock samples on each side so frame reordering cannot add time.
    frames.sort((a, b) => a.time - b.time)
    const selected = [
      frames.filter((f) => f.time <= start).at(-1) ?? frames[0],
      ...frames.filter((f) => f.time > start && f.time < end),
    ]
    for (const scale of [1, 2]) {
      let cursor = 0
      const samples = []
      for (let t = start; t < end; t += 40 / scale) {
        while (cursor + 1 < selected.length && selected[cursor + 1].time <= t) cursor++
        samples.push("file '" + selected[cursor].file + "'")
      }
      writeFileSync(resolve(dir, prefix + scale + '.txt'), samples.join('\n') + '\n')
    }
    console.log(prefix, selected.length, 'frames', end - start, 'ms')
    return selected.length
  }
}
try {
  await fresh()
  await start({ TEST_CLOCK: '2026-12-25T18:00:00Z' })
  const pages = await Promise.all(
    [0, 1].map(async (i) => {
      const p = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: 'no-preference' })
      p.setDefaultTimeout(7500)
      if (i)
        assert.ok(
          (
            await p.request.post(base + '/demo/sessions', {
              headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
              data: { profileId: 'mark' },
            })
          ).ok(),
        )
      await p.goto(i ? origin + '/home' : pathToFileURL('spec/Fandem-MVP/design/Fandem-Motion.html').href)
      await p.locator('.graph').waitFor()
      await expect(p.locator('html')).toHaveAttribute('data-motion', 'smooth')
      await expect(p.locator('html')).toHaveAttribute('data-theme', 'light')
      return p
    }),
  )
  await delay(1100)
  const recordings = await Promise.all(pages.map((p, i) => record(p, i ? 'right' : 'left')))
  await delay(300)
  const begin = Date.now()
  async function action(label: string, fn: (p: Page) => Promise<unknown>, hold = 940) {
    mark.push({ action: label, at: Date.now() - begin })
    console.log(label)
    await Promise.all(pages.map(fn))
    await delay(hold)
  }
  const click = (selector: string) => (p: Page) => p.locator(selector).first().click()
  const esc = (p: Page) => p.keyboard.press('Escape')
  await delay(850)
  await action('Чаты', click('.navitem[title="Чаты"]'), 1250)
  await action('Daniel Kim', (p) => p.locator('.convo').filter({ hasText: 'Daniel Kim' }).first().click())
  await action('Мой интерфейс', click('.tune'))
  await action('Esc', esc)
  await action('Тёмная', click('.themebtn'), 1180)
  await action('Обзор', click('.navitem[title="Обзор"]'), 1630)
  await action('Светлая', click('.themebtn'), 1230)
  await action('30 дней', (p) => p.locator('.period select').selectOption('30'), 1380)
  await action('Виджеты', click('[title="Настроить виджеты"]'))
  await action('Ниже', click('.widgetrow [title="Ниже"]'), 1200)
  await action('Esc', esc)
  const owner = await user('mark')
  const shift = await owner.api(A + '/shifts/start', {})
  const [c] = await owner.api(A + '/chats')
  if (c.shiftId)
    await owner.api(
      A + '/chats/' + c.chatId + '/transfer',
      { shiftId: shift.id, reason: 'Смена', note: 'Смена' },
      c.assignmentVersion,
    )
  else await owner.api(A + '/chats/' + c.chatId + '/claim', {}, c.assignmentVersion)
  await action('Чаты', click('.navitem[title="Чаты"]'), 1100)
  await action('Alex Reed', (p) => p.locator('.convo').filter({ hasText: 'Alex Reed' }).first().click(), 620)
  const message = 'Thanks, Alex! More photos soon.'
  await action('Черновик', (p) => p.locator('.composer textarea').fill(message), 740)
  await action('Сообщение', click('.composer .send'), 1450)
  for (const p of pages) await expect(p.locator('.thread .bubble').last()).toHaveText(message)
  const end = Date.now()
  const frames = await Promise.all(recordings.map((fn) => fn(begin, end)))
  writeFileSync(
    'evidence/revision/video.json',
    JSON.stringify({ sha, viewport, frames, ms: end - begin, mark }, null, 2),
  )
} finally {
  await browser.close()
  await stop()
  await db.end()
}
const ff = (args: string[]) =>
  execFileSync(process.env.FFMPEG || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    cwd: dir,
    stdio: 'inherit',
  })
for (const [i, speed] of ['1×', '0,5×'].entries()) {
  const header =
    '<svg width="2880" height="66" xmlns="http://www.w3.org/2000/svg"><rect width="2880" height="66" fill="#171929"/><g fill="white" font-family="Arial,sans-serif" font-size="26"><text x="32" y="43">01　 Motion　 /　 Эталон</text><text x="1472" y="43">02　 Fandem CRM　 /　 PR #2　 ·　 ' +
    sha +
    '</text><text x="2818" text-anchor="end" y="43">' +
    speed +
    '</text><text x="1390" text-anchor="end" y="43" fill="#c0bcff">Марк　 ·　 Плавно　 ·　 1440 × 900</text></g></svg>'
  await sharp(Buffer.from(header.replaceAll('　', '  ')))
    .png()
    .toFile(resolve(dir, 'title' + i + '.png'))
  ff([
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    'left' + (i + 1) + '.txt',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    'right' + (i + 1) + '.txt',
    '-i',
    'title' + i + '.png',
    '-filter_complex',
    '[0:v]fps=25[l];[1:v]fps=25[r];[l][r]hstack=inputs=2[p];[2:v][p]vstack=inputs=2,format=yuv420p[out]',
    '-map',
    '[out]',
    '-r',
    '25',
    '-c:v',
    'libx264',
    '-threads',
    '4',
    '-preset',
    'veryfast',
    '-crf',
    '16',
    'part' + i + '.mp4',
  ])
}
writeFileSync(resolve(dir, 'join.txt'), "file 'part0.mp4'\nfile 'part1.mp4'\n")
ff(['-f', 'concat', '-i', 'join.txt', '-c', 'copy', '-movflags', '+faststart', video])
console.log(video)
