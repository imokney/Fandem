import { network, mode } from '../../db/runtime.ts'
import { session, type Session } from './access.ts'
import { randomBytes } from 'node:crypto'
import { env, now, hash, id, type Tx } from '../../db/connection.ts'
import { preset, sections, ui } from '../../packages/contracts/index.ts'
import type * as D from '../../packages/contracts/types.ts'
import { allow, check, found, match, type Ctx } from './context.ts'
export const demo = () => env.APP_MODE === 'local' && env.DEMO_LOGIN === 'true'
export async function identity(db: Tx, token: string, lock = false) {
  if (network) return session(db, token, lock)
  const user = (
    await db.query<D.DemoIdentity>(
      'select p.id,p.role,p.name from sessions s join people p on p.org_id=s.org_id and p.id=s.user_id where token=$1 and expires>now()' +
        (lock ? ' for share of s' : ''),
      [hash(token)],
    )
  ).rows[0]
  check(user, 'Войдите в локальную CRM', 401, 'UNAUTHORIZED')
  return user
}
export async function login(db: Tx, profile: string, old: string) {
  allow(demo())
  const u = found(
    (
      await db.query<D.DemoIdentity>('select id,name,role from people where org_id=active_org() and id=$1', [
        profile,
      ])
    ).rows[0],
  )
  const token = randomBytes(32).toString('hex')
  await db.query('delete from sessions where token=$1 or expires<=now()', [hash(old)])
  await db.query("insert into sessions values($1,'fd',$2,now()+ $3 * interval '1 minute')", [
    hash(token),
    u.id,
    Number(env.SESSION_TTL_MINUTES || 480),
  ])
  return { token, u }
}
export async function accounts(db: Tx, user: string) {
  return (
    await db.query<D.Account>(
      'select a.id,a.name,a.timezone,a.channel from accounts a join grants g on g.org_id=a.org_id and g.account_id=a.id where a.org_id=active_org() and not a.archived and g.user_id=$1 and enabled order by a.id',
      [user],
    )
  ).rows
}
export async function viewer(db: Tx, u: D.DemoIdentity) {
  const list = await accounts(db, u.id)
  const s = u as Session
  const directory =
    network && s.org
      ? (
          await db.query(
            "select distinct p.id,p.name from people p join grants g on g.org_id=p.org_id and g.user_id=p.id where p.org_id=active_org() and g.enabled and g.account_id=any($1) and p.active and $2 in ('operator','owner','manager')",
            [list.map((x) => x.id), u.role],
          )
        ).rows
      : undefined
  return {
    id: u.id,
    name: u.name,
    role: u.role,
    agency: s.agency,
    organization: s.org,
    denied: s.denied,
    directory,
    accounts: list,
    permissions: u.role ? sections(u.role) : [],
    mode,
    serverTime: now(),
    activeShiftIds: (
      await db.query(
        "select id from documents where org_id=active_org() and account_id=any($1) and kind='shifts' and payload->>'userId'=$2 and payload->>'state'='open'",
        [list.map((a) => a.id), u.id],
      )
    ).rows.map((x) => x.id),
  }
}
function validate(config: D.Config, role: D.DemoIdentity['role']) {
  const ok = (xs: unknown[]) => new Set(xs).size === xs.length
  const allowed = sections(role)
  check(
    ui.accents.includes(config.accent.toLowerCase()) &&
      allowed.includes(config.start) &&
      ok(config.hidden) &&
      config.hidden.every((x) => allowed.includes(x) && !['home', 'settings'].includes(x)) &&
      ok(config.widgets) &&
      config.widgets.every((x) => preset(role, 2).widgets.includes(x)) &&
      ok(config.metrics) &&
      config.metrics.every((x) => x < 6),
    'Недоступная настройка для роли',
  )
  return config
}
export async function personal(c: Ctx) {
  const { db, op, u, body, p, version } = c
  const args = [u.id]
  switch (op) {
    case 'accounts':
      return accounts(db, u.id)
    case 'me':
      return viewer(db, u)
    case 'preferences':
    case 'savePreferences': {
      const current = (
        await db.query(
          'select prefs as config,version::int from people where org_id=active_org() and id=$1',
          args,
        )
      ).rows[0]
      if (op === 'preferences') return current
      match(current.version, version)
      return (
        await db.query(
          'update people set prefs=$2,version=version+1 where org_id=active_org() and id=$1 returning prefs as config,version::int',
          [u.id, validate(body(), u.role)],
        )
      ).rows[0]
    }
    case 'layouts':
      return (
        await db.query(
          'select id,name,version::int,config from layouts where org_id=active_org() and user_id=$1 order by name',
          args,
        )
      ).rows
    case 'createLayout': {
      const b = body<D.CreateLayoutInput>()
      check(b.name.trim())
      return (
        await db.query(
          'insert into layouts values(active_org(),$1,$2,$3,$4) returning id,name,version::int,config',
          [u.id, id(), b.name.trim(), validate(b.config, u.role)],
        )
      ).rows[0]
    }
    case 'removeLayout': {
      const key = [u.id, p.layoutId]
      match(
        found(
          (
            await db.query(
              'select version::int from layouts where org_id=active_org() and user_id=$1 and id=$2',
              key,
            )
          ).rows[0],
        ).version,
        version,
      )
      await db.query('delete from layouts where org_id=active_org() and user_id=$1 and id=$2', key)
      return { ok: true }
    }
    case 'notifications':
    case 'readNotification': {
      const rows = (
        await db.query<{ payload: D.Notice & { userId: string } }>(
          "select payload from documents d join grants g using(org_id,account_id) where d.org_id=active_org() and g.enabled and g.user_id=$1 and d.kind='notices' and d.payload->>'userId'=$1 order by d.created_at desc",
          args,
        )
      ).rows.map(({ payload: { userId: _user, ...n } }) => n)
      if (op === 'notifications') return rows
      const n = found(rows.find((n) => n.id === p.noticeId))
      match(n.version, version)
      n.read = true
      n.version++
      await db.query(
        "update documents set payload=$1 where org_id=active_org() and kind='notices' and id=$2 and account_id=$3",
        [{ ...n, userId: u.id }, n.id, n.accountId],
      )
      return n
    }
  }
}
