// Motion design, adapted from the approved keyframes. This module owns only
// transient geometry and animations. No timers drive domain or React state.
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
const $ = (s: string) => document.querySelector<HTMLElement>(s)
const $$ = (s: string, scope: ParentNode = document) =>
  Array.from(scope.querySelectorAll<HTMLElement>(s)).filter((n) => !n.closest('.fd-ghost'))
type Target = Element | null | undefined
let preference = 0,
  themeTx: ViewTransition | undefined
const root = document.documentElement
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
const ease = 'cubic-bezier(.2,.8,.2,1)',
  settle = 'cubic-bezier(.18,.93,.29,1.18)'
const mode = () => (reduced.matches || !Element.prototype.animate ? 2 : preference)
const speed = () => [1, 0.49, 0][mode()] ?? 1

const tracked = new Set<Animation>()
function animate(
  node: Target,
  frames: Keyframe[],
  ms: number,
  delay = 0,
  curve = ease,
  extra: KeyframeAnimationOptions = {},
) {
  if (!node?.isConnected || !speed()) return
  try {
    const a = node.animate(frames, {
      duration: ms * speed(),
      delay: delay * speed(),
      easing: curve,
      fill: 'backwards',
      ...extra,
    })
    tracked.add(a)
    const forget = () => tracked.delete(a)
    a.finished.then(forget, forget)
    return a
  } catch {
    return
  }
}
const lift = (el: Target, amount = 9, ms = 255, delay = 0, alpha = 0.12) =>
  animate(
    el,
    [
      { opacity: alpha, transform: 'translateY(' + amount + 'px)' },
      { opacity: 1, transform: 'translateY(0px)' },
    ],
    ms,
    delay,
  )
const sweep = (el: Target, amount = 12, ms = 220, from = 0.18) =>
  animate(
    el,
    [
      { opacity: from, transform: 'translateX(' + amount + 'px)' },
      { opacity: 1, transform: 'translateX(0px)' },
    ],
    ms,
  )
const fade = (el: Target, ms = 185, start = 0) => animate(el, [{ opacity: start }, { opacity: 1 }], ms)
const pop = (el: Target, ms = 320) =>
  animate(
    el,
    [
      { transform: 'scale(.64)', opacity: 0.4 },
      { transform: 'scale(1.11)', opacity: 1, offset: 0.55 },
      { transform: 'scale(1)' },
    ],
    ms,
    0,
    ease,
  )

function finish(a: Animation | undefined, done: () => void) {
  if (a) a.finished.then(done, done)
  else done()
}
function configure() {
  root.dataset.motion = ['smooth', 'fast', 'off'][mode()]
  if (mode() !== 0) themeTx?.skipTransition()
  if (!speed()) {
    for (const a of tracked) a.cancel()
    tracked.clear()
    document.querySelectorAll('.fd-ghost,.fd-check').forEach((n) => n.remove())
  }
}
export function useMotionSettings(motion: number) {
  useLayoutEffect(() => {
    preference = motion
    configure()
    reduced.addEventListener('change', configure)
    return () => reduced.removeEventListener('change', configure)
  }, [motion])
}
const subscribe = (notify: () => void) => {
  reduced.addEventListener('change', notify)
  return () => reduced.removeEventListener('change', notify)
}
export function useReduced() {
  return useSyncExternalStore(subscribe, () => reduced.matches)
}

// Route selection is ready before the page data. Keep the paint below every
// label, and redirect from the current frame if the user clicks mid-flight.
export function useNavHighlight(view: string, account: string, menuOpen: boolean) {
  const last = useRef<{ button: HTMLElement; account: string; slide?: Animation } | null>(null)
  useLayoutEffect(() => {
    const previous = last.current
    const button = view && !menuOpen ? $('.nav .navitem.active') : null
    last.current = button && { button, account }
    if (!previous) return
    const { button: from, slide } = previous
    const transform = slide && from.isConnected ? getComputedStyle(from, '::before').transform : 'none'
    slide?.cancel()
    if (!last.current || !button || !speed() || !from.isConnected || previous.account !== account) return
    const r = from.getBoundingClientRect()
    const b = button.getBoundingClientRect()
    if (!r.width || !b.width) return
    const offset = transform === 'none' ? null : new DOMMatrixReadOnly(transform)
    const dx = r.left + (offset?.m41 ?? 0) - b.left
    const dy = r.top + (offset?.m42 ?? 0) - b.top
    if (Math.abs(dx) + Math.abs(dy) < 2 || Math.abs(dy) > 295 || Math.abs(dx) > 400) return
    last.current.slide = slideHighlight(button, dx, dy, (r.width * (offset?.m11 ?? 1)) / b.width)
  }, [view, account, menuOpen])
  useLayoutEffect(() => () => last.current?.slide?.cancel(), [])
}

function slideHighlight(n: HTMLElement, dx: number, dy: number, scale: number) {
  return animate(
    n,
    [
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scaleX(' + scale + ')' },
      { transform: 'translate(0px,0px) scaleX(1)' },
    ],
    235,
    0,
    ease,
    { pseudoElement: '::before' },
  )
}

type RectState = { r: DOMRect; on: boolean; id: string }
type Geometry = Map<string, RectState>
const focusSelector = '.tabs .chosen,.convo.selected,.dateBtn.chosen'
const focusKey = (n: HTMLElement) =>
  n.matches('.convo')
    ? 'convo'
    : n.matches('.dateBtn')
      ? 'date'
      : (n.closest('dialog') ? 'dialog:' : 'page:') + n.parentElement?.dataset.group
const itemKey = (n: HTMLElement) => n.dataset.order ?? n.classList[1]
const label = (n: HTMLElement) => n.getAttribute('aria-label') || (n.textContent || '').replace(/ \d+$/, '')
function collect(selector: string, key: (n: HTMLElement) => string) {
  const map: Geometry = new Map()
  for (const n of $$(selector))
    if (n.offsetWidth)
      map.set(key(n), { r: n.getBoundingClientRect(), on: n.classList.contains('on'), id: label(n) })
  return map
}
function highlight(prev: Geometry) {
  $$(focusSelector).forEach((n) => {
    if (prev.get(focusKey(n))?.id === label(n)) return
    const r = prev.get(focusKey(n))?.r,
      b = n.getBoundingClientRect()
    if (!r || !b.width || !r.width) return
    const dx = r.left - b.left,
      dy = r.top - b.top
    if (Math.abs(dx) + Math.abs(dy) < 2 || Math.abs(dy) > 295 || Math.abs(dx) > 400) return
    if (n.closest('.under')) {
      animate(
        n,
        [{ transform: 'translateX(' + dx + 'px)' }, { transform: 'translateX(0px)' }],
        230,
        0,
        ease,
        { pseudoElement: '::after' },
      )
      return
    }
    // React keeps the button. Read its final paint instead of the first
    // transparent frame of the CSS hover transition.
    const transition = n.style.transitionProperty
    n.style.transitionProperty = 'none'
    const bg = getComputedStyle(n).backgroundColor
    n.style.transitionProperty = transition
    if (bg === 'rgba(0, 0, 0, 0)') return
    n.style.setProperty('--motion-paint', bg)
    n.classList.add('motion-arriving')
    const done = () => {
      n.classList.remove('motion-arriving')
      n.style.removeProperty('--motion-paint')
    }
    const a = slideHighlight(n, dx, dy, r.width / b.width)
    if (a) a.finished.then(done, done)
    else done()
  })
}

function shifts(pre: Geometry, sel: string) {
  if (!speed() || !pre.size) return
  const items = $$(sel)
    .map((n) => ({ n, b: n.getBoundingClientRect(), r: pre.get(itemKey(n))?.r }))
    .filter(({ b }) => b.width && b.bottom >= 0 && b.top <= innerHeight)
  for (const { n, b, r } of items) {
    if (!r) {
      lift(n, 8, 260)
      continue
    }
    const dx = r.left - b.left,
      dy = r.top - b.top
    if (Math.abs(dx) + Math.abs(dy) < 2) continue
    if (Math.abs(dx) > innerWidth * 0.7 || Math.abs(dy) > innerHeight * 0.9) {
      lift(n, 10, 200)
      continue
    }
    animate(
      n,
      [
        { transform: 'translate(' + dx + 'px,' + dy + 'px)', opacity: 0.72 },
        { transform: 'translate(0,0)', opacity: 1 },
      ],
      295,
      0,
      ease,
    )
  }
}

function switches(prior: Geometry) {
  $$('.switch').forEach((n) => {
    const previous = prior.get(label(n)),
      enabled = n.classList.contains('on')
    if (previous && enabled !== previous.on)
      animate(
        n.querySelector('.toggle'),
        [
          { transform: 'translateX(' + (enabled ? 0 : 14) + 'px)' },
          { transform: 'translateX(' + (enabled ? 14 : 0) + 'px)' },
        ],
        210,
        0,
        settle,
        { pseudoElement: '::before' },
      )
  })
}

const chartState = () => ({
  paths: $$('.graph path').map((el) => el.getAttribute('d')!),
  arcs: new Map(
    $$('.ring circle[stroke-dasharray]').map((el) => [
      el.getAttribute('stroke'),
      [el.getAttribute('stroke-dasharray')!, el.getAttribute('stroke-dashoffset')!],
    ]),
  ),
  period: $('.dashboard')?.dataset.period,
})
function graph(prev?: ReturnType<typeof chartState>) {
  const initial = !prev
  const paths = $$('.graph path'),
    delay = initial ? 148 : 0,
    ps = prev?.paths
  const canMorph =
    ps?.length === 3 &&
    paths.length === 3 &&
    ps[0].split('C').length === paths[0].getAttribute('d')!.split('C').length &&
    CSS.supports('d', 'path("M0 0 L1 1")')
  if (canMorph) {
    paths.forEach((p, i) =>
      animate(
        p,
        [{ d: 'path("' + ps[i] + '")' }, { d: 'path("' + p.getAttribute('d') + '")' }],
        460,
        0,
        'cubic-bezier(.33,.04,.16,1)',
      ),
    )
    fade($('.point.last i'), 180, 0)
  } else if (paths.length) {
    const reveal = [{ clipPath: 'inset(-5px 100% -5px -5px)' }, { clipPath: 'inset(-5px -5px -5px -5px)' }]
    animate($('.graph'), reveal, initial ? 870 : 545, delay, 'cubic-bezier(.35,.03,.17,1)')
    animate(paths[0], [{ opacity: 0.08 }, { opacity: 1 }], 620, delay + 80)
    animate(
      $('.point.last i'),
      [
        { opacity: 0, scale: 0.4 },
        { opacity: 1, scale: 1 },
      ],
      240,
      delay + (initial ? 570 : 325),
      settle,
    )
  }
  $$('.barpair span').forEach((el, i) =>
    animate(el, [{ transform: 'scaleY(.04)' }, { transform: 'scaleY(1)' }], 450, i * 50, ease),
  )
  if (prev && prev.period === $('.dashboard')?.dataset.period) return
  $$('.ring circle[stroke-dasharray]').forEach((el) => {
    const old = prev?.arcs?.get(el.getAttribute('stroke'))
    const off = el.getAttribute('stroke-dashoffset')!,
      dash = el.getAttribute('stroke-dasharray')!
    animate(
      el,
      [
        { strokeDasharray: old ? old[0] : '0 100', strokeDashoffset: old ? old[1] : '0' },
        { strokeDasharray: dash, strokeDashoffset: off },
      ],
      initial ? 910 : 510,
      delay,
      'cubic-bezier(.35,.02,.15,1)',
    )
  })
  lift($('.ring>div'), 5, 320, delay + 50, 0.3)
  $$('.spark').forEach((el, i) =>
    animate(
      el,
      [{ clipPath: 'inset(-4px 100% -4px -4px)' }, { clipPath: 'inset(-4px -4px -4px -4px)' }],
      initial ? 585 : 345,
      delay + i * 38,
    ),
  )
  if (!initial) $$('.metric .value,.part b,.metric .delta').forEach((n) => lift(n, 6, 220, 10, 0.25))
}

function entry() {
  const view = $('main')?.dataset.view
  if (view === 'inbox') {
    ;[$('.queue'), $('.conversation'), $('.inspector')].forEach((n, i) => lift(n, 7, 248, 23 * i, 0.36))
    $$('.thread .msg')
      .slice(-5)
      .forEach((n, i) => lift(n, 11, 308, 34 * i))
    return
  }
  lift($('.headline'), 6, 210, 0, 0.4)
  const elements = $$(
    '.page>.card,.page>.tabs,.page>.twogrid>.card,.wd>.card,.page>.metrics>.metric,.wd .metric,.page>.twogrid>.vert,.vaultgrid>.albumcard',
  )
  let i = 0
  for (const n of elements) {
    if (i > 11) break
    if (n.getBoundingClientRect().top < innerHeight) {
      lift(n, view === 'vault' ? 14 : 10, 300, Math.min(150, 27 * i), 0.18)
      i++
    }
  }
  graph()
}
export function preview() {
  if (!speed()) return
  $$('.motion-sample i').forEach((n, i) =>
    animate(n, [{ transform: 'scaleY(.2)' }, { transform: 'scaleY(1)' }], 430, i * 56, settle),
  )
  entry()
}

function measure() {
  const inbox = $('.inbox'),
    chat = $('.conversation'),
    week = $('.week')
  return {
    view: $('main')?.dataset.view,
    user: $('main')?.dataset.user,
    side: document.body.classList.contains('menu-open'),
    focus: collect(focusSelector, focusKey),
    order: collect('.widgetrow', itemKey),
    toggles: collect('.switch', label),
    widgets: collect('.wd', itemKey),
    tasks: collect('.taskrow', itemKey),
    chart: chartState(),
    week: week?.dataset.week,
    day: week?.dataset.day,
    tab: $('.page .tabs .chosen')?.textContent,
    sheet: $('.sheetbody>.tabs .chosen')?.textContent,
    queue: inbox?.classList.contains('liston'),
    profile: inbox?.classList.contains('profileon'),
    filter: inbox?.dataset.filter,
    chat: chat?.dataset.chat,
    owner: chat?.dataset.owner,
    wait: chat?.dataset.wait,
    translated: chat?.dataset.translated,
    detail: $('.inspector .chosen')?.textContent,
    messages: $$('.thread [data-message]').map((el) => el.dataset.message),
  }
}
type Frame = ReturnType<typeof measure>
function chat(p: Frame, s: Frame) {
  if (p.chat !== s.chat) {
    lift($('.thread'), s.chat! > p.chat! ? 8 : -8, 178, 0, 0.4)
    fade($('.bio'), 175, 0.45)
    fade($('.comppad'), 145, 0.6)
  } else {
    if (p.detail !== s.detail) lift($('.bio'), 7, 190)
    if (p.translated !== s.translated) fade($('.thread'), 180, 0.4)
    if (p.filter !== s.filter) lift($('.convos'), 6, 160)
    if (p.messages.length < s.messages.length && p.messages.at(-1) === s.messages[p.messages.length - 1]) {
      $$('.thread article:last-child .msg').forEach((el, i) =>
        animate(
          el.firstElementChild,
          [
            { opacity: 0.15, transform: 'translate(4px,13px) scale(.93)' },
            { opacity: 1, transform: 'translate(0,0) scale(1)' },
          ],
          250,
          44 * i,
          settle,
        ),
      )
    }
    if (p.wait !== s.wait || p.owner !== s.owner) lift($('.comppad'), 6, 220)
    if (p.owner !== s.owner) lift($('.conversation>.hint'), -7, 220)
  }
  if (s.profile && !p.profile) sweep($('.inspector'), 24, 235)
  if (s.queue && !p.queue) sweep($('.queue'), -22, 195)
}
function moved(before: Geometry, after: Geometry) {
  return [...before.keys()].join('|') !== [...after.keys()].join('|')
}
function after(p: Frame | undefined, s: Frame) {
  if (!speed()) return
  if (!p || s.view !== p.view || s.user !== p.user) {
    if (!p)
      animate(
        $('.brand svg'),
        [
          { opacity: 0.4, transform: 'translate(-4px,4px) scale(.83)' },
          { opacity: 1, transform: 'translate(0px,0px) scale(1)' },
        ],
        410,
        0,
        settle,
      )
    else if (s.user !== p.user) {
      pop($('.personbtn .avatar'))
      lift($('.navlist'), 6, 220)
    }
    entry()
  } else {
    if (s.side && !p.side) sweep($('.nav'), -28, 230)
    if (s.view === 'inbox') chat(p, s)
    if (s.tab !== p.tab && p.tab && s.tab) {
      lift($('.page .scroll') || $('.page .vaultgrid') || $('.page>.card:last-child'), 6, 195, 0, 0.35)
      if (s.view === 'stats' && s.tab === 'Продажи') graph()
    } else if (p.chart.period !== s.chart.period && s.chart.period) graph(p.chart)
    if (s.week && p.week && s.week !== p.week) sweep($('.week'), s.week > p.week ? 22 : -22, 220)
    if (s.day && s.day !== p.day)
      $$('.postrow,.page .empty')
        .slice(0, 4)
        .forEach((el, i) => lift(el, 6, 200, i * 21))
    if (p.sheet && s.sheet && p.sheet !== s.sheet) lift($('.sheetbody'), 5, 170, 0, 0.55)
    if (moved(p.widgets, s.widgets)) shifts(p.widgets, '.wd')
    if (moved(p.tasks, s.tasks)) shifts(p.tasks, '.taskrow')
    if (moved(p.order, s.order)) shifts(p.order, '.widgetrow')
    switches(p.toggles)
  }
  if (p && !s.side && !p.side && s.user === p.user) highlight(p.focus)
}

// Wait for the selected query to mount, never animate a loading skeleton.
// Observe semantic DOM changes across portals and async query boundaries.
// A single observer lives for the React root, including profile changes.
export function useMotion() {
  useLayoutEffect(() => {
    let previous: Frame | undefined
    function ready() {
      const view = $('main')?.dataset.view
      if (!view || !$('.page .headline,.inbox')) return false
      if (view === 'inbox' && !$('.thread [data-message]')) return false
      if (view === 'vault' && !$('.vaultgrid .albumcard,.page .empty')) return false
      return true
    }
    function paint() {
      if (!ready()) return
      const next = measure()
      after(previous, next)
      previous = next
    }
    const observer = new MutationObserver((records) => {
      if (
        records.some((r) =>
          r.type === 'childList'
            ? !(r.target as Element).closest?.('.fd-ghost,.fd-check')
            : r.attributeName !== 'class' ||
              (r.oldValue || '').replace(' motion-arriving', '') !==
                (r.target as Element).classList.value.replace(' motion-arriving', ''),
        )
      )
        paint()
    })
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: [
        'class',
        'data-week',
        'data-day',
        'data-translated',
        'data-filter',
        'data-chat',
        'data-owner',
        'data-wait',
        'data-period',
        'data-user',
      ],
    })
    function before() {
      if (previous && ready()) {
        previous.focus = collect(focusSelector, focusKey)
        previous.tasks = collect('.taskrow', itemKey)
        previous.widgets = collect('.wd', itemKey)
        previous.order = collect('.widgetrow', itemKey)
      }
    }
    document.addEventListener('click', before, true)
    document.addEventListener('drop', before, true)
    paint()
    return () => {
      observer.disconnect()
      document.removeEventListener('click', before, true)
      document.removeEventListener('drop', before, true)
    }
  }, [])
}

export function overlay(panel: HTMLElement, dialog?: HTMLDialogElement) {
  document.querySelectorAll('.fd-ghost').forEach((n) => n.remove())
  if (dialog) animate(dialog, [{ opacity: 0 }, { opacity: 1 }], 185, 0, ease, { pseudoElement: '::backdrop' })
  if (panel.matches('.sheet')) {
    sweep(panel, Math.min(66, innerWidth * 0.13), 268, 0.25)
    lift(panel.querySelector('.sheetbody'), 7, 240, 40, 0.35)
  } else if (panel.matches('.pop'))
    animate(
      panel,
      [
        { opacity: 0, transform: 'translateY(-5px) scale(.975)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ],
      175,
      0,
      ease,
    )
  else
    animate(
      panel,
      [
        { opacity: 0, transform: 'translateY(10px) scale(.966)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ],
      225,
      0,
      settle,
    )
  const result = panel.querySelector<HTMLElement>('.shift-result')
  if (result) {
    pop(result.querySelector('.shift-prize'), 490)
    animate(
      result.querySelector('.shift-sparks'),
      [
        { transform: 'scale(.42)', opacity: 0 },
        { transform: 'scale(1.05)', opacity: 1, offset: 0.7 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      580,
      110,
      ease,
    )
    lift(result.querySelector('.shift-money'), 10, 300, 135)
    $$('.shift-stats > div', result).forEach((el, i) => lift(el, 7, 240, 190 + i * 36))
  }
  if (panel.querySelector('.motion-sample'))
    panel
      .querySelectorAll('.motion-sample i')
      .forEach((el, i) =>
        animate(el, [{ transform: 'scaleY(.25)' }, { transform: 'scaleY(1)' }], 390, 110 + i * 55, settle),
      )

  return () => {
    if (!speed() || !panel.isConnected) return
    const ghost = document.createElement('div')
    ghost.className = 'fd-ghost'
    ghost.inert = true
    ghost.setAttribute('aria-hidden', 'true')
    const pane = panel.cloneNode(true) as HTMLElement
    const rect = (dialog ?? panel).getBoundingClientRect()
    Object.assign(pane.style, {
      position: 'fixed',
      inset: 'auto',
      left: rect.x + 'px',
      top: rect.y + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
      margin: '0',
    })
    if (dialog) ghost.style.background = 'rgba(15,21,47,.33)'
    ghost.append(pane)
    ghost.querySelectorAll('[id],[name],[for],[autofocus],[data-order]').forEach((n) => {
      for (const k of ['id', 'name', 'for', 'autofocus', 'data-order']) n.removeAttribute(k)
    })
    document.body.append(ghost)
    for (const key of ['.sheetbody', '.modalbody']) {
      const to = pane.querySelector(key)
      if (to) to.scrollTop = panel.querySelector(key)?.scrollTop || 0
    }
    animate(
      pane,
      [
        { transform: 'translateX(0)' },
        { transform: pane.matches('.sheet') ? 'translateX(24px)' : 'translateY(4px) scale(.984)' },
      ],
      135,
    )
    finish(animate(ghost, [{ opacity: 1 }, { opacity: 0 }], 136, 0, 'ease-out'), () => ghost.remove())
  }
}
function completed(r: DOMRect) {
  const mark = document.createElement('span')
  mark.className = 'fd-check'
  mark.textContent = '✓'
  mark.setAttribute('aria-hidden', 'true')
  mark.style.left = r.left + r.width / 2 - 10.5 + 'px'
  mark.style.top = r.top + r.height / 2 - 10.5 + 'px'
  document.body.appendChild(mark)
  const a = animate(
    mark,
    [
      { opacity: 0.9, transform: 'scale(.7)' },
      { opacity: 1, transform: 'scale(1.1)', offset: 0.28 },
      { opacity: 1, transform: 'scale(1)', offset: 0.62 },
      { opacity: 0, transform: 'scale(.9)' },
    ],
    425,
  )
  if (a)
    a.finished.then(
      () => mark.remove(),
      () => mark.remove(),
    )
  else mark.remove()
}

export function feedback(el: HTMLElement) {
  if (!speed()) return
  if (el.matches('.taskcheck:not(.checked)')) completed(el.getBoundingClientRect())
  if (el.matches('.star')) pop(el.querySelector('.icon'))
  if (el.matches('.presets button')) pop(el.querySelector('.layoutmock'))
  if (el.matches('.threadhead .translate:not(.active)')) pop(el.querySelector('.icon'))
  if (el.matches('.swatch')) queueMicrotask(() => pop(el.querySelector('svg')))
}

let pendingTheme: (() => void) | undefined
export function changeTheme(el: HTMLElement, apply: () => void) {
  if (mode() !== 0 || !document.startViewTransition || themeTx) {
    themeTx?.skipTransition()
    pendingTheme?.()
    flushSync(apply)
    return
  }
  const r = el.getBoundingClientRect()
  const x = r.left + r.width / 2,
    y = r.top + r.height / 2,
    rad = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))
  root.style.setProperty('--from-x', x + 'px')
  root.style.setProperty('--from-y', y + 'px')
  root.style.setProperty('--radius', rad + 'px')
  root.classList.add('fd-theme')

  let applied = false
  const commit = () => {
    if (!applied) {
      applied = true
      flushSync(apply)
    }
  }
  const done = () => {
    root.classList.remove('fd-theme')
    themeTx = undefined
    pendingTheme = undefined
  }
  try {
    pendingTheme = commit
    const tx = document.startViewTransition(commit)
    themeTx = tx
    tx.ready.catch(() => {})
    tx.finished.then(done, done)
  } catch {
    done()
    commit()
  }
}
