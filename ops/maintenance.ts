import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { stat, readdir, writeFile, unlink, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
const dir = process.env.BACKUP_DIR!
if (!dir) throw Error('Missing private backup mount')
async function rotate() {
  const list = (await readdir(dir, { withFileTypes: true }))
    .filter((x) => x.isDirectory() && /^daily-\d{13}$/.test(x.name))
    .map((x) => x.name)
    .sort()
    .reverse()
  const complete = []
  for (const name of list)
    if (await stat(join(dir, name, 'manifest.enc')).catch(() => false)) complete.push(name)
  if (complete.length && Date.now() - Number(complete[0].slice(6)) < 86400000) return
  execFileSync(process.execPath, ['ops/vault.ts', 'backup', join(dir, 'daily-' + Date.now())], {
    stdio: 'inherit',
    windowsHide: true,
  })
  for (const name of complete.slice(13)) {
    const folder = join(dir, name),
      files = await readdir(folder, { withFileTypes: true })
    if (files.some((f) => !f.isFile() || !/^([a-f0-9]{64}|manifest|postgres)\.enc$/.test(f.name))) continue
    for (const file of files) await unlink(join(folder, file.name))
    await rmdir(folder)
  }
}
let retry = 0
while (true) {
  if (Date.now() > retry)
    try {
      await rotate()
    } catch {
      await writeFile(join(dir, 'failed'), new Date().toISOString())
      retry = Date.now() + 3600000
    }
  try {
    execFileSync(process.execPath, ['ops/watch.ts'], { stdio: 'inherit', windowsHide: true })
  } catch {
    console.error('Fandem alert')
  }
  await delay(60000)
}
