import { randomBytes } from 'node:crypto'
import { generate } from 'selfsigned'
import { mkdir, writeFile, access } from 'node:fs/promises'
import { resolve, join } from 'node:path'
const mode = process.env.APP_MODE || 'staging'
if (!['staging', 'production'].includes(mode)) throw Error('Use staging or production')
const dir = resolve(process.env.PILOT_DIR || '.local/' + mode)
if (!dir.includes(mode)) throw Error('Use an environment-specific directory')
const local = process.argv.includes('--native')
const secret = () => randomBytes(32).toString('hex')
const paths = ['keys', 'media', 'metrics', 'copies', 'postgres', ...(mode === 'staging' ? ['mail'] : [])]
for (const item of paths) await mkdir(join(dir, item), { recursive: true, mode: 0o700 })
if (!local)
  for (const name of ['media.env', 'transport.env', 'storage.env']) {
    try {
      await writeFile(join(dir, name), '', { mode: 0o600, flag: 'wx' })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  }
const key = (name: string) => join(dir, 'keys', name)
async function save(name: string, v: string) {
  await writeFile(key(name), v, { flag: 'wx', mode: 0o600 })
}
if (
  !(await access(key('mfa')).then(
    () => true,
    () => false,
  ))
) {
  const db = secret()
  await save('backup', secret())
  if (!local) {
    await save('admin', secret())
    await save('db', db)
    await save('url', 'postgres://fandem:' + db + '@db/fandem_' + mode)
  }
  if (mode === 'staging') {
    const pair = await generate([{ name: 'commonName', value: 'localhost' }], {
      keySize: 2048,
      algorithm: 'sha256',
      extensions: [
        {
          name: 'subjectAltName',
          altNames: [
            { type: 7, ip: '127.0.0.1' },
            { type: 2, value: 'localhost' },
          ],
        },
      ],
    })
    await save('tls.key', pair.private)
    await save('tls.pem', pair.cert)
  }
  await save('mfa', secret())
}
console.log('Private files initialized in', dir)
