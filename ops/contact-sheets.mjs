import sharp from 'sharp'
import fs from 'node:fs'
const root = 'evidence/visual/'
const rows = JSON.parse(fs.readFileSync(root + 'visual.json'))
if (rows.length !== 31) throw Error('Missing screenshots')
for (let i = 0; i < rows.length; i += 6) {
  const items = rows.slice(i, i + 6)
  const pieces = items.flatMap((x, n) => [
    { input: root + x.file + '.webp', top: n * 335 + 35, left: 0 },
    {
      input: Buffer.from(
        '<svg width="1290" height="35"><rect width="1290" height="35" fill="#252641"/><g fill="white" font-family="Arial" font-size="16"><text x="12" y="23">' +
          x.file +
          '  /  ' +
          x.width +
          ' x ' +
          x.height +
          '  /  Reference</text><text x="445" y="23">Fandem 0.1</text><text x="876" y="23">Difference  ' +
          x.percent +
          '%</text></g></svg>',
      ),
      top: n * 335,
      left: 0,
    },
  ])
  await sharp({ create: { width: 1290, height: items.length * 335, channels: 3, background: '#fff' } })
    .composite(pieces)
    .jpeg({ quality: 89 })
    .toFile(root + 'comparison-' + (1 + i / 6) + '.jpg')
}


const route = 'evidence/route/'
if (fs.existsSync(route)) {
  for (const file of fs.readdirSync(route).filter((name) => name.endsWith('.png'))) {
    await sharp(route + file)
      .resize({ width: 1200, withoutEnlargement: true })
      .jpeg({ quality: 87 })
      .toFile(route + file.replace(/\.png$/, '.jpg'))
  }
}
