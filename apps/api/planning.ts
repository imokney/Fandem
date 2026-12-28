import { network } from '../../db/runtime.ts'
import type * as D from '../../packages/contracts/types.ts'
import { id, now, transaction, pool } from '../../db/connection.ts'
import { load, save, snapshot, type Data } from '../../db/store.ts'
import { check, match, found, history, notify, event, type Ctx } from './context.ts'
import { status } from './source.ts'
import { entries } from './inbox.ts'
import { album } from './studio.ts'
function audience(d: Data, x: D.Campaign) {
  const files = d.albums.find((m) => m.id === x.albumId)?.fileIds
  const ids: string[] = [],
    counts: Record<string, number> = {}
  for (const f of d.fans) {
    if (
      !f.active ||
      (x.segment === 'vip' && !f.vip) ||
      (x.segment === 'noPurchase' && d.ledger.some((t) => t.fanId === f.id && t.kind === 'sale'))
    )
      continue
    const reason = f.optOut
      ? 'Отказ'
      : f.available === false
        ? 'Недоступен'
        : ids.includes(f.id)
          ? 'Повтор'
          : files?.every((i) => f.fileIds?.includes(i))
            ? 'Нет новых файлов'
            : ''
    if (reason) counts[reason] = (counts[reason] || 0) + 1
    else ids.push(f.id)
  }
  return {
    ids,
    reasons: Object.entries(counts).map(([reason, count]) => ({ reason, count })),
    excluded: Object.values(counts).reduce((a, b) => a + b, 0),
    eligible: ids.length,
  }
}
function record(d: Data, objectId: string, revision: number, result: string, reason: string) {
  d.executions.push({ id: id(), objectId, revision, result, reason, at: now() })
}
export function trigger(d: Data, trigger: string, fanId: string, event: string) {
  const f = found(d.fans.find((x) => x.id === fanId)),
    ch = found(d.chats.find((x) => x.fanId === fanId))
  const assignee = d.shifts.find((s) => s.id === ch.shiftId)?.userId
  for (const rule of d.rules.filter((r) => r.trigger === trigger)) {
    const uid = assignee || (network ? rule.userId : 'mark')
    const key = rule.id + ':' + event
    if (d.effects.some((x) => x.id === key)) continue
    d.effects.push({ id: key, at: now() })
    if (!rule.enabled) {
      record(d, rule.id, rule.version, 'skipped', 'Выключено')
      continue
    }
    let result = 'done'
    if (rule.action === 'draft') {
      const old = d.drafts.find((x) => x.userId === uid && x.chatId === ch.chatId)
      if (old?.text) result = 'draft-exists'
      else if (old) {
        old.text = rule.value
        old.version++
      } else d.drafts.push({ chatId: ch.chatId, userId: uid, text: rule.value, version: 2 })
    }
    if (rule.action === 'reminder') {
      const t = { fanId, userId: uid, dueAt: now(), title: rule.value, id: id(), done: false, version: 1 }
      d.tasks.push(t)
      notify(d, uid, 'task', t.id, 'Напоминание о чате')
    }
    if (rule.action === 'tag' && !f.tags.includes(rule.value)) {
      f.tags.push(rule.value)
      f.version++
    }
    record(d, rule.id, rule.version, result, rule.trigger)
  }
}
function currentAlbum(d: Data, post: D.Post) {
  const m = d.albums.find((m) => m.id === post.albumId)
  return (
    !!m &&
    m.version === post.albumVersion &&
    (!post.fileIds || JSON.stringify(post.fileIds) === JSON.stringify(m.fileIds)) &&
    m.fileIds.length > 0 &&
    m.fileIds.every((id) => d.files.some((f) => f.id === id && f.state === 'ready'))
  )
}
export function planning(c: Ctx) {
  const { d, op, p, body, version, u } = c
  if (op === 'sourceControl') {
    const b = body<D.SourceControlInput>()
    if (!['subscribe', 'unsubscribe'].includes(b.action)) return
    check(b.eventId && b.chatId)
    const f = found(d.fans.find((x) => x.chatId === b.chatId)),
      key = 'subscription:' + b.eventId
    if (!d.effects.some((x) => x.id === key)) {
      f.optOut = b.action === 'unsubscribe'
      f.active = !f.optOut
      f.version++
      d.effects.push({ id: key, at: now() })
      if (f.active) trigger(d, 'newSubscription', f.id, b.eventId)
    }
    return status(d)
  }
  if (op === 'posts') return d.posts
  if (op === 'campaigns') return d.campaigns
  if (op === 'executions') return d.executions.slice().reverse()
  if (op === 'rules') return d.rules.map(({ userId: _u, since: _s, ...r }) => r)
  if (['testRule', 'createRule', 'editRule'].includes(op)) {
    const b = body<D.CreateRuleInput>(),
      valid =
        { waiting15m: 'reminder', newSubscription: 'draft', firstPurchase: 'tag' }[b.trigger] === b.action
    check(b.value.trim() && valid, 'Проверьте соответствие условия и действия')
    if (op === 'testRule')
      return { matches: b.enabled, action: b.action, preview: b.trigger + ' → ' + b.value }
    const old = p.ruleId ? found(d.rules.find((x) => x.id === p.ruleId)) : null
    if (old) match(old.version, version)
    const r = { ...b, id: old?.id || id(), version: (old?.version || 0) + 1 },
      row = { ...r, userId: u.id, since: now() }
    if (old) Object.assign(old, row)
    else d.rules.push(row)
    return r
  }
  if (['createPost', 'editPost', 'createCampaign', 'editCampaign'].includes(op)) {
    const post = op.endsWith('Post'),
      b = body<D.CreateCampaignInput>()
    check(b.text.trim() && !!b.albumId === !!b.albumVersion)
    const selected = b.albumId ? album(c, b.albumId, b.albumVersion) : undefined
    const old = p.postId
      ? found(d.posts.find((x) => x.id === p.postId))
      : p.campaignId
        ? found(d.campaigns.find((x) => x.id === p.campaignId))
        : null
    if (old) {
      match(old.version, version)
      check(!['published', 'completed'].includes(old.state), 'Создайте копию завершённой записи')
      history(d, 'revision', old)
      for (const j of d.jobs) if (j.objectId === old.id && j.state === 'scheduled') j.state = 'cancelled'
    }
    const x = {
      ...b,
      id: old?.id || id(),
      state: 'draft',
      version: (old?.version || 0) + 1,
      revision: (old?.revision || 0) + 1,
      scheduledAt: new Date(b.scheduledAt).toISOString(),
    }
    if (post) {
      const item = {
        ...x,
        albumId: b.albumId!,
        albumVersion: b.albumVersion!,
        albumName: selected!.name,
        fileIds: [...selected!.fileIds],
        history: old && 'history' in old ? old.history : [],
      }
      if (old) d.posts[d.posts.findIndex((r) => r.id === x.id)] = item
      else d.posts.push(item)
      return item
    }
    if (old) d.campaigns[d.campaigns.findIndex((r) => r.id === x.id)] = x
    else d.campaigns.push(x)
    return x
  }
  if (p.postId) {
    const x = found(d.posts.find((x) => x.id === p.postId)),
      b = body<D.ReviewPostInput>()
    match(x.version, version)
    check(x.revision === b.revision, 'Редакция устарела', 409)
    if (op === 'submitPost' || b.decision === 'approve')
      check(currentAlbum(d, x), 'Версия альбома изменилась. Обновите публикацию.', 409)
    if (op === 'submitPost') {
      check(x.scheduledAt > now(), 'Перенесите публикацию на будущее')
      check(['draft', 'returned', 'needsReview'].includes(x.state), 'Нельзя отправить на проверку')
      x.state = 'review'
      for (const m of c.members.filter((m) => m.granted && ['model', 'owner', 'manager'].includes(m.role)))
        notify(d, m.id, 'post', x.id, 'На согласовании')
    } else {
      check(x.state === 'review', 'Нет ожидающего согласования', 409)
      if (b.decision === 'return') {
        check(b.comment?.trim(), 'Укажите причину')
        x.state = 'returned'
      } else {
        check(x.scheduledAt > now(), 'Перенесите публикацию на будущее')
        x.state = network && !d.source[0].capabilities.includes('posts') ? 'approved' : 'scheduled'
        if (x.state === 'scheduled')
          d.jobs.push({
            id: id(),
            kind: 'post',
            objectId: x.id,
            userId: u.id,
            scheduledAt: x.scheduledAt,
            state: 'scheduled',
            revision: x.revision,
          })
      }
      x.feedback = b.comment
    }
    x.version++
    ;(x.history ??= []).push(now() + ' · v' + x.revision + ' · ' + x.state + ' ' + (x.feedback || ''))
    history(d, 'review', { actor: u.id, post: x })
    return x
  }
  if (p.campaignId) {
    const x = found(d.campaigns.find((x) => x.id === p.campaignId))
    match(x.version, version)
    if (op === 'cancelCampaign') {
      check(['scheduled', 'draft', 'needsReview'].includes(x.state), 'Рассылка уже завершена', 409)
      for (const j of d.jobs) if (j.objectId === x.id && j.state === 'scheduled') j.state = 'cancelled'
      x.state = 'cancelled'
      x.version++
      return x
    }
    check(x.state === 'draft', 'Нужен черновик', 409)
    if (x.albumId) album(c, x.albumId, x.albumVersion)
    if (op === 'previewCampaign') {
      const { ids, ...totals } = audience(d, x),
        r = { ...totals, previewId: id(), version }
      d.audiences.push({ ...r, userId: u.id, ids, campaignId: x.id })
      return r
    }
    const r = found(
      d.audiences.find(
        (t) =>
          t.previewId === body<D.ScheduleCampaignInput>().previewId &&
          t.userId === u.id &&
          t.campaignId === x.id,
      ),
    )
    match(r.version, version)
    check(x.scheduledAt > now() && r.ids.length, 'Проверьте время и получателей')
    d.jobs.push({
      id: id(),
      kind: 'campaign',
      objectId: x.id,
      userId: u.id,
      scheduledAt: x.scheduledAt,
      state: 'scheduled',
      revision: x.revision,
      ids: r.ids,
    })
    x.state = 'scheduled'
    x.version++
    x.eligible = r.eligible
    x.excluded = r.excluded
    x.reasons = r.reasons
    return x
  }
}
async function due(a: string, org: string) {
  await transaction(
    async (db) => {
      const d = await load(db, a),
        before = snapshot(d)
      const users = (
        await db.query(
          "select p.id,p.role,p.denied from people p join grants g on g.org_id=p.org_id and g.user_id=p.id join accounts a on a.org_id=g.org_id and a.id=g.account_id where g.enabled and g.org_id=active_org() and g.account_id=$1 and p.active and not a.archived and a.channel in ('training','demo')",
          [a],
        )
      ).rows
      const grants = users.map((r) => r.id)
      for (const rule of d.rules)
        if (
          rule.enabled &&
          !users.some(
            (u) =>
              u.id === rule.userId &&
              !u.denied.includes('createRule') &&
              ['owner', 'manager'].includes(u.role),
          )
        ) {
          rule.enabled = false
          rule.version++
        }
      for (const j of d.jobs.filter((j) => j.state === 'scheduled' && j.scheduledAt <= now())) {
        const x = found([...d.posts, ...d.campaigns].find((x) => x.id === j.objectId))
        if (x.revision !== j.revision || x.state !== 'scheduled') {
          j.state = 'cancelled'
          continue
        }
        if (
          !users.some(
            (u) =>
              u.id === j.userId &&
              !u.denied.includes(j.kind === 'post' ? 'reviewPost' : 'scheduleCampaign') &&
              (j.kind === 'post' ? ['owner', 'manager', 'model'] : ['owner', 'manager', 'content']).includes(
                u.role,
              ),
          ) ||
          (!('segment' in x) && !currentAlbum(d, x)) ||
          (x.albumId && !d.albums.some((m) => m.id === x.albumId && m.version === x.albumVersion))
        )
          x.state = 'needsReview'
        else if ('segment' in x) {
          const current = new Set(audience(d, x).ids),
            ids = j.ids!.filter((i) => current.has(i))
          x.executed = ids.length
          x.skipped = j.ids!.length - ids.length
          x.state = 'completed'
          for (const uid of ids) d.effects.push({ id: j.id + ':' + uid, at: now() })
        } else {
          x.state = 'published'
          d.effects.push({ id: j.id, at: now() })
        }
        x.version++
        j.state = 'done'
        record(d, x.id, x.revision, x.state, network ? 'training' : 'demo')
        await event(
          db,
          a,
          'worker',
          x.state,
          x.id,
          id(),
          users
            .filter((u) => u.role !== 'operator' && (j.kind === 'post' || u.role !== 'model'))
            .map((u) => u.id),
        )
      }
      if (d.rules.some((r) => r.trigger === 'waiting15m' && r.enabled)) {
        for (const ch of d.chats) {
          const rows = entries(d, ch),
            last = rows.at(-1)!
          if (last.direction !== 'in') continue
          const first = rows[rows.findLastIndex((r) => r.direction === 'out') + 1]
          if (Date.parse(now()) - Date.parse(first.receivedAt || first.at) >= 900000)
            trigger(d, 'waiting15m', ch.fanId, last.id)
        }
      }
      if (await save(db, a, d, before, 'worker')) await event(db, a, 'worker', 'refresh', a, id(), grants)
    },
    true,
    undefined,
    false,
    org,
  )
}
export async function planTick() {
  const rows = await pool.query(
    `select distinct org_id,account_id from documents where (kind='jobs' and payload->>'state'='scheduled' and payload->>'scheduledAt'<=$1) or (kind='rules' and payload->>'trigger'='waiting15m' and payload->>'enabled'='true')`,
    [now()],
  )
  await Promise.all(rows.rows.map((r) => due(r.account_id, r.org_id)))
}
