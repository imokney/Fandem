import { test, expect, type Page, type Browser } from '@playwright/test'
import { fresh, start, stop, db, origin, A, base, user } from './harness.ts'
import { ui } from '../packages/contracts/index.ts'
import { writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
test.beforeEach(async () => {
  await fresh()
  await start()
})
test.afterEach(stop)
test.afterAll(async () => {
  await db.end()
})
async function enter(browser: Browser, who: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const p = await context.newPage()
  p.setDefaultTimeout(7500)
  p.on('pageerror', (e) => console.error(e.message, p.url()))
  await p.goto(origin)
  await p.locator('.choice').filter({ hasText: who }).first().click()
  await p.locator('header').waitFor()
  return p
}
const button = (p: Page, title: string) => p.getByRole('button', { name: title, exact: true }).first()
const click = (p: Page, title: string) => button(p, title).click()
const nav = (p: Page, title: string) =>
  p.locator('.nav').getByRole('button', { name: title, exact: true }).click()
const shot = async (p: Page, name: string) => {
  mkdirSync('evidence/route', { recursive: true })
  await p.screenshot({ path: 'evidence/route/' + name + '.png' })
}
test('FD-T05,06,07,09,37 роли, клавиатура и маршруты', async ({ browser }) => {
  for (const profile of ui.profiles) {
    const page = await enter(browser, profile.name)
    await expect(page).toHaveURL(origin + '/' + profile.start)
    const role = ui.roles.find((r) => r.id === profile.role)!
    await expect(page.locator('.navitem')).toHaveCount(role.sections.length)
    if (profile.id === 'sasha') {
      await click(page, 'Настроить интерфейс')
      await click(page, 'Фокус')
      await click(page, 'Тёмная')
      await page.keyboard.press('Tab')
      await expect(page.locator('dialog :focus')).toHaveCount(1)
      await click(page, 'Быстро')
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'fast')
      await click(page, 'Плавно')
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'smooth')
      await click(page, 'Быстро')
      await click(page, 'Выкл.')
      await click(page, 'Сохранить текущую')
      await page.getByLabel('Название').fill('Ночь')
      await click(page, 'Сохранить')
      await expect(button(page, 'Ночь')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(button(page, 'Настроить интерфейс')).toBeFocused()
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await expect(page.locator('.navitem.active')).toHaveCSS('animation-name', 'none')
    }
    if (profile.id === 'lera') {
      await click(page, 'Настроить интерфейс')
      await click(page, 'Максимум')
      await click(page, 'Готово')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    }
    const denied = ui.navigation.find((x) => !role.sections.includes(x.id))
    if (denied) {
      await page.goto(origin + denied.route)
      await expect(page).toHaveURL(origin + '/home')
    }
    for (const route of role.sections) {
      await page.goto(origin + '/' + route)
      await expect(page.locator('.crumb b')).toHaveText(ui.navigation.find((n) => n.id === route)!.label)
      await expect(page.locator('main')).not.toBeEmpty()
    }
    console.log(profile.id, role.sections.join(','))
    await page.close()
  }
})
test('FD-T11–13,23,39,41 три браузера и смена', async ({ browser }) => {
  const [m, s, l] = await Promise.all(['Марк', 'Саша', 'Лера'].map((x) => enter(browser, x)))
  for (const p of [s, l]) await click(p, 'Начать смену')
  for (const [p, mode] of [
    [s, 'Фокус'],
    [l, 'Максимум'],
  ] as const) {
    await click(p, 'Настроить интерфейс')
    await click(p, mode)
    if (p === s) {
      await click(s, 'Тёмная')
      await s.locator('dialog').getByRole('button', { name: 'Обзор', exact: true }).click()
      await s.getByRole('switch', { name: 'Ждут ответа' }).click()
    }
    await expect(p.locator('dialog').getByText(/сохранено/)).toBeVisible()
    await click(p, 'Готово')
    await p.reload()
    await expect(p.locator('.convo')).toHaveCount(30)
    await expect(p.locator('html')).toHaveAttribute('data-theme', p === s ? 'dark' : 'light')
  }
  await click(s, 'Взять чат')
  await expect(s.locator('textarea[placeholder^="Написать"]')).toBeEnabled()
  await s.getByPlaceholder('Написать сообщение…').fill('Только Саша')
  await click(s, 'Настроить метки')
  await s.getByLabel('Метки через запятую').fill('VIP, Команда')
  await click(s, 'Сохранить')
  await click(s, 'Передать чат')
  await s.getByLabel('Заметка для команды').fill('Уточнить время публикации')
  await s.locator('dialog').getByText('Передать', { exact: true }).click()
  await expect(l.getByText(/Для команды · Уточнить/)).toBeVisible()
  await expect(l.getByPlaceholder('Написать сообщение…')).toHaveValue('')
  await expect(s.getByPlaceholder('Написать сообщение…')).toHaveCount(0)
  await l.locator('.composer').getByRole('button', { name: 'Шаблоны' }).click()
  await click(l, 'Вставить')
  await click(l, 'Отправить в демо')
  await expect(l.locator('.msg.out')).toHaveCount(1)
  await click(l, 'Backstage')
  await click(l, 'Добавить 10 фото')
  await l.getByLabel('Цена, $').fill('19.99')
  await click(l, 'Проверить состав')
  await expect(button(l, 'Подтвердить в демо')).toBeDisabled()
  await l.getByLabel('Цена, $').fill('20')
  await click(l, 'Проверить состав')
  await expect(l.getByText(/Новых файлов · 10/)).toBeVisible()
  await click(l, 'Подтвердить в демо')
  await click(l, 'Напоминание')
  await l.locator('dialog input[name=title]').fill('Напомнить Алексу')
  await click(l, 'Сохранить')
  await expect(l.locator('dialog')).toHaveCount(0)
  await shot(l, 'transfer')
  await click(s, 'Дана')
  await click(s, 'Взять чат')
  await nav(m, 'Аккаунты')
  await click(m, 'Пауза сверки')
  await click(m, 'Потерять подтверждение')
  await s.getByPlaceholder('Написать сообщение…').fill('Тест сверки')
  await click(s, 'Отправить в демо')
  await expect(s.getByText(/Результат неизвестен/)).toBeVisible()
  await click(m, 'Возобновить сверку')
  await expect(s.getByText('Тест сверки', { exact: true }).last()).toBeVisible()
  await expect(s.locator('.msg.out')).toHaveCount(1)
  const ms: number[] = [],
    sync: number[] = []
  for (let j = 0; j < 105; j++) {
    const t = performance.now(),
      r = await s.request.get(base + A + '/chats')
    expect(r.status()).toBe(200)
    if (j >= 5) ms.push(performance.now() - t)
  }
  await nav(l, 'Задачи')
  for (let j = -3; j < 30; j++) {
    const t = performance.now(),
      r = await m.request.post(base + A + '/tasks', {
        headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
        data: { title: 'Замер ' + j, userId: 'lera', done: false, dueAt: new Date().toISOString() },
      })
    expect(r.status()).toBe(200)
    await expect(l.getByText('Замер ' + j, { exact: true })).toBeVisible()
    if (j >= 0) sync.push(performance.now() - t)
  }
  const source = base + A + '/source'
  const cursor = async () => (await (await s.request.get(source)).json()).data.lastSeq as number
  const last = await cursor(),
    timer = performance.now()
  expect(
    (
      await m.request.post(source + '/control', {
        headers: { Origin: origin, 'Idempotency-Key': crypto.randomUUID() },
        data: { action: 'gap', chatId: 'c01' },
      })
    ).ok(),
  ).toBe(true)
  await expect.poll(cursor, { timeout: 10000, intervals: [50, 100, 150] }).toBe(last + 3)
  const gapMs = performance.now() - timer
  expect(gapMs).toBeLessThan(10000)
  const p95 = (x: number[]) => [...x].sort((a, b) => a - b)[Math.ceil(0.95 * x.length) - 1]
  writeFileSync(
    'evidence/perf.json',
    JSON.stringify(
      {
        platform: os.platform(),
        cpu: os.cpus()[0].model,
        ram: os.totalmem(),
        browser: browser.version(),
        build: 'production web',
        errors: 0,
        contexts: 3,
        readWarmup: 5,
        changeWarmup: 3,
        gapMs,
        fromCursor: last,
        toCursor: last + 3,
        ms,
        sync,
        readP95: p95(ms),
        syncP95: p95(sync),
      },
      null,
      2,
    ),
  )
  expect(p95(ms)).toBeLessThan(400)
  expect(p95(sync)).toBeLessThan(2000)
  for (const p of [s, l]) {
    if (p === s) {
      await click(s, 'Ещё разделы')
      await s.locator('dialog').getByRole('button', { name: 'Смены', exact: true }).click()
    } else await nav(p, 'Смены')
    p.once('dialog', (d) => d.accept())
    await click(p, 'Завершить смену')
    const result = p.getByRole('dialog', { name: 'Итоги смены' })
    await expect(result).toBeVisible()
    await expect(result.locator('.shift-stats dd')).toHaveText(['1', '0', p === s ? '1' : '0', /.+/])
    await expect(result.locator('.shift-money dd')).toHaveText(['$0', '$0'])
    await click(p, 'Готово')
    await expect(button(p, 'Начать смену')).toBeVisible()
    await click(p, 'Итоги')
    await expect(result).toBeVisible()
    await p.keyboard.press('Escape')
    await expect(result).toHaveCount(0)
  }
  for (const [p, who] of [
    [s, 'Ира'],
    [l, 'Mia Vale'],
  ] as const) {
    await click(p, 'Сменить роль')
    await p.locator('.profiles .choice').filter({ hasText: who }).click()
  }
  const due = new Date(Math.ceil((Date.now() + 14000) / 60000) * 60000).toISOString()
  await click(s, 'Публикация')
  await s.getByLabel('Текст').fill('Вечер')
  await s.locator('input[name=at]').fill(due.slice(0, 16))
  await click(s, 'Сохранить черновик')
  await s.locator('.postrow').first().click()
  await click(s, 'На согласование')
  await nav(l, 'Календарь')
  await click(l, 'На согласовании')
  await l.locator('.postrow').first().click()
  await click(l, 'Утвердить')
  await expect(l.locator('.postrow').first()).toContainText('В расписании')
  await shot(l, 'approved')
  await nav(m, 'Финансы')
  async function dates() {
    await m.getByLabel('Период').selectOption('0')
    await m.getByLabel('С', { exact: true }).fill('2026-12-17')
    await m.getByLabel('По', { exact: true }).fill('2026-12-18')
  }
  async function upload(file: string) {
    await click(m, 'Импорт')
    await m.locator('input[type=file]').setInputFiles('spec/Fandem-MVP/fixtures/' + file)
    await click(m, 'Провести')
    await expect(m.locator('dialog')).toHaveCount(0)
  }
  await dates()
  await upload('01-sales-a.csv')
  await upload('01-sales-a.csv')
  for (const sale of ['s01', 's02']) {
    await click(m, sale)
    await m.locator('dialog select[name=user]').selectOption('sasha')
    await m.getByLabel('Причина').fill('Подтверждаю')
    await click(m, 'Сохранить')
    await expect(m.locator('dialog')).toHaveCount(0)
  }
  await upload('02-refund-a.csv')
  await expect(m.locator('.value').last()).toHaveText('$20')
  await shot(m, 'finance')
  await click(m, 'Выбрать аккаунт')
  await m.locator('.choice').filter({ hasText: 'Lina Ray' }).click()
  await expect(m.locator('.account')).toContainText('Lina Ray')
  await expect(m).toHaveURL(origin + '/home')
  await nav(m, 'Финансы')
  await expect(m.locator('h1')).toHaveText('Финансы')
  await dates()
  await upload('03-sales-b.csv')
  await expect(m.locator('.value').last()).toHaveText('$70')
  await click(m, 'Выбрать аккаунт')
  await m.locator('.choice').filter({ hasText: 'Mia Vale' }).click()
  await expect(m.locator('.account')).toContainText('Mia Vale')
  await expect(m).toHaveURL(origin + '/home')
  await nav(m, 'Финансы')
  await expect(m.getByLabel('С', { exact: true })).toHaveValue('2026-12-17')
  await expect(m.getByLabel('По', { exact: true })).toHaveValue('2026-12-18')
  await expect(m.locator('.value').last()).toHaveText('$20')
  await m.locator('.smallmetric').first().click()
  await expect(button(m, 's02')).toBeVisible()
  const saleExport = m.waitForEvent('download')
  await m.getByText('CSV', { exact: true }).click()
  expect(await (await saleExport).failure()).toBeNull()
  await nav(m, 'Журнал')
  await m.getByPlaceholder('Действие').fill('transfer')
  await click(m, 'Применить')
  await expect(m.locator('tbody')).toContainText(/transfer/i)
  await shot(m, 'audit')
  await click(s, 'Сменить роль')
  await s.locator('.profiles .choice').filter({ hasText: 'Саша' }).click()
  await expect(s).toHaveURL(origin + '/inbox')
  await expect(s.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(l.locator('.nav').getByText('Команда')).toHaveCount(0)
  await l.goto(origin + '/calendar?date=' + due.slice(0, 10))
  await expect(l.locator('.postrow')).toHaveCount(1)
  await expect(l.locator('.postrow')).toContainText('Опубликовано в демо', { timeout: 85000 })
  console.log(
    'owner route: A → B → A, dates persisted, one demo post published, transfer in audit, Sasha dark on re-entry',
  )
  await shot(l, 'published')
  for (const p of [m, l, s]) await p.close()
})

test('FD-T06,07,08,09 конфигурации и две вкладки', async ({ browser }) => {
  const [s, l] = await Promise.all([enter(browser, 'Саша'), enter(browser, 'Лера')])
  const other = await s.context().newPage()
  await other.goto(origin + '/settings')
  await click(other, 'Настроить интерфейс')
  await click(s, 'Настроить интерфейс')
  await click(s, 'Фокус')
  await expect(s.getByText(/сохранено/)).toBeVisible()
  await click(s, 'Тёмная')
  await s.locator('dialog').getByRole('combobox').selectOption('tasks')
  await s.locator('dialog').getByRole('button', { name: 'Обзор', exact: true }).click()
  await s.getByRole('switch', { name: 'Очередь чатов' }).click()
  await s.locator('dialog').getByRole('button', { name: 'Меню', exact: true }).click()
  const visible = s.getByRole('switch', { name: 'Задачи' })
  await visible.click()
  await expect(visible).toHaveAttribute('aria-checked', 'false')
  await visible.click()
  await expect(visible).toHaveAttribute('aria-checked', 'true')
  await s.locator('dialog').getByRole('button', { name: 'Чаты', exact: true }).click()
  await s.getByRole('switch', { name: 'Шаблоны' }).click()
  await s.locator('dialog').getByRole('button', { name: 'Вид', exact: true }).click()
  await expect(s.getByText(/Ваша собственная/)).toBeVisible()
  await expect(s.getByText(/сохранено/)).toBeVisible()
  await click(other, 'Максимум')
  await expect(other.locator('dialog').getByText(/Ошибка/)).toBeVisible()
  await expect(other.locator('.presets .current')).toHaveText('Максимум')
  const first = (await (await s.request.get(base + '/me/preferences')).json()).data
  expect(first.config.start).toBe('tasks')
  expect(first.config.theme).toBe('dark')
  expect(first.config.widgets).not.toContain(3)
  expect(first.config.aids[7]).toBeTruthy()
  await other.close()
  await click(l, 'Настроить интерфейс')
  await l.route('**/me/preferences', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue(),
  )
  await click(l, 'Максимум')
  await expect(l.locator('dialog').getByText(/Ошибка/)).toBeVisible()
  await expect(l.locator('.presets .current')).toHaveText('Максимум')
  await l.unroute('**/me/preferences')
  await l.locator('dialog').getByRole('button', { name: 'Повторить' }).click()
  await expect(l.locator('dialog').getByText(/сохранено/)).toBeVisible()
  for (const title of ['Ночь', 'День']) {
    await click(s, 'Сохранить текущую')
    await s.getByLabel('Название').fill(title)
    await click(s, 'Сохранить')
    await expect(button(s, title)).toBeVisible()
  }
  await click(s, 'Сбросить вид')
  await expect(s.locator('html')).toHaveAttribute('data-theme', 'light')
  s.once('dialog', (d) => d.accept())
  await click(s, 'Удалить раскладку')
  await expect(s.locator('.layoutname')).toHaveCount(1)
  await s.locator('.layoutname').click()
  await expect(s.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(s.getByText(/сохранено/)).toBeVisible()
  await click(s, 'Готово')
  await click(l, 'Готово')
  await stop()
  await start()
  await s.goto(origin)
  await l.goto(origin)
  await expect(s).toHaveURL(origin + '/tasks')
  await expect(l).toHaveURL(origin + '/inbox')
  await expect(l.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(s.locator('html')).toHaveAttribute('data-theme', 'dark')
  await s.close()
  await l.close()
})
test('FD-T16 отзыв доступа очищает открытый чат и историю переходов', async ({ browser }) => {
  const [m, s] = await Promise.all([enter(browser, 'Марк'), enter(browser, 'Саша')])
  await click(s, 'Начать смену')
  await click(s, 'Взять чат')
  await expect(s.getByPlaceholder('Написать сообщение…')).toBeEnabled()
  await nav(m, 'Команда')
  await m.locator('tr').filter({ hasText: 'Саша' }).getByText('Отозвать').click()
  await m.getByLabel('Причина').fill('Контроль')
  await click(m, 'Сохранить')
  await expect(s.getByText('Нет доступных аккаунтов')).toBeVisible()
  await s.goto(origin + '/inbox')
  await expect(s.getByText('Нет доступных аккаунтов')).toBeVisible()
  await expect(s.locator('.conversation')).toHaveCount(0)
  await m.close()
  await s.close()
})

test('FD-T17–21,37 потеря связи, поиск, связанная задача, шаблоны и аудит', async ({ browser }) => {
  const [m, s] = await Promise.all([enter(browser, 'Марк'), enter(browser, 'Саша')])
  await click(s, 'Начать смену')
  await click(s, 'Взять чат')
  await nav(m, 'Аккаунты')
  await click(m, 'Имитировать обрыв')
  await expect(s.getByText(/Демоисточник отключён/)).toBeVisible()
  await s.getByPlaceholder('Написать сообщение…').fill('После восстановления')
  await expect(button(s, 'Отправить в демо')).toBeDisabled()
  await click(m, 'Выбрать аккаунт')
  await m.locator('.choice').filter({ hasText: 'Lina Ray' }).click()
  await expect(m.locator('.account')).toContainText('Lina Ray')
  await nav(m, 'Чаты')
  await expect(m.locator('.conversation')).toBeVisible()
  await expect(m.getByText('После восстановления')).toHaveCount(0)
  await click(m, 'Выбрать аккаунт')
  await m.locator('.choice').filter({ hasText: 'Mia Vale' }).click()
  await expect(m.locator('.account')).toContainText('Mia Vale')
  await nav(m, 'Аккаунты')
  await click(m, 'Восстановить связь')
  await expect(button(s, 'Отправить в демо')).toBeEnabled()
  await expect(s.getByPlaceholder('Написать сообщение…')).toHaveValue('После восстановления')
  await click(s, 'Настроить метки')
  await s.getByLabel('Метки через запятую').fill('Север')
  await s.locator('dialog input[name=vip]').check()
  await click(s, 'Сохранить')
  await nav(m, 'Подписчики')
  await m.getByPlaceholder('Поиск').fill('Неизвестный тег')
  await click(m, 'Снять фильтр')
  await m.getByPlaceholder('Поиск').fill('Север')
  await expect(m.locator('tbody tr')).toHaveCount(1)
  await m.locator('tbody .choice').click()
  await click(m, 'Задача')
  await m.locator('dialog [name=title]').fill('Проверить срок')
  await m.locator('dialog [name=at]').fill('2026-01-01T10:00')
  await m.locator('dialog [name=user]').selectOption('sasha')
  await click(m, 'Сохранить')
  await click(s, 'Уведомления')
  await s.locator('dialog .choice').filter({ hasText: 'Новая задача' }).click()
  await click(s, 'Просрочены')
  await expect(s.getByText('Проверить срок')).toBeVisible()
  await click(s, 'Завершить')
  await click(s, 'Готово')
  await click(s, 'Вернуть')
  await click(s, 'Мои')
  await click(s, 'Открыть чат')
  await expect(s.getByPlaceholder('Написать сообщение…')).toHaveValue('После восстановления')
  await m.keyboard.press('Escape')
  await nav(m, 'Шаблоны')
  await click(m, 'Создать шаблон')
  await m.getByLabel('Название').fill('Новый общий')
  await m.locator('dialog [name=text]').fill('Привет')
  await m.locator('dialog [name=scope]').selectOption('shared')
  await click(m, 'Сохранить')
  await nav(s, 'Шаблоны')
  await s.getByPlaceholder('Поиск').fill('Новый общий')
  await click(s, 'Создать копию')
  await s.getByLabel('Название').fill('Личный шаблон')
  await click(s, 'Сохранить')
  await expect(s.locator('dialog')).toHaveCount(0)
  await s.getByPlaceholder('Поиск').fill('Личный шаблон')
  await click(s, 'Изменить')
  await s.locator('dialog [name=text]').fill('Обновлено')
  await click(s, 'Сохранить')
  await expect(s.getByText('Обновлено')).toBeVisible()
  await expect(m.getByText('Личный шаблон')).toHaveCount(0)
  await nav(s, 'Чаты')
  await s.locator('.composer').getByRole('button', { name: 'Шаблоны' }).click()
  await s.locator('dialog input[type=search]').fill('Личный шаблон')
  const saved = s.waitForResponse(
    (r) => r.url().endsWith('/draft') && r.request().method() === 'PUT' && r.ok(),
  )
  await click(s, 'Вставить')
  await saved
  await expect(s.getByPlaceholder('Написать сообщение…')).toHaveValue(/Обновлено/)
  await nav(s, 'Шаблоны')
  await s.getByPlaceholder('Поиск').fill('Личный шаблон')
  await click(s, 'Архивировать')
  await expect(s.getByText('Личный шаблон')).toHaveCount(0)
  await nav(s, 'Чаты')
  await expect(s.getByPlaceholder('Написать сообщение…')).toHaveValue(/Обновлено/)
  expect((await (await m.request.get(base + A + '/source')).json()).data.calls).toBe(0)
  await shot(s, 'saved-draft')
  await m.close()
  await s.close()
})

test('FD-T22,27,28,34,37 загрузка, копия рассылки, тест правила и трафик', async ({ browser }) => {
  const m = await enter(browser, 'Марк')
  await nav(m, 'Медиатека')
  await click(m, 'Новый альбом')
  await m.getByLabel('Название').fill('Коллекция')
  await m
    .locator('dialog input[type=file]')
    .setInputFiles(['m1.webp', 'm2.webp'].map((x) => 'spec/Fandem-MVP/design/assets/' + x))
  await expect(m.locator('dialog img')).toHaveCount(2)
  await m.locator('dialog img').last().click()
  await click(m, 'Сохранить')
  const card = m.locator('.albumcard').filter({ hasText: 'Коллекция' })
  await card.locator('.star').click()
  await click(m, 'Избранное')
  await expect(card).toBeVisible()
  await nav(m, 'Рассылки')
  await click(m, 'Новая рассылка')
  await m.getByLabel('Текст').fill('Новости')
  await click(m, 'Сохранить черновик')
  await m.locator('.postrow').click()
  await click(m, 'Создать копию')
  await m.getByLabel('Текст').fill('Копия')
  await click(m, 'Сохранить черновик')
  await m.locator('.postrow').filter({ hasText: 'Копия' }).click()
  await click(m, 'Проверить аудиторию')
  await click(m, 'Запланировать в демо')
  await m.locator('.postrow').filter({ hasText: 'Копия' }).click()
  await click(m, 'Отменить рассылку')
  await expect(m.locator('.postrow').filter({ hasText: 'Копия' })).toContainText('Отменено')
  await nav(m, 'Автоматизации')
  await click(m, 'Новое правило')
  await m.getByLabel('Текст или метка').fill('Здравствуйте')
  await click(m, 'Проверить без записи')
  await expect(m.locator('dialog')).toContainText('newSubscription')
  await click(m, 'Сохранить')
  await m.getByRole('switch', { name: 'Активно' }).click()
  await expect(m.getByRole('switch', { name: 'Активно' })).toHaveAttribute('aria-checked', 'false')
  await nav(m, 'Трафик')
  await click(m, 'Новый источник')
  await m.getByLabel('Название').fill('Проверка трафика')
  await m.getByLabel('Псевдоним').fill('demo')
  await click(m, 'Сохранить')
  for (const action of ['Переход', 'Подписка', 'Расход']) {
    await click(m, 'Проверка трафика')
    await click(m, action)
    if (action === 'Расход') await m.getByLabel('Сумма, $').fill('5')
    await click(m, 'Сохранить')
    await expect(m.locator('dialog')).toHaveCount(0)
  }
  await expect(m.locator('tbody')).toContainText('100%')
  await expect(m.locator('tbody')).toContainText('$5')
  await shot(m, 'traffic')
  await m.close()
})

test('Итоги смены · покупка, отмена закрытия и повторный просмотр на телефоне', async ({ browser }) => {
  const [s, m] = await Promise.all([user('sasha'), user('mark')])
  const chat = A + '/chats/c01',
    priceMinor = 2500
  await s.api(A + '/shifts/start', {})
  await s.api(chat + '/claim', {}, 1)
  const { previewId, fileIds } = await s.api(chat + '/offers/preview', {
    albumId: 'album0',
    priceMinor,
    allowRepeat: false,
  })
  const offer = await s.api(chat + '/offers', { previewId, fileIds, priceMinor }, 2)
  await m.api(A + '/source/control', { action: 'purchase', offerId: offer.id, eventId: 'shift-sale' })
  const p = await enter(browser, 'Саша')
  await p.goto(origin + '/shifts')
  const result = p.getByRole('dialog', { name: 'Итоги смены' })
  p.once('dialog', (d) => d.dismiss())
  await click(p, 'Завершить смену')
  await expect(result).toHaveCount(0)
  await expect(button(p, 'Завершить смену')).toBeEnabled()
  p.once('dialog', (d) => d.accept())
  await click(p, 'Завершить смену')
  await expect(result.locator('.shift-money dd')).toHaveText(['$25', '$2,50'])
  await expect(result.locator('.shift-stats dd')).toHaveText(['0', '1', '0', /.+/])
  await expect(result).toContainText('10%')
  await click(p, 'Готово')
  await expect(button(p, 'Начать смену')).toBeFocused()
  await p.reload()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await click(p, 'Итоги')
  await expect(result.locator('.shift-money dd')).toHaveText(['$25', '$2,50'])
  expect(await result.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  await p.setViewportSize({ width: 320, height: 720 })
  await expect(button(p, 'Готово')).toBeInViewport()
  expect(await result.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await p.keyboard.press('Escape')
  await expect(result).toHaveCount(0)
  await expect(button(p, 'Итоги')).toBeFocused()
  await p.setViewportSize({ width: 1440, height: 900 })
  await nav(p, 'Обзор')
  await click(p, 'Настроить интерфейс')
  await p.locator('.sheetbody>.tabs').getByText('Обзор', { exact: true }).click()
  await p.locator('dialog').getByRole('switch', { name: 'Мои начисления' }).click()
  await click(p, 'Готово')
  await p.getByLabel('Период', { exact: true }).selectOption('30')
  const home = p.url()
  await p.locator('.metric').filter({ hasText: 'Мои начисления' }).click()
  await expect(p).toHaveURL(/shifts\?from=\d+-\d+-\d+&to=\d+-\d+-\d+&tab=earnings/)
  await expect(p.getByText('Итого $2,5', { exact: true })).toBeVisible()
  await p.reload()
  await expect(p.locator('.tabs .chosen')).toHaveText('Начисления')
  await expect(p.getByText('Итого $2,5', { exact: true })).toBeVisible()
  await p.goBack()
  await expect(p).toHaveURL(home)
  await p.context().close()
})

test('Меню оператора · подсветка без смены, при задержке страницы и смене направления', async ({
  browser,
}) => {
  const page = await enter(browser, 'Лера')
  await expect(page.locator('.chatroot .empty')).toBeVisible()
  const active = page.locator('.nav .navitem.active')
  const top = async () => (await active.boundingBox())!.y
  const paint = async (ms: number) =>
    active.evaluate((button, t) => {
      const slides = document
        .querySelector('.nav')!
        .getAnimations({ subtree: true })
        .filter((a) => (a.effect as KeyframeEffect).pseudoElement === '::before')
      if (slides.length !== 1) throw Error('Expected one sidebar highlight, got ' + slides.length)
      slides[0].currentTime = t
      const style = getComputedStyle(button, '::before')
      return button.getBoundingClientRect().top + new DOMMatrixReadOnly(style.transform).m42
    }, ms)
  await page.evaluate(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const a = animate.apply(this, args)
      if (this.matches('.navitem') && (a.effect as KeyframeEffect).pseudoElement === '::before') {
        a.pause()
        a.currentTime = 0
      }
      return a
    }
  })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/overview*', async (route) => {
    await Promise.all([gate, new Promise((r) => setTimeout(r, 600))])
    await route.continue()
  })
  const select = async (title: string) => {
    await nav(page, title)
    await expect(active).toHaveAttribute('aria-label', title)
  }
  const initial = await top()
  try {
    await select('Обзор')
    expect(await paint(0)).toBeCloseTo(initial, 1)
  } finally {
    release()
  }
  await expect(page.locator('.dashboard')).toBeVisible()
  for (const [title, ms] of [
    ['Задачи', 80],
    ['Подписчики', 48],
    ['Задачи', 47],
    ['Чаты', 76],
  ] as const) {
    const before = await paint(ms)
    await select(title)
    expect(await paint(0)).toBeCloseTo(before, 1)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
  const transform = () => active.evaluate((el) => getComputedStyle(el, '::before').transform)
  expect(await transform()).toBe('none')
  await select('Подписчики')
  expect(await transform()).toBe('none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'smooth')
  const from = await top()
  await select('Обзор')
  expect(await paint(0)).toBeCloseTo(from, 1)
  await page.context().close()
})
