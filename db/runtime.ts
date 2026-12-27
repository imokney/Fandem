import { readFileSync } from 'node:fs'
const e = process.env
for (const k of ['MFA_KEY', 'DATABASE_URL', 'SMTP_PASS', 'S3_SECRET_KEY']) {
  const path = e[k + '_FILE']
  if (path) {
    if (e[k]) throw Error('Дублируется ' + k)
    e[k] = readFileSync(path, 'utf8').trim()
  }
}
export const mode = e.APP_MODE || 'local'
export const network = mode !== 'local'
export const origin = new URL(e.APP_ORIGIN || 'http://127.0.0.1:4173')
export const cookieName = network ? '__Host-fd_' + mode : 'fd_session'
export const dataset = network ? mode : e.DEMO_DATASET || 'acceptance'
export const loopback = (host: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(host)
export function validateEnvironment() {
  if (!['local', 'staging', 'production'].includes(mode)) throw Error('Проверьте APP_MODE')
  if (!network) {
    if (
      (e.DATABASE_URL && /^\/fandem_(staging|production)/.test(new URL(e.DATABASE_URL).pathname)) ||
      !loopback(origin.hostname) ||
      !['showcase', 'acceptance'].includes(dataset)
    )
      throw Error('Только локальный режим')
    return
  }
  const db = new URL(e.DATABASE_URL || 'invalid')
  if (!new RegExp('^/fandem_' + mode + '(_[a-z0-9]+)*$').test(db.pathname) || db.search || db.hash)
    throw Error('Отдельная база для ' + mode + ' обязательна')
  if (
    !e.APP_ORIGIN ||
    origin.protocol !== 'https:' ||
    origin.origin !== e.APP_ORIGIN ||
    !e.MEDIA_ROOT ||
    !e.MEDIA_ROOT.includes(mode)
  )
    throw Error('Нужны HTTPS origin и отдельный том ' + mode)
  if (
    e.DEMO_DATASET ||
    (e.DEMO_LOGIN && e.DEMO_LOGIN !== 'false') ||
    e.PAUSE_WORKER ||
    Object.keys(e).some((k) => k.startsWith('TEST_'))
  )
    throw Error('Деморежим и тестовые параметры запрещены')
  if (!/^[a-f0-9]{64}$/i.test(e.MFA_KEY || '')) throw Error('Нужен отдельный 32-байтный MFA_KEY')
  if (mode === 'staging' && (!e.MAIL_DIR || !e.MAIL_DIR.includes('staging') || e.SMTP_HOST))
    throw Error('Для staging нужен закрытый MAIL_DIR без SMTP')
  if (mode === 'production' && (e.MAIL_DIR || (loopback(origin.hostname) && !e.IN_CONTAINER)))
    throw Error('Проверьте адрес и почту рабочего окружения')
  if (e.S3_ENDPOINT) {
    const url = new URL(e.S3_ENDPOINT)
    if (url.origin !== e.S3_ENDPOINT || (!loopback(url.hostname) && url.protocol !== 'https:'))
      throw Error('Проверьте адрес хранилища')
  }
  if (e.S3_ENDPOINT && (!e.S3_BUCKET?.includes(mode) || !e.S3_ACCESS_KEY || !e.S3_SECRET_KEY))
    throw Error('Неполная конфигурация S3')
}
validateEnvironment()
