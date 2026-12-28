import spec from '../../packages/contracts/openapi.json' with { type: 'json' }
import { capabilities } from '../../packages/domain/provider.ts'
import { trainingFact } from './ledger.ts'
import type { Tx } from '../../db/connection.ts'
import { id, now } from '../../db/connection.ts'
import { mode } from '../../db/runtime.ts'
import { load, empty, save, snapshot } from '../../db/store.ts'
import { preset, type Role } from '../../packages/contracts/index.ts'
import { active, allow, check, event, found } from './context.ts'
import { end } from './work.ts'
import { field, invite, email, type Session, type Letter } from './access.ts'
import { accounts } from './identity.ts'

export const restrictions = [
  'send',
  'transfer',
  'upload',
  'createAlbum',
  'editAlbum',
  'submitPost',
  'reviewPost',
  'scheduleCampaign',
  'fansCsv',
  'createTask',
  'editFan',
  'confirmOffer',
  'previewCsv',
  'commitCsv',
  'ledgerCsv',
  'allocate',
  'setRate',
  'saveDraft',
  'createRule',
  'editRule',
  'editPost',
  'createPost',
  'createCampaign',
  'editCampaign',
  'release',
  'claim',
  'editTask',
  'saveNote',
  'scheduleShift',
  'startShift',
  'auditCsv',
]
type Input = Record<string, unknown>
const array = (v: unknown) => {
  check(Array.isArray(v) && v.length <= 200 && v.every((s) => typeof s === 'string'))
  return [...new Set<string>(v)]
}
export async function bind(db: Tx, org: string) {
  await db.query("select set_config('fandem.org',$1,true)", [org])
  await db.query('select pg_advisory_xact_lock(hashtextextended($1,41001))', [org])
}
export async function membership(
  db: Tx,
  org: string,
  user: string,
  name: string,
  role: Role,
  models: string[],
  denied: string[],
  bps: number,
) {
  await db.query('insert into people(org_id,id,role,name,prefs,denied) values($1,$2,$3,$4,$5,$6)', [
    org,
    user,
    role,
    name,
    preset(role),
    denied,
  ])
  const actual = await db.query('select id from accounts where org_id=$1 and not archived order by id', [org])
  check(
    models.every((a) => actual.rows.some((x) => x.id === a)),
    'Состав аккаунтов изменился',
    409,
  )
  for (const { id: a } of actual.rows) {
    const enabled = role === 'owner' || models.includes(a)
    await db.query('insert into grants(org_id,account_id,user_id,enabled) values($1,$2,$3,$4)', [
      org,
      a,
      user,
      enabled,
    ])
    if (enabled) {
      const d = empty()
      d.rates.push({ userId: user, startsAt: now(), bps, version: 1 })
      await save(db, a, d, new Map(), user)
    }
  }
}
export async function directory(db: Tx, user: string) {
  return (
    await db.query(
      'select o.org_id as id,o.name,o.timezone,p.role from organizations o join people p using(org_id) where p.id=$1 and p.active order by o.name',
      [user],
    )
  ).rows
}
async function createCard(db: Tx, s: Session, b: Input) {
  const channel = field(b.channel)
  check(
    ['none', 'csv'].includes(channel) || (channel === 'training' && mode === 'staging'),
    'Нет разрешённого канала',
  )
  const org = s.org!,
    a =
      'model-' +
      (1 + Number((await db.query('select count(*) n from accounts where org_id=$1', [org])).rows[0].n))
  await db.query(
    'insert into accounts(org_id,id,name,timezone,channel) select org_id,$2,$3,timezone,$4 from organizations where org_id=$1',
    [org, a, field(b.name, 70), channel],
  )
  await db.query(
    "insert into grants(org_id,account_id,user_id,enabled) select org_id,$2,id,active and role='owner' from people where org_id=$1",
    [org, a],
  )
  const d = empty(),
    training = channel === 'training'
  d.source.push({
    accountId: a,
    state: training ? 'online' : 'offline',
    lastSeq: 0,
    capabilities: capabilities(channel),
    unknownCount: 0,
    calls: 0,
  })
  if (training) {
    d.source[0].lastSyncAt = now()
    for (const name of [
      'Алекс',
      'Дана',
      'Даниэль',
      'Нина',
      'Лео',
      'Крис',
      'Макс',
      'Эми',
      'Алексей',
      'Джеймс',
      'Маша',
      'Оливер',
    ]) {
      const seq = ++d.source[0].lastSeq,
        chatId = 'c' + String(seq).padStart(2, '0'),
        fanId = 'f' + String(seq).padStart(2, '0')
      d.chats.push({ chatId, fanId, assignmentVersion: 1, reads: {}, handovers: [] })
      d.fans.push({
        id: fanId,
        chatId,
        displayName: name,
        source: 'Учебный канал',
        syncedAt: now(),
        months: 0,
        active: true,
        version: 1,
        tags: [],
        vip: false,
        note: { text: '', version: 1 },
        fileIds: [],
      })
      d.messages.push({
        id: 'start-' + seq,
        seq,
        chatId,
        kind: 'message',
        at: now(),
        receivedAt: now(),
        direction: 'in',
        text: ['Привет! Что нового?', 'Можно посмотреть подборку?', 'Спасибо за ответ!'][seq % 3],
      })
    }
  }
  await save(db, a, d, new Map(), s.id)
  await event(db, a, s.id, 'createAccount', a, id())
  return { id: a }
}
async function stopAccess(db: Tx, a: string, target: string, s: Session, reason: string) {
  const d = await load(db, a, false),
    prev = snapshot(d),
    shift = active(d, target)
  if (shift) end({ d, u: s }, shift)
  for (const t of d.tasks)
    if (t.userId === target && !t.done) {
      t.needsAssignment = true
      t.version++
    }
  for (const j of d.jobs)
    if (j.userId === target && j.state === 'scheduled') {
      j.state = 'review'
      const item = [...d.posts, ...d.campaigns].find((x) => x.id === j.objectId)
      if (item) {
        item.state = 'needsReview'
        item.version++
      }
    }
  for (const r of d.rules)
    if (r.userId === target) {
      r.enabled = false
      r.version++
    }
  for (const cmd of d.commands)
    if (cmd.userId === target && cmd.state === 'queued') {
      cmd.state = 'blocked'
      cmd.version++
    }
  await save(db, a, d, prev, s.id)
  // The grant version changes in this transaction. Retain consumed keys for every account.
  await event(db, a, s.id, 'access.revoked', target, id(), [s.id, target])
  if (shift) {
    // Colleagues need to refetch the queue, not the identity or reason for the change.
    const audience = await db.query<{ user_id: string }>(
      `
      select g.user_id from grants g join people p on p.org_id=g.org_id and p.id=g.user_id
      where g.org_id=active_org() and g.account_id=$1 and g.enabled and g.user_id<>$2 and p.active
        and (p.role in ('owner','manager') or (p.role='operator' and g.user_id=any($3::text[])))`,
      [a, target, d.shifts.filter((x) => x.state === 'open').map((x) => x.userId)],
    )
    if (audience.rowCount)
      await event(
        db,
        a,
        s.id,
        'queue.changed',
        a,
        id(),
        audience.rows.map((x) => x.user_id),
      )
  }
  await db.query(
    "insert into identity_audit(org_id,actor,action,outcome,request_id,reason) values(active_org(),$1,'access.revoked','ok',$2,$3)",
    [s.id, id(), reason],
  )
}
export async function manage(db: Tx, s: Session, op: string, b: Input, send: (m: Letter) => void) {
  const org = s.org
  if (op === 'directory') return directory(db, s.id)
  if (op === 'createOrg') {
    allow(s.mfa && s.recent && (s.founder || s.role === 'owner'))
    const key = id(),
      zone = field(b.timezone)
    check(zone === 'UTC' || Intl.supportedValuesOf('timeZone').includes(zone), 'Неверный часовой пояс')
    await db.query('insert into organizations(org_id,name,dataset,timezone) values($1,$2,$3,$4)', [
      key,
      field(b.name, 70),
      mode,
      zone,
    ])
    await bind(db, key)
    await membership(db, key, s.id, s.name, 'owner', [], [], 0)
    return { org: key }
  }
  allow(s.role === 'owner')
  check(org)
  const models = await accounts(db, s.id)
  if (op === 'team') {
    const people = (
      await db.query(`select p.id,p.role,p.name,p.active,p.denied,l.email,
    array(select account_id from grants where org_id=p.org_id and user_id=p.id and enabled order by account_id) accounts,
    (select count(*)::int from documents d where d.org_id=p.org_id and d.kind='chats' and d.payload->>'shiftId' in(select id from documents where org_id=p.org_id and account_id=d.account_id and kind='shifts' and payload->>'userId'=p.id and payload->>'state'='open')) chats
    from people p join logins l on l.id=p.id where p.org_id=active_org() order by p.name`)
    ).rows
    const invites = (
      await db.query(
        `select id,email,role,accounts,delivery,expires,case when revoked is not null then 'Отозвано' when redeemed is not null then 'Принято' when expires<=now() then 'Истекло' else 'Ожидает' end state from invitations where org_id=active_org() order by created_at desc`,
      )
    ).rows
    const rates = (
      await db.query(
        "select account_id account,payload from documents where org_id=active_org() and kind='rates' order by payload->>'startsAt' desc",
      )
    ).rows
    const mfa = (await db.query('select require_mfa from organizations where org_id=active_org()')).rows[0]
      .require_mfa
    const roleActions = Object.fromEntries(
      ['owner', 'manager', 'operator', 'model', 'content'].map((role) => [
        role,
        Object.values(spec.paths)
          .flatMap((route) => Object.values(route))
          .filter((op) => restrictions.includes(op.operationId) && op['x-roles'].includes(role))
          .map((op) => op.operationId),
      ]),
    )
    return { people, invites, rates, restrictions, roleActions, mfa }
  }
  if (op === 'securityAudit')
    return (
      await db.query(
        'select at,actor,org_id,request_id,action,outcome,reason from identity_audit where org_id=active_org() order by id desc limit 200',
      )
    ).rows
  check(s.recent, 'Подтвердите пароль в личных настройках', 403)
  if (op === 'trainingSale' || op === 'trainingRefund' || op === 'manualSale' || op === 'manualRefund') {
    const account = found(models.find((m) => m.id === b.id))
    const training = op.startsWith('training')
    allow(training ? account.channel === 'training' && mode === 'staging' : account.channel !== 'training')
    return trainingFact(db, s, account.id, b, op.endsWith('Refund'), training)
  }
  if (op === 'createAccount') return createCard(db, s, b)
  if (op === 'mfaPolicy') {
    check(typeof b.required === 'boolean')
    await db.query('update organizations set require_mfa=$1 where org_id=active_org()', [b.required])
    if (b.required) await db.query('delete from login_sessions where org_id=active_org() and not mfa')
    return { ok: true }
  }
  if (op === 'account') {
    const a = found(models.find((m) => m.id === b.id))
    if (b.archive === true) {
      check(models.length >= 1)
      for (const g of (
        await db.query('select user_id from grants where org_id=active_org() and account_id=$1 and enabled', [
          a.id,
        ])
      ).rows)
        await stopAccess(db, a.id, g.user_id, s, 'Архив аккаунта')
      await db.query(
        'update grants set enabled=false,version=version+1 where org_id=active_org() and account_id=$1',
        [a.id],
      )
      await db.query('update accounts set archived=true where org_id=active_org() and id=$1', [a.id])
    } else {
      const ch = b.disconnect === true ? 'disconnected' : a.channel
      await db.query('update accounts set name=$2,channel=$3 where org_id=active_org() and id=$1', [
        a.id,
        field(b.name),
        ch,
      ])
      if (ch === 'disconnected') {
        const d = await load(db, a.id, false),
          before = snapshot(d)
        d.source[0].state = 'offline'
        d.source[0].capabilities = []
        for (const cmd of d.commands)
          if (cmd.state === 'queued') {
            cmd.state = 'blocked'
            cmd.version++
          }
        for (const j of d.jobs)
          if (j.state === 'scheduled') {
            j.state = 'review'
            const x = [...d.posts, ...d.campaigns].find((x) => x.id === j.objectId)
            if (x) {
              x.state = 'needsReview'
              x.version++
            }
          }
        for (const r of d.rules)
          if (r.enabled) {
            r.enabled = false
            r.version++
          }
        await save(db, a.id, d, before, s.id)
      }
    }
    await event(db, a.id, s.id, op, a.id, id())
    return { ok: true }
  }
  if (op === 'cancelInvite' || op === 'resend') {
    const r = found(
      (
        await db.query(
          'update invitations set revoked=now() where id=$1 and org_id=active_org() and redeemed is null and revoked is null returning *',
          [field(b.id)],
        )
      ).rows[0],
    )
    if (op === 'resend')
      send(await invite(db, 'invite', r.email, org, s.id, r.role, r.accounts, r.denied, r.rate))
    return { ok: true }
  }
  if (op === 'invite' || op === 'member') {
    const role = field(b.role) as Role,
      assigned = array(b.accounts),
      denied = array(b.denied ?? [])
    check(
      ['owner', 'manager', 'operator', 'model', 'content'].includes(role) &&
        assigned.every((a) => models.some((m) => m.id === a)) &&
        denied.every((r) => restrictions.includes(r)),
    )
    if (role === 'model') check(assigned.length === 1, 'Модели нужен один аккаунт')
    if (role === 'owner') check(!denied.length)
    if (op === 'invite') {
      const address = email(b.email),
        bps = Number(b.bps ?? 0)
      check(Number.isSafeInteger(bps) && bps >= 0 && bps <= 10000)
      check(
        !(
          await db.query(
            'select 1 from people p join logins l on p.id=l.id where p.org_id=active_org() and l.email=$1',
            [address],
          )
        ).rowCount,
        'Сотрудник уже в команде',
        409,
      )
      send(await invite(db, 'invite', address, org, s.id, role, assigned, denied, bps))
      return { ok: true }
    }
    const target = field(b.id),
      reason = field(b.reason, 240)
    allow(target !== s.id)
    const prev = found(
      (await db.query('select * from people where org_id=active_org() and id=$1', [target])).rows[0],
    )
    check(typeof b.active === 'boolean')
    const changed = prev.role !== role || JSON.stringify(prev.denied) !== JSON.stringify(denied)
    for (const m of models) {
      const enabled = b.active && (role === 'owner' || assigned.includes(m.id))
      const row = (
        await db.query(
          'select enabled from grants where org_id=active_org() and user_id=$1 and account_id=$2',
          [target, m.id],
        )
      ).rows[0]
      if (row?.enabled && (!enabled || changed)) await stopAccess(db, m.id, target, s, reason)
      if (row?.enabled !== enabled || changed)
        await db.query(
          'update grants set enabled=$3,version=version+1,updated_at=now() where org_id=active_org() and user_id=$1 and account_id=$2',
          [target, m.id, enabled],
        )
    }
    if (changed || !b.active) {
      await db.query('delete from challenges where org_id=active_org() and user_id=$1', [target])
      await db.query(
        'update requests set result=null where org_id=active_org() and user_id=$1 and account_id is null',
        [target],
      )
      await db.query('delete from login_sessions where org_id=active_org() and user_id=$1', [target])
      await db.query(
        'update invitations set revoked=now() where org_id=active_org() and issuer=$1 and revoked is null and redeemed is null',
        [target],
      )
    }
    await db.query(
      'update people set active=$2,denied=$3,prefs=case when role<>$4 then $5 else prefs end,role=$4,version=version+1 where org_id=active_org() and id=$1',
      [target, b.active, denied, role, preset(role)],
    )
    return { ok: true }
  }
  check(false, 'Неизвестная команда', 404)
}
