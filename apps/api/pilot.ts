import type { FastifyRequest, FastifyReply } from 'fastify'
import { transaction, id, hash, type Tx } from '../../db/connection.ts'
import { origin, mode, network } from '../../db/runtime.ts'
import { allow, check, found, Problem } from './context.ts'
import {
  audit,
  cookie,
  setCookie,
  issue,
  invite,
  field,
  session,
  password,
  verify,
  challenge,
  factor,
  deliver,
  limit,
  email,
  recovery,
  type Session,
  type Letter,
} from './access.ts'
import { directory, manage, membership, bind } from './organizations.ts'

type Body = Record<string, unknown>
async function complete(db: Tx, reply: FastifyReply, token: string, uid: string, org: string | null) {
  const login = found((await db.query('select * from logins where id=$1', [uid])).rows[0])
  if (login.factor) return challenge(db, uid, org, false)
  const m = org
    ? (
        await db.query(
          'select p.role,o.require_mfa from people p join organizations o using(org_id) where p.id=$1 and p.org_id=$2 and p.active',
          [uid, org],
        )
      ).rows[0]
    : null
  if (login.bootstrap || ['owner', 'manager'].includes(m?.role) || m?.require_mfa)
    return challenge(db, uid, org, true)
  return issue(db, reply, token, uid, org, false)
}
async function auth(
  db: Tx,
  reply: FastifyReply,
  token: string,
  b: Body,
  op: string,
  send: (m: Letter) => void,
  record: (u: string, o: string | null) => void,
) {
  if (op === 'redeem' || op === 'reset') {
    const digest = hash(field(b.token))
    const hint = (await db.query('select org_id from invitations where token=$1', [digest])).rows[0]
    if (hint?.org_id) await bind(db, hint.org_id)
    const r = (
      await db.query(
        'select * from invitations where token=$1 and revoked is null and redeemed is null and expires>now() for update',
        [digest],
      )
    ).rows[0]
    check(
      r && r.email === email(b.email) && (op === 'reset') === (r.purpose === 'reset'),
      'Ссылка недоступна или срок истёк',
      409,
    )
    let login = (await db.query('select * from logins where email=$1 for update', [r.email])).rows[0]
    if (op === 'reset') {
      check(login)
      await db.query('update logins set password_hash=$2 where id=$1', [login.id, await password(b.password)])
      await db.query('delete from login_sessions where user_id=$1', [login.id])
      await db.query('delete from challenges where user_id=$1', [login.id])
      await db.query('update invitations set redeemed=now() where id=$1', [r.id])
      record(login.id, null)
      return { reset: true }
    }
    if (login) await verify(b.password, login.password_hash)
    else
      login = (
        await db.query(
          'insert into logins(id,email,name,password_hash,bootstrap) values($1,$2,$3,$4,$5) returning *',
          [id(), r.email, field(b.name, 70), await password(b.password), r.purpose === 'founder'],
        )
      ).rows[0]
    if (r.purpose === 'invite') {
      allow(
        (
          await db.query(
            "select 1 from people where id=$1 and org_id=active_org() and role='owner' and active",
            [r.issuer],
          )
        ).rowCount,
      )
      await membership(db, r.org_id, login.id, login.name, r.role, r.accounts, r.denied, r.rate)
    }
    await db.query('update invitations set redeemed=now() where id=$1', [r.id])
    record(login.id, r.org_id)
    return complete(db, reply, token, login.id, r.org_id)
  }
  if (op === 'login' || op === 'forgot') {
    const address = email(b.email)
    const login = (await db.query('select * from logins where email=$1 for update', [address])).rows[0]
    if (op === 'forgot') {
      if (login) send(await invite(db, 'reset', address))
      return { ok: true }
    }
    await verify(b.password, login?.password_hash)
    const org = (await directory(db, login.id))[0]?.id || null
    record(login.id, org)
    return complete(db, reply, token, login.id, org)
  }
  if (op === 'factor') {
    const c = found(
      (
        await db.query('select * from challenges where token=$1 and expires>now() for update', [
          hash(field(b.challenge)),
        ])
      ).rows[0],
    )
    const user = found((await db.query('select * from logins where id=$1 for update', [c.user_id])).rows[0])
    if (c.session_id)
      allow(
        (
          await db.query(
            "select 1 from login_sessions where token=$1 and id=$2 and expires>now() and touched_at>now()-interval '30 minutes'",
            [hash(token), c.session_id],
          )
        ).rowCount,
      )
    if (c.org_id)
      allow(
        (await db.query('select 1 from people where org_id=$1 and id=$2 and active', [c.org_id, user.id]))
          .rowCount,
      )
    const enroll = !!c.pending_factor
    check(enroll === !user.factor)
    await factor(db, user.id, c.pending_factor || user.factor, field(b.code), enroll)
    await db.query('delete from challenges where user_id=$1', [user.id])
    const codes = enroll ? await recovery(db, user.id) : undefined
    if (enroll) await db.query('delete from login_sessions where user_id=$1', [user.id])
    record(user.id, c.org_id)
    return { ...(await issue(db, reply, token, user.id, c.org_id, true)), codes }
  }
}
export async function pilot(req: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'no-store')
  const request = id(),
    token = cookie(req),
    op = (req.params as { action: string }).action
  let uid: string | null = null,
    org: string | null = null,
    letter: Letter | undefined
  const send = (m: Letter) => {
    letter = m
  }
  try {
    allow(
      network &&
        req.headers.host === origin.host &&
        req.headers.origin === origin.origin &&
        req.headers['sec-fetch-site'] !== 'cross-site' &&
        req.headers['content-type']?.startsWith('application/json'),
    )
    const b = req.body as Body
    check(b && typeof b === 'object' && !Array.isArray(b) && /^[a-zA-Z]{2,28}$/.test(op))
    const external = ['redeem', 'login', 'factor', 'forgot', 'reset'].includes(op)
    if (external) {
      await limit(op + '-address-' + req.ip, 100)
      await limit(
        op +
          '-' +
          String(b.email || b.challenge || b.token)
            .trim()
            .toLowerCase(),
        op === 'forgot' ? 4 : 12,
      )
    }
    const result = await transaction(
      async (db) => {
        if (external)
          return auth(db, reply, token, b, op, send, (u, o) => {
            uid = u
            org = o
          })
        const s: Session = await session(db, token)
        uid = s.id
        org = s.org
        if (!['profile', 'directory', 'logout'].includes(op)) allow((b.org ?? null) === org)
        if (op === 'logout') {
          await db.query('delete from login_sessions where token=$1', [hash(token)])
          setCookie(reply, '')
          return { ok: true }
        }
        const devices = async () =>
          (
            await db.query(
              "select id,created_at,touched_at,expires,id=$2 current from login_sessions where user_id=$1 and expires>now() and touched_at>now()-interval '30 minutes' order by created_at desc",
              [s.id, s.device],
            )
          ).rows
        if (op === 'profile')
          return {
            name: s.name,
            email: s.email,
            mfa: s.mfa,
            org: s.org,
            role: s.role,
            founder: s.founder,
            agency: s.agency,
            recent: s.recent,
            devices: await devices(),
            organizations: await directory(db, s.id),
          }
        if (op === 'switch') {
          const key = field(b.id)
          allow((await directory(db, s.id)).some((x) => x.id === key))
          const target = found(
            (
              await db.query(
                'select p.role,o.require_mfa from people p join organizations o using(org_id) where p.id=$1 and p.org_id=$2 and p.active',
                [s.id, key],
              )
            ).rows[0],
          )
          if (!s.mfa && (target.require_mfa || ['manager', 'owner'].includes(target.role)))
            return challenge(db, s.id, key, true, s.device)
          const r = await issue(db, reply, token, s.id, key, s.mfa)
          if (!s.recent)
            await db.query(
              "update login_sessions set confirmed_at=now()-interval '1 day' where user_id=$1 and org_id=$2",
              [s.id, key],
            )
          return r
        }
        if (op === 'disconnect') {
          const device = field(b.id)
          await db.query(
            "delete from login_sessions where user_id=$1 and (id=$2 or $2='all' or ($2='others' and id<>$3))",
            [s.id, device, s.device],
          )
          if (device === 'all' || s.device === device) setCookie(reply, '')
          return { ok: true }
        }
        if (op === 'profileName') {
          const name = field(b.name, 70)
          await db.query('update logins set name=$2 where id=$1', [s.id, name])
          await db.query('update people set name=$2 where id=$1', [s.id, name])
          return { ok: true }
        }
        if (['confirm', 'password', 'recovery', 'enroll'].includes(op)) {
          await limit('confirm-' + s.id)
          const u = found((await db.query('select * from logins where id=$1 for update', [s.id])).rows[0])
          await verify(b.password, u.password_hash)
          if (op === 'enroll') {
            allow(!u.factor)
            return challenge(db, s.id, s.org, true, s.device)
          }
          if (u.factor) await factor(db, s.id, u.factor, field(b.code))
          await db.query('update login_sessions set confirmed_at=now() where token=$1', [hash(token)])
          if (op === 'recovery') {
            allow(s.mfa)
            return { codes: await recovery(db, s.id) }
          }
          if (op === 'password') {
            await db.query('update logins set password_hash=$2 where id=$1', [s.id, await password(b.next)])
            await db.query('delete from login_sessions where user_id=$1', [s.id])
            await db.query('delete from challenges where user_id=$1', [s.id])
            await db.query(
              "update invitations set revoked=now() where email=$1 and purpose='reset' and redeemed is null",
              [s.email],
            )
            return issue(db, reply, token, s.id, s.org, s.mfa)
          }
          return { ok: true }
        }
        const response = await manage(db, s, op, b, send)
        if (op === 'createOrg' && 'org' in response) {
          org = String(response.org)
          return issue(db, reply, token, s.id, org, s.mfa)
        }
        return response
      },
      true,
      undefined,
      external,
      external ? undefined : { token },
    )
    let delivery: string | undefined
    if (letter && op === 'forgot') void deliver(letter).catch(() => {})
    else if (letter) delivery = await deliver(letter)
    if (!['profile', 'directory', 'team', 'securityAudit'].includes(op))
      await audit(uid, org, op, 'ok', request)
    return { requestId: request, data: delivery ? { ...result, delivery } : result }
  } catch (e) {
    if (/^[a-zA-Z]{2,28}$/.test(op)) await audit(uid, org, op, 'denied', request).catch(() => {})
    const status = e instanceof Problem ? e.status : (e as { code: string }).code === '23505' ? 409 : 503
    if (status === 503) console.error('pilot', request, (e as { code?: string }).code || 'error')
    reply.code(status)
    return {
      requestId: request,
      message:
        e instanceof Problem ? e.message : status === 409 ? 'Запись уже существует' : 'Операция недоступна',
    }
  }
}
export const environment = () => ({ data: { mode } })
