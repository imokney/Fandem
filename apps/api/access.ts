import { argon2, randomBytes, createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto'
import { TOTP, Secret } from 'otpauth'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createTransport } from 'nodemailer'
import { hash, id, pool, env, type Tx } from '../../db/connection.ts'
import { origin, mode, cookieName } from '../../db/runtime.ts'
import { check } from './context.ts'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { DemoIdentity } from '../../packages/contracts/types.ts'

export const secret = () => randomBytes(32).toString('hex')
export const cookie = (req: FastifyRequest) =>
  req.headers.cookie
    ?.split(/;\s*/)
    .find((x) => x.startsWith(cookieName + '='))
    ?.split('=')[1] || ''
export const setCookie = (reply: FastifyReply, value: string) =>
  reply.header(
    'set-cookie',
    cookieName + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + (value ? 43200 : 0),
  )
export const field = (s: unknown, n = 120) => {
  check(
    typeof s === 'string' && s.trim().length > 0 && s.length <= n && !/[\r\n\0]/.test(s),
    'Проверьте заполнение полей',
  )
  return s.trim()
}
export const email = (s: unknown) => {
  const v = field(s, 254).toLowerCase()
  check(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v), 'Проверьте адрес')
  return v
}
export function password(input: unknown, salt = randomBytes(16).toString('hex')) {
  check(
    typeof input === 'string' && input.length >= 12 && input.length <= 256,
    'Пароль должен содержать от 12 до 256 символов',
  )
  return new Promise<string>((resolve, reject) =>
    argon2(
      'argon2id',
      {
        message: input,
        nonce: Buffer.from(salt, 'hex'),
        parallelism: 1,
        passes: 3,
        memory: 32768,
        tagLength: 32,
      },
      (err, buf) => (err ? reject(err) : resolve(salt + ':' + buf.toString('hex'))),
    ),
  )
}
export async function verify(input: unknown, expected?: string) {
  const actual = await password(input, expected?.split(':')[0])
  check(expected && timingSafeEqual(Buffer.from(actual), Buffer.from(expected)), 'Неверные данные входа', 401)
}
function seal(value: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', Buffer.from(env.MFA_KEY!, 'hex'), iv)
  return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString(
    'base64',
  )
}
function open(value: string) {
  const bytes = Buffer.from(value, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(env.MFA_KEY!, 'hex'), bytes.subarray(0, 12))
  decipher.setAuthTag(bytes.subarray(-16))
  return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString()
}
export async function recovery(db: Tx, user: string) {
  const codes = Array.from({ length: 8 }, () => randomBytes(10).toString('hex'))
  await db.query('update logins set recovery=$2 where id=$1', [user, codes.map(hash)])
  return codes
}
export async function factor(db: Tx, user: string, key: string, code: string, enrolling = false) {
  const totp = new TOTP({ secret: Secret.fromBase32(open(key)) })
  const delta = totp.validate({ token: code, window: 1 })
  const result =
    delta === null
      ? !enrolling &&
        (await db.query(
          'update logins set recovery=array_remove(recovery,$2) where id=$1 and $2=any(recovery)',
          [user, hash(code)],
        ))
      : await db.query(
          'update logins set factor=$2,last_step=$3 where id=$1 and (last_step is null or last_step<$3)',
          [user, key, Math.floor(Date.now() / 30000) + delta],
        )
  check(result && result.rowCount === 1, 'Код неверен или уже использован', 401)
}
export async function challenge(db: Tx, user: string, org: string | null, enroll: boolean, device?: string) {
  const token = secret(),
    key = enroll ? new Secret({ size: 20 }).base32 : undefined
  await db.query('delete from challenges where expires<=now() or user_id=$1', [user])
  await db.query("insert into challenges values($1,$2,$3,now()+interval '5 minutes',$4,$5)", [
    hash(token),
    user,
    key ? seal(key) : null,
    org,
    device,
  ])
  return { challenge: token, setup: key }
}
export async function issue(
  db: Tx,
  reply: FastifyReply,
  old: string,
  user: string,
  org: string | null,
  mfa: boolean,
) {
  const token = secret()
  await db.query('delete from login_sessions where token=$1 or expires<=now()', [hash(old)])
  await db.query(
    "insert into login_sessions(token,id,user_id,org_id,mfa,expires) values($1,$2,$3,$4,$5,now()+interval '12 hours')",
    [hash(token), id(), user, org, mfa],
  )
  setCookie(reply, token)
  return { signedIn: true }
}
export type Session = DemoIdentity & {
  org: string | null
  denied: string[]
  agency: string
  device: string
  mfa: boolean
  recent: boolean
  email: string
  founder: boolean
}
export async function session(db: Tx, token: string, lock = false) {
  const s = (
    await db.query<Session>(
      `select u.id,u.email,u.name,u.bootstrap founder,p.role,p.denied,s.org_id org,o.name agency,s.id device,s.mfa,s.confirmed_at>now()-interval '10 minutes' recent
 from login_sessions s join logins u on u.id=s.user_id left join people p on p.org_id=s.org_id and p.id=u.id and p.active
 left join organizations o on o.org_id=s.org_id
 where s.token=$1 and s.expires>now() and s.touched_at>now()-interval '30 minutes'
 and (s.org_id is null or (s.org_id=active_org() and p.id is not null))
 and (s.mfa or (u.factor is null and not u.bootstrap and coalesce(p.role,'operator') not in ('owner','manager') and not coalesce(o.require_mfa,false)))` +
        (lock ? ' for share of s' : ''),
      [hash(token)],
    )
  ).rows[0]
  check(s, 'Войдите снова', 401)
  return s
}
export async function limit(bucket: string, max = 12) {
  const r = await pool.query(
    `insert into attempts(bucket) values($1)
 on conflict(bucket) do update set hits=case when attempts.started<now()-interval '10 minutes' then 1 else attempts.hits+1 end,
 started=case when attempts.started<now()-interval '10 minutes' then now() else attempts.started end returning hits`,
    [hash(bucket)],
  )
  check(r.rows[0].hits <= max, 'Слишком много попыток. Попробуйте позже', 429)
}
export async function audit(
  actor: string | null,
  org: string | null,
  action: string,
  result: string,
  request: string,
  reason?: string,
) {
  await pool.query(
    'insert into identity_audit(actor,org_id,action,outcome,request_id,reason) values($1,$2,$3,$4,$5,$6)',
    [actor, org, action, result, request, reason],
  )
}
export type Letter = { id: string; email: string; token: string; purpose: string }
export async function deliver(letter: Letter) {
  const reset = letter.purpose === 'reset'
  const url = origin.origin + (reset ? '/reset' : '/invite') + '#' + letter.token
  const mail = {
    to: letter.email,
    subject: reset ? 'Fandem · восстановление доступа' : 'Fandem · подтверждение адреса',
    text:
      (reset ? 'Установите новый пароль' : 'Подтвердите адрес и войдите в Fandem') +
      ' по одноразовой ссылке.\n' +
      url +
      '\nЕсли вы не ожидали это письмо, проигнорируйте его.',
  }
  let state = 'failed'
  try {
    if (mode === 'staging') {
      await mkdir(env.MAIL_DIR!, { recursive: true, mode: 0o700 })
      await writeFile(join(env.MAIL_DIR!, letter.id + '.json'), JSON.stringify(mail), {
        flag: 'wx',
        mode: 0o600,
      })
      state = 'captured'
    } else if (
      mode === 'production' &&
      env.SMTP_ENABLED === 'true' &&
      env.SMTP_HOST &&
      env.SMTP_USER &&
      env.SMTP_PASS &&
      env.SMTP_FROM
    ) {
      const smtp = createTransport({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT || 465),
        secure: true,
        connectionTimeout: 5000,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      })
      await smtp.sendMail({ ...mail, from: env.SMTP_FROM })
      state = 'sent'
    }
  } catch {
    state = 'failed'
  }
  await pool.query('update invitations set delivery=$2 where id=$1', [letter.id, state])
  await pool.query(
    "insert into identity_audit(org_id,actor,action,outcome,request_id) select org_id,issuer,'delivery',$2,id from invitations where id=$1",
    [letter.id, state],
  )
  return state
}
export async function invite(
  db: Tx,
  purpose: 'invite' | 'founder' | 'reset',
  address: string,
  org?: string,
  issuer?: string,
  role?: string,
  accounts: string[] = [],
  denied: string[] = [],
  rate = 0,
): Promise<Letter> {
  const token = secret(),
    key = id()
  await db.query(
    'update invitations set revoked=now() where purpose=$1 and org_id is not distinct from $2 and email=$3 and revoked is null and redeemed is null',
    [purpose, org, address],
  )
  await db.query(
    "insert into invitations(id,token,email,purpose,org_id,issuer,role,accounts,denied,rate,expires) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()+$11*interval '1 minute')",
    [
      key,
      hash(token),
      address,
      purpose,
      org,
      issuer,
      role,
      accounts,
      denied,
      rate,
      purpose === 'reset' ? 20 : 1440,
    ],
  )
  return { id: key, email: address, purpose, token }
}
