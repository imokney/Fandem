import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { validateStorage } from '../db/storage-config.ts'

// Compose format: raw. Reject overrides in either service file before any service is stopped.
const mode = process.env.APP_MODE || 'staging'
const dir = process.env.PILOT_DIR || join('.local', mode)
function settings(file: string, keys: string[]) {
  const values: NodeJS.ProcessEnv = Object.create(null)
  for (const line of readFileSync(join(dir, file), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
    if (!match || !keys.includes(match[1]) || match[1] in values)
      throw Error('Недопустимый или повторный параметр в ' + file)
    const [, key, value] = match
    if (key.startsWith('S3_') && (!value || /[\s'"]/.test(value)))
      throw Error('Проверьте значение S3 в ' + file)
    values[key] = value
  }
  return values
}
const shared = settings('media.env', ['S3_ENDPOINT', 'S3_BUCKET', 'S3_REGION'])
const auth = ['S3_ACCESS_KEY', 'S3_SECRET_KEY']
const app = settings('transport.env', [
  ...auth,
  'SMTP_ENABLED',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_FROM',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_PASS_FILE',
  'MEDIA_QUOTA_BYTES',
])
const maintenance = settings('storage.env', auth)
const backend = validateStorage({ ...shared, ...app }, mode)
if (backend !== validateStorage({ ...shared, ...maintenance }, mode)) throw Error('Хранилища не совпадают')
if (backend === 's3' && auth.some((k) => app[k] === maintenance[k])) throw Error('Нужны разные ключи S3')
console.log('Storage configuration OK', backend)
