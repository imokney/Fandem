import type * as D from '../../packages/contracts/types.ts'
import { id, now, env, hash } from '../../db/connection.ts'
import { storage } from '../../db/storage.ts'
import { network } from '../../db/runtime.ts'
import type { Session } from './access.ts'
import sharp from 'sharp'
import { check, match, allow, found, history, notify, type Ctx } from './context.ts'
import { owned } from './inbox.ts'
import { rate } from './work.ts'
import { status } from './source.ts'
import { trigger } from './planning.ts'
export function album(c: Ctx, albumId: string, version?: number) {
  const m = found(c.d.albums.find((x) => x.id === albumId))
  if (version) match(m.version, version)
  return m
}
function calculate(c: Ctx, b: D.PreviewOfferInput) {
  const { d, p, u } = c,
    ch = found(d.chats.find((x) => x.chatId === p.chatId)),
    f = found(d.fans.find((x) => x.id === ch.fanId))
  owned(c, ch)
  const m = album(c, b.albumId),
    fresh = m.fileIds.filter((x) => !f.fileIds?.includes(x))
  const prior = new Set(
      d.offers.filter((o) => o.fanId === f.id && o.state === 'offered').flatMap((o) => o.fileIds),
    ),
    repeated = fresh.filter((x) => prior.has(x))
  const fileIds = fresh.filter((x) => b.allowRepeat || !prior.has(x))
  const view = {
    albumVersion: m.version,
    chatId: ch.chatId,
    excludedCount: m.fileIds.length - fileIds.length,
    fileIds,
    minMinor: m.minMinor,
    priceMinor: b.priceMinor,
    valid: !!fileIds.length && b.priceMinor >= m.minMinor && b.priceMinor <= 1e9,
    repeated,
    recipient: f.displayName,
  }
  const previewId = hash(JSON.stringify([view, u.id, c.a, ch.assignmentVersion, m.id, b.allowRepeat]))
  return { ...view, previewId }
}
export async function studio(c: Ctx) {
  const { op, d, u, version, body, p, a } = c
  const prefix = network ? (u as Session).org + '/' + a + '/' : a + '/'
  if (op === 'upload') {
    const buf = found(c.file)
    const limit = Number(env.MEDIA_QUOTA_BYTES || 10737418240)
    check(d.files.reduce((sum, f) => sum + f.bytes, buf.length) <= limit, 'Исчерпана квота аккаунта', 413)
    const img = sharp(buf, { limitInputPixels: 24000000, failOn: 'error' })
    const meta = await img.metadata().catch(() => null)
    check(
      meta && ['jpeg', 'png', 'webp'].includes(meta.format) && (!meta.pages || meta.pages === 1),
      'Нужно статическое изображение до 24 Мп',
      415,
    )
    check(
      await img
        .raw()
        .toBuffer()
        .then(() => true)
        .catch(() => false),
      'Ошибка декодирования',
      415,
    )
    const file = { id: id(), mime: 'image/' + meta.format, bytes: buf.length, state: 'ready' },
      path = prefix + file.id
    await storage.put(path, buf)
    d.files.push({ ...file, path, checksum: hash(buf) })
    return file
  }
  if (op === 'file') {
    const f = found(d.files.find((x) => x.id === p.fileId && x.state === 'ready'))
    allow(f.path.startsWith(prefix) && !f.path.slice(prefix.length).includes('/'))
    const b = await storage.read(f.path)
    check(hash(b) === f.checksum && b.length === f.bytes, 'Файл повреждён', 503)
    return c.q.preview === '1'
      ? sharp(b)
          .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
          .webp()
          .toBuffer()
      : b
  }
  if (op === 'albums')
    return d.albums.map((m) => {
      const f = d.favorites.find((x) => x.userId === u.id && x.albumId === m.id)
      return { ...m, favorite: !!f?.enabled, favoriteVersion: f?.version || 1 }
    })
  if (op === 'favorite') {
    const m = album(c, p.albumId),
      f = d.favorites.find((x) => x.userId === u.id && x.albumId === m.id)
    match(f?.version || 1, version)
    c.audience = [u.id]
    const r = { ...body<D.FavoriteInput>(), version: version + 1 }
    if (f) Object.assign(f, r)
    else d.favorites.push({ ...r, userId: u.id, albumId: m.id })
    return r
  }
  if (op === 'createAlbum' || op === 'editAlbum') {
    const b = body<D.CreateAlbumInput>()
    check(
      b.fileIds.includes(b.coverId) && b.fileIds.every((i) => d.files.some((f) => f.id === i)),
      'Проверьте файлы и обложку',
    )
    check(
      b.name.trim() && b.priceMinor >= b.minMinor && b.priceMinor <= 1e9,
      'Проверьте название и минимальную цену',
    )
    const old = p.albumId ? album(c, p.albumId, version) : null
    if (old) history(d, 'album', old)
    const m = { ...b, id: old?.id || id(), version: (old?.version || 0) + 1, favorite: false }
    if (old) {
      Object.assign(old, m)
      for (const post of d.posts) {
        if (post.albumId !== m.id || post.state === 'published') continue
        history(d, 'revision', post)
        for (const job of d.jobs)
          if (job.objectId === post.id && job.state === 'scheduled') job.state = 'cancelled'
        post.feedback =
          'Альбом «' +
          m.name +
          '» изменён с v' +
          post.albumVersion +
          ' до v' +
          m.version +
          '. Проверьте вложения и отправьте редакцию заново.'
        post.albumVersion = m.version
        post.albumName = m.name
        post.fileIds = [...m.fileIds]
        post.version++
        post.revision++
        post.state = 'needsReview'
        ;(post.history ??= []).push(now() + ' · v' + post.revision + ' · ' + post.feedback)
        for (const member of c.members.filter(
          (x) => x.granted && ['owner', 'manager', 'model', 'content'].includes(x.role),
        ))
          notify(
            d,
            member.id,
            'post',
            post.id,
            'Публикация требует проверки · изменён альбом «' + m.name + '»',
          )
      }
    } else d.albums.push(m)
    return m
  }
  if (op === 'previewOffer') {
    const b = body<D.PreviewOfferInput>(),
      r = calculate(c, b)
    const ch = found(d.chats.find((x) => x.chatId === p.chatId))
    if (!d.previews.some((x) => x.previewId === r.previewId))
      d.previews.push({ ...r, ...b, userId: u.id, assignmentVersion: ch.assignmentVersion })
    c.audience = []
    return r
  }
  if (op === 'confirmOffer') {
    const b = body<D.ConfirmOfferInput>(),
      prev = found(
        d.previews.find((x) => x.userId === u.id && x.previewId === b.previewId && x.chatId === p.chatId),
      )
    const ch = found(d.chats.find((x) => x.chatId === p.chatId)),
      s = owned(c, ch)
    match(ch.assignmentVersion, version)
    const r = calculate(c, prev)
    check(
      r.previewId === prev.previewId &&
        b.priceMinor === r.priceMinor &&
        JSON.stringify(r.fileIds) === JSON.stringify(b.fileIds),
      'Состав изменён. Проверьте предложение заново.',
      409,
      'PREVIEW_CHANGED',
    )
    check(r.valid, 'Нет новых файлов или цена ниже минимума')
    const offer = {
      id: id(),
      chatId: ch.chatId,
      priceMinor: b.priceMinor,
      fileIds: b.fileIds,
      state: 'offered',
      albumVersion: r.albumVersion,
      version: 1,
    }
    d.offers.push({ ...offer, userId: u.id, shiftId: s.id, fanId: ch.fanId, albumId: prev.albumId })
    d.messages.push({ ...offer, kind: 'offer', at: now(), offerId: offer.id })
    return offer
  }
  if (op === 'cancelOffer' || op === 'sourceControl') {
    const b = body<D.SourceControlInput>()
    if (op === 'sourceControl' && b.action !== 'purchase') return
    const o = found(d.offers.find((x) => x.id === (p.offerId || b.offerId)))
    const { userId, fanId, albumId, shiftId, ...result } = o
    if (op === 'cancelOffer') {
      if (!c.lead) owned(c, found(d.chats.find((x) => x.chatId === o.chatId)))
      allow(c.lead || u.id === userId)
      match(o.version, version)
      check(o.state === 'offered', 'Предложение уже обработано', 409)
      o.state = 'cancelled'
    } else {
      check(b.eventId, 'Нужен ID покупки')
      const sale = 'demo-' + b.eventId,
        old = d.ledger.find((x) => x.id === sale)
      if (old) {
        check(
          d.effects.some((x) => x.id === sale + ':' + o.id),
          'Событие уже использовано',
          409,
        )
        return status(d)
      }
      check(o.state === 'offered', 'Предложение уже обработано', 409)
      const f = found(d.fans.find((x) => x.id === fanId))
      check(!o.fileIds.some((x) => f.fileIds?.includes(x)), 'Файлы уже куплены', 409)
      if (!d.ledger.some((x) => x.fanId === fanId && x.kind === 'sale'))
        trigger(d, 'firstPurchase', fanId, sale)
      f.fileIds = [...(f.fileIds || []), ...o.fileIds]
      f.version++
      o.state = 'bought'
      const bps = rate(d, userId, now())
      d.ledger.push({
        id: sale,
        externalId: sale,
        kind: 'sale',
        currency: 'USD',
        version: 1,
        amountMinor: o.priceMinor,
        occurredAt: now(),
        albumId,
        userId,
        fanId,
        shiftId,
        bps,
        earningsMinor: Math.floor((o.priceMinor * bps + 5000) / 10000),
      })
      d.effects.push({ id: sale + ':' + o.id, at: now() })
    }
    o.version++
    Object.assign(found(d.messages.find((m) => m.offerId === o.id)), { state: o.state, version: o.version })
    return op === 'cancelOffer' ? { ...result, state: o.state, version: o.version } : status(d)
  }
}
