import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { dataset, media, hash, now, type Tx } from '../connection.ts'
import { empty, save } from '../store.ts'
import { accounts, createSandbox } from '../../packages/demo-source/adapter.mts'
import { profiles, preset, ui } from '../../packages/contracts/index.ts'
import fixture from '../../spec/Fandem-MVP/fixtures/showcase-reference.json' with { type: 'json' }
const iso = (date: string, h: string) => new Date(date + 'T' + h + ':00Z').toISOString()
export async function seed(db: Tx) {
  const box = createSandbox(),
    show = dataset === 'showcase'
  await db.query("insert into organizations values('fd',$1)", [dataset])
  await db.query("insert into simulator values('fd',$1)", [box.save()])
  for (const p of profiles)
    await db.query("insert into people values ('fd',$1,$2,$3,$4)", [p.id, p.role, p.name, preset(p.role)])
  for (const [index, a] of accounts.entries()) {
    const d = empty(),
      s = fixture.spaces[index],
      port = box.channel(a)
    await db.query("insert into accounts values ('fd',$1,$2)", [a, index ? 'Lina Ray' : 'Mia Vale'])
    for (const p of ui.profiles)
      await db.query("insert into grants values ('fd',$1,$2,$3)", [a, p.id, p.accounts.includes(a)])
    d.source.push({
      accountId: a,
      state: 'online',
      lastSyncAt: now(),
      unknownCount: 0,
      lastSeq: 30,
      capabilities: ['history', 'send', 'receipt', 'demoOffers', 'demoPosts', 'csv'],
      calls: 0,
    })
    await mkdir(join(media, a), { recursive: true })
    for (const [j, m] of s.media.entries()) {
      for (const id of m.ids) {
        if (d.files.some((f) => f.id === id)) continue
        const b = await readFile(
          'spec/Fandem-MVP/design/assets/' + (id.startsWith('1-') ? 'm1' : m.img) + '.webp',
        )
        const path = a + '/' + id + '.webp'
        await writeFile(join(media, path), b)
        d.files.push({ id, mime: 'image/webp', bytes: b.length, checksum: hash(b), path, state: 'ready' })
      }
      d.albums.push({
        id: 'album' + j,
        name: m.name,
        fileIds: m.ids,
        coverId: m.ids[j === 0 ? 2 : 0],
        priceMinor: m.price * 100,
        minMinor: m.min * 100,
        favorite: false,
        version: 1,
      })
      if (show && m.star)
        for (const p of profiles)
          d.favorites.push({ userId: p.id, albumId: 'album' + j, enabled: true, version: 1 })
    }
    for (const [i, c] of port.list().entries()) {
      const f = s.fans[i],
        m = port.history(c.id)[0]
      d.fans.push({
        id: c.fanId,
        chatId: c.id,
        displayName: show ? f.name : c.displayName,
        avatar: f.ava,
        months: f.months,
        vip: f.vip,
        tags: f.tags,
        source: s.links[f.source]?.t,
        syncedAt: now(),
        active: true,
        available: i !== 28,
        optOut: i === 29,
        version: 1,
        note: { text: show ? f.note : '', version: 1 },
        fileIds: [...new Set((show ? f.bought : !index && !i ? [1] : []).flatMap((j) => s.media[j].ids))],
      })
      const shiftId =
        show && s.active.includes(f.owner ?? -1) && !index ? 'shift-' + profiles[f.owner!].id : undefined
      d.chats.push({
        chatId: c.id,
        fanId: c.fanId,
        assignmentVersion: 1,
        seedMessageId: show ? m.messageId : undefined,
        reads: Object.fromEntries(profiles.map((p) => [p.id, (show ? f.unread : c.unread) ? 0 : m.seq])),
        handovers: [],
        shiftId,
      })
      if (show) {
        const pack = s.media[f.pack]
        f.phrases.slice(0, 3).forEach((text, n) =>
          d.messages.push({
            id: 'sample-' + i + '-' + n,
            chatId: c.id,
            kind: 'sample',
            text,
            direction: n === 1 ? 'out' : 'in',
            at: new Date(
              Date.parse(iso('2026-12-25', '17:30')) - ((f.wait || 12) + [16, 11, 0][n]) * 60000,
            ).toISOString(),
            translation: f.phrases[n + 3],
            ...(n === 1
              ? {
                  // Motion uses a separate conversation preview for the Amalfi pack.
                  imageId:
                    (pack.img === 'm1' ? s.media.find((x) => x.img === 'photo')?.ids[0] : undefined) ??
                    pack.ids[0],
                  fileIds: pack.ids,
                  albumName: pack.name,
                  priceMinor: pack.price * 100,
                  state: f.bought.includes(f.pack) ? 'bought' : 'sent',
                }
              : {}),
          }),
        )
        if (!f.wait)
          d.messages.push({
            id: 'sample-' + i + '-3',
            chatId: c.id,
            kind: 'sample',
            text: 'Thank you!',
            translation: 'Спасибо!',
            direction: 'out',
            at: iso('2026-12-25', '17:26'),
          })
      }
      d.messages.push({
        id: m.messageId,
        chatId: c.id,
        seq: m.seq,
        direction: m.direction,
        at: m.sentAt,
        text: m.text,
        kind: 'message',
        receivedAt: now(),
      })
    }
    for (const p of profiles)
      d.rates.push({
        userId: p.id,
        bps: p.role === 'operator' ? 1000 : 0,
        version: 1,
        startsAt: '2000-01-01T00:00:00.000Z',
      })
    d.templates = s.scripts.map((x, i) => ({
      id: 'script' + i,
      userId: 'mark',
      scope: 'shared',
      text: x.body,
      name: x.t,
      version: 1,
      archived: false,
    }))
    if (show) {
      if (!index)
        for (const j of s.active)
          d.shifts.push({
            id: 'shift-' + profiles[j].id,
            userId: profiles[j].id,
            startedAt: iso('2026-12-25', '16:00'),
            state: 'open',
            version: 1,
            sentCount: 0,
          })
      d.tasks = s.tasks
        .filter((x) => ui.profiles[x.u].accounts.includes(a))
        .map((x, i) => ({
          id: 'task' + i,
          title: x.t,
          userId: profiles[x.u].id,
          dueAt: iso(x.date, x.h),
          done: x.done,
          version: 1,
          fanId: x.i !== undefined ? d.fans[x.i].id : undefined,
        }))
      d.posts = s.posts.map((x, i) => ({
        id: 'post' + i,
        text: x.t,
        scheduledAt: iso(x.date, x.h),
        state: ['draft', 'review', 'scheduled', 'published'][x.s],
        albumId: 'album' + x.j,
        albumVersion: 1,
        revision: 1,
        version: 1,
      }))
      for (const p of d.posts.filter((p) => p.state === 'scheduled'))
        d.jobs.push({
          id: p.id,
          state: 'scheduled',
          kind: 'post',
          objectId: p.id,
          revision: 1,
          userId: 'mark',
          scheduledAt: p.scheduledAt,
        })
      d.campaigns = s.campaigns.map((x, i) => ({
        id: 'campaign' + i,
        text: x.body,
        scheduledAt: iso(x.date, x.h),
        segment: ['active', 'vip', 'noPurchase'][x.seg],
        state: x.s === 3 ? 'completed' : 'draft',
        albumId: 'album' + x.j,
        albumVersion: 1,
        revision: 1,
        version: 1,
      }))
      d.sources = s.links.map((x, i) => ({
        id: 'link' + i,
        name: x.t,
        alias: x.slug,
        version: 1,
        clicks: 0,
        subscriptions: 0,
        costMinor: 0,
        netMinor: 0,
      }))
      d.rules = s.rules.map((x, i) => ({
        id: 'rule' + i,
        trigger: ['newSubscription', 'waiting15m', 'firstPurchase'][x.ev],
        action: ['draft', 'reminder', 'tag'][x.act],
        value: x.t,
        version: 1,
        enabled: x.on,
        userId: 'mark',
        since: now(),
      }))
      d.ledger = s.ledger.map((x) => ({
        id: x.id,
        externalId: x.id,
        kind: x.v < 0 ? 'refund' : 'sale',
        parentId: x.ref || undefined,
        currency: 'USD',
        amountMinor: Math.round(x.v * 100),
        occurredAt: iso(x.date, x.h),
        version: 1,
        userId: !index ? profiles[x.by]?.id : undefined,
        bps: index ? 0 : 1000,
        fanId: d.fans[x.i]?.id,
        albumId: x.j == null ? undefined : 'album' + x.j,
        category: ['Альбомы', 'Подписки', 'Чаевые', 'Другое'][x.type],
      }))
    }
    await save(db, a, d, new Map(), 'seed')
  }
  console.log('seed', dataset)
}
