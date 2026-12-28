import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
const root = resolve(process.env.PILOT_DIR || '.local/staging-native'),
  email = process.argv[2]?.toLowerCase()
const origin = process.env.APP_ORIGIN || 'https://127.0.0.1:8443'
if (!email || !root.includes('staging') || new URL(origin).protocol !== 'https:')
  throw Error('Use staging mail and a test address')
const dir = join(root, 'mail')
const messages = []
for (const name of await readdir(dir)) {
  if (!name.endsWith('.json')) continue
  const file = join(dir, name)
  const msg = JSON.parse(await readFile(file, 'utf8'))
  if (msg.to !== email) continue
  const action = new URL(msg.text.split('\n')[1])
  if (
    action.origin !== origin ||
    !['/invite', '/reset'].includes(action.pathname) ||
    !/^#[a-f0-9]{64}$/.test(action.hash)
  )
    throw Error('Unexpected origin or token format')
  messages.push({ url: origin + action.pathname + action.hash, time: (await stat(file)).mtimeMs })
}
const current = messages.sort((a, b) => b.time - a.time)[0]
if (!current) throw Error('Письмо не найдено')
const dest = join(root, 'latest.html')
await writeFile(
  dest,
  `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Почта Fandem</title><style>body{display:grid;place-items:center;min-height:90vh;background:#f6f7fb;color:#191f31;font:16px system-ui}main{max-width:380px;padding:32px;background:white;border:1px solid #e5e8f0;border-radius:16px}a{display:block;color:white;background:#6356ed;text-decoration:none;padding:12px;border-radius:9px;text-align:center}</style><main><b>Fandem · почта закрытого стенда</b><p>Откройте одноразовую ссылку в предназначенном для этого профиле браузера. Храните письмо отдельно от материалов приёмки.</p><a rel="noreferrer" href="${current.url}">Открыть Fandem</a></main>`,
  { mode: 0o600 },
)
console.log(dest)
