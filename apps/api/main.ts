import { collect, measure } from './telemetry.ts'
import 'reflect-metadata'
import { network, origin } from '../../db/runtime.ts'
import { cookie, audit, type Session } from './access.ts'
import { environment, pilot } from './pilot.ts'
import { capabilities } from '../../packages/domain/provider.ts'
import { Module, Injectable } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import type { FastifyRequest, FastifyReply, HTTPMethods } from 'fastify'
import multipart from '@fastify/multipart'
import serve from '@fastify/static'
import { Ajv2020 } from 'ajv/dist/2020.js'
import formats from 'ajv-formats'
import { storage } from '../../db/storage.ts'
import { resolve } from 'node:path'
import { env, transaction, hash, id, pool } from '../../db/connection.ts'
import { empty, load, loadDraft, save, snapshot } from '../../db/store.ts'
import { setup } from '../../db/setup.ts'
import { ui } from '../../packages/contracts/index.ts'
import spec from '../../packages/contracts/openapi.json' with { type: 'json' }
import type { Member } from '../../packages/contracts/types.ts'
import { accounts, demo, identity, login, personal, viewer } from './identity.ts'
import { Problem, allow, check, found, active, event, type Ctx, type Params } from './context.ts'
import { domain } from './domains.ts'
import { worker, heartbeat, checkSnapshot } from './source.ts'
import { stream } from './stream.ts'
const ajv = new Ajv2020({ strict: false })
formats(ajv)
type Operation = {
  operationId: string
  'x-roles': string[]
  parameters: { name: string }[]
  requestBody?: { content: Record<string, { schema: object }> }
}
const selection: Record<string, string[]> = {
  sourceStatus: ['source', 'jobs', 'commands'],
  members: ['tasks', 'shifts', 'chats', 'rates'],
  file: ['files'],
  upload: ['files'],
  albums: ['albums', 'favorites'],
  tasks: ['tasks', 'shifts'],
  templates: ['templates'],
  history: ['messages', 'chats', 'shifts'],
  chats: ['chats', 'shifts', 'messages', 'fans', 'commands'],
  shifts: ['shifts', 'chats', 'rates'],
  fans: ['fans', 'shifts'],
  ledger: [],
  ledgerCsv: [],
  statement: [],
  imports: ['imports'],
}
function page(data: unknown[], q: Params, key: string) {
  const limit = Number(q.limit || 30)
  check(Number.isInteger(limit) && limit > 0 && limit <= 100)
  const fp = hash(JSON.stringify([key, q.from, q.to, q.filter, q.actor, q.object]))
  let i = 0
  if (q.cursor) {
    const [s, h] = Buffer.from(q.cursor, 'base64url').toString().split(':')
    check(h === fp && /^\d+$/.test(s))
    i = Number(s)
  }
  return {
    data: data.slice(i, i + limit),
    nextCursor: data.length > i + limit ? Buffer.from(i + limit + ':' + fp).toString('base64url') : undefined,
  }
}
function normalize(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(normalize)
  if (x && typeof x === 'object')
    return Object.fromEntries(
      Object.entries(x)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, normalize(v)]),
    )
  if (typeof x === 'number') check(Number.isSafeInteger(x))
  return x
}
const chatOps = [
  'chats',
  'history',
  'draft',
  'saveDraft',
  'readChat',
  'send',
  'claim',
  'transfer',
  'release',
  'fans',
  'fan',
  'editFan',
  'saveNote',
  'previewOffer',
  'confirmOffer',
  'cancelOffer',
  'command',
  'reconcile',
]
class Gateway {
  handler(op: Operation) {
    const name = op.operationId,
      content = op.requestBody?.content
    const validate = ajv.compile({
      ...(content?.['application/json']?.schema || { type: 'object', additionalProperties: false }),
      components: spec.components,
    })
    return async (req: FastifyRequest, reply: FastifyReply) => {
      const requestId = id(),
        started = Date.now(),
        headers = req.headers
      const p = req.params as Params,
        q = req.query as Params,
        a = p.accountId as Ctx['a']
      const write = req.method !== 'GET',
        key = String(headers['idempotency-key'] || ''),
        version = Number(String(headers['if-match'] || '').replace(/^"(\d+)"$/, '$1'))
      const token = cookie(req)
      let principal: Session | undefined
      reply.header('cache-control', 'no-store').header('X-Content-Type-Options', 'nosniff')
      try {
        allow(
          headers.host === origin.host &&
            (!write || headers.origin === origin.origin) &&
            headers['sec-fetch-site'] !== 'cross-site',
        )
        if (name === 'ready') {
          await storage.ready()
          const res = await pool.query('select max(version) v from schema_migrations')
          check(Date.now() - heartbeat < 8000 && res.rows[0].v, 'Схема недоступна', 503)
          return {
            requestId,
            data: {
              status: 'ready',
              worker: 'online',
              media: 'ok',
              database: 'ok',
              migrations: String(res.rows[0].v),
            },
          }
        }
        if (name === 'demoProfiles') {
          allow(demo())
          return { requestId, data: (await pool.query('select id,name,role from people order by id')).rows }
        }
        if (write) check(key.length > 0 && key.length <= 128, 'Требуется ключ запроса', 400)
        if (op.parameters.some((x) => x.name === 'If-Match'))
          check(Number.isSafeInteger(version) && version > 0, 'Нужна версия записи', 428)
        if (name === 'ledgerCsv' && headers['x-fd-search']) {
          try {
            q.search = decodeURIComponent(String(headers['x-fd-search']))
          } catch {
            check(false, 'Некорректный фильтр', 400)
          }
        }
        let file: Buffer | undefined
        if (content?.['multipart/form-data']) {
          check(req.isMultipart(), 'Выберите файл', 415)
          for await (const part of req.parts()) {
            check(part.type === 'file' && part.fieldname === 'file' && !file)
            file = await part.toBuffer()
          }
          check(file?.length)
          check(file.length <= (name === 'previewCsv' ? 5 : 10) * 1024 * 1024, 'Файл слишком большой', 413)
        }
        const body = req.body ?? {}
        check(validate(body), 'Неверные поля ' + (validate.errors?.[0]?.instancePath || ''), 400)
        const fingerprint = hash(
          JSON.stringify([name, normalize(p), normalize(body), version, file && hash(file)]),
        )
        const personalDraft = name === 'draft' || name === 'saveDraft'
        const result = await transaction(
          async (db) => {
            if (name === 'demoLogin') {
              const { token: t, u } = await login(db, (body as { profileId: string }).profileId, token)
              reply.header(
                'set-cookie',
                'fd_session=' +
                  t +
                  '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
                  Number(env.SESSION_TTL_MINUTES || 480) * 60,
              )
              return viewer(db, u)
            }
            const u = await identity(db, token, personalDraft && write)
            if (network) {
              principal = u as Session
              if (name === 'me') return viewer(db, u)
              allow(principal.org && p.tenant === principal.org && !principal.denied.includes(name))
              allow(!['sourceControl', 'grant', 'logout'].includes(name))
              if (name === 'setRate') allow(principal.recent)
              if (a) {
                const model = found((await accounts(db, u.id)).find((x) => x.id === a))
                if (
                  [
                    'send',
                    'confirmOffer',
                    'previewOffer',
                    'reconcile',
                    'scheduleCampaign',
                    'createRule',
                    'editRule',
                    'testRule',
                    'startShift',
                  ].includes(name)
                )
                  allow(model.channel === 'training')
                if (['previewCsv', 'commitCsv'].includes(name))
                  allow(capabilities(model.channel!).includes('csv'))
              }
            }
            allow(op['x-roles'].includes(u.role))
            if (headers['x-fd-user']) allow(headers['x-fd-user'] === u.id)
            if (name === 'logout') {
              await db.query('delete from sessions where token=$1', [hash(token)])
              reply.header('set-cookie', 'fd_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0')
              return { ok: true }
            }
            if (personalDraft && write) {
              // A concurrent revoke, logout, transfer or shift close must
              // linearize on these rows before or after this private save.
              allow(
                (
                  await db.query(
                    'select 1 from grants where org_id=active_org() and account_id=$1 and user_id=$2 and enabled for share',
                    [a, u.id],
                  )
                ).rowCount,
              )
              await db.query(
                "select 1 from documents where org_id=active_org() and account_id=$1 and kind='chats' and id=$2 for share",
                [a, p.chatId],
              )
            } else if (a) allow((await accounts(db, u.id)).some((x) => x.id === a))
            if (name === 'events') return { streamUser: u.id }
            const lead = ['owner', 'manager'].includes(u.role)
            if (u.role === 'model' && ['overview', 'stats', 'statement'].includes(name))
              allow(
                !('x-fd-search' in headers) &&
                  Object.keys(q).every((k) => ['from', 'to', 'cursor', 'limit'].includes(k)),
              )
            for (const field of ['from', 'to'])
              if (q[field]) {
                check(Number.isFinite(Date.parse(q[field])))
                q[field] = new Date(q[field]).toISOString()
              }
            if (q.from && q.to) check(q.from < q.to)
            const d = personalDraft
              ? await loadDraft(db, a, u.id, p.chatId)
              : a
                ? await load(
                    db,
                    a,
                    ![
                      'file',
                      'upload',
                      'history',
                      'imports',
                      'sourceStatus',
                      'members',
                      'templates',
                      'tasks',
                      'albums',
                    ].includes(name),
                    selection[name],
                    name === 'history' ? p.chatId : undefined,
                  )
                : empty()
            if (u.role === 'operator' && chatOps.includes(name)) allow(active(d, u.id))
            if (write) {
              const prior = (
                await db.query(
                  'select fingerprint,result from requests where org_id=active_org() and user_id=$1 and key=$2',
                  [u.id, key],
                )
              ).rows[0]
              if (prior) {
                check(
                  prior.fingerprint === fingerprint,
                  'Ключ уже использован для другой команды',
                  409,
                  'IDEMPOTENCY_CONFLICT',
                )
                return prior.result
              }
            }
            const members =
              a && !personalDraft
                ? (
                    await db.query<Member>(
                      'select p.id,p.name,p.role,g.enabled granted,g.version::int as "grantVersion" from people p join grants g on g.user_id=p.id and p.org_id=g.org_id where p.org_id=active_org() and g.account_id=$1 order by p.id',
                      [a],
                    )
                  ).rows
                : []
            const ctx: Ctx = {
              db,
              u,
              d,
              lead,
              op: name,
              a,
              p,
              q,
              version,
              members,
              file,
              body: <T>() => body as T,
              requestId,
            }
            const before = write ? snapshot(d) : new Map()
            const r = found(a ? await domain(ctx) : await personal(ctx))
            if (name === 'draft' && q.submission) {
              const receipt = (
                await db.query(
                  `select r.result from requests r join documents d
                  on d.org_id=r.org_id and d.kind='commands' and d.id=r.result->>'commandId'
                  where r.org_id=active_org() and r.user_id=$1 and r.key=$2 and d.account_id=$3
                    and d.payload->>'chatId'=$4 and d.payload->>'userId'=$1`,
                  [u.id, q.submission, a, p.chatId],
                )
              ).rows[0]?.result
              if (receipt?.commandId && receipt.draftVersion) Object.assign(r, { receipt })
            }
            if (write) {
              await db.query('insert into requests values(active_org(),$1,$2,$3,$4)', [
                u.id,
                key,
                fingerprint,
                JSON.stringify(r),
              ])
              if (a) {
                await save(db, a, d, before, u.id)
                const obj =
                  ctx.object ||
                  Object.entries(p).find(([key]) => !['tenant', 'accountId'].includes(key))?.[1] ||
                  (r as { id?: string }).id ||
                  a
                const readers = /Post$/.test(name)
                  ? ['owner', 'manager', 'model', 'content']
                  : /Album$/.test(name)
                    ? ui.roles.map((r) => r.id)
                    : op['x-roles']
                const audience =
                  ctx.audience ||
                  members
                    .filter(
                      (x) =>
                        x.granted &&
                        readers.includes(x.role) &&
                        (x.role !== 'operator' || !chatOps.includes(name) || active(d, x.id)),
                    )
                    .map((x) => x.id)
                if (!personalDraft) await event(db, a, u.id, name, obj, requestId, audience)
              }
            }
            return r
          },
          write,
          personalDraft || name === 'send' || name === 'sourceControl'
            ? JSON.stringify([a, p.chatId ?? (body as { chatId?: string }).chatId])
            : undefined,
          personalDraft,
          network ? { token } : undefined,
        )
        if (network && principal) {
          if (!['events', 'sourceStatus', 'notifications', 'me'].includes(name))
            await pool.query(
              "update login_sessions set touched_at=now() where token=$1 and touched_at<now()-interval '1 minute'",
              [hash(token)],
            )
          if (['file', 'ledgerCsv', 'fansCsv', 'auditCsv'].includes(name))
            await audit(principal.id, principal.org, name, 'ok', requestId)
        }
        if (name === 'events')
          return stream(
            reply,
            token,
            a,
            result.streamUser,
            headers['last-event-id'] as string,
            principal?.org || 'fd',
          )
        if (Buffer.isBuffer(result)) {
          if (name === 'file')
            return reply
              .type(result[0] === 0xff ? 'image/jpeg' : result[0] === 137 ? 'image/png' : 'image/webp')
              .send(result)
          return reply
            .header('Content-Disposition', 'attachment; filename="' + name + '.csv"')
            .type('text/csv; charset=utf-8')
            .send(result)
        }
        if (name === 'history' && q.recent === '1' && Array.isArray(result)) {
          check(!(q.before && q.after))
          if (q.after) {
            const i = result.findIndex((x) => x.id === q.after)
            check(i >= 0, 'Обновите историю', 409)
            return { requestId, data: result.slice(i + 1, i + 51) }
          }
          const end = q.before ? result.findIndex((x) => x.id === q.before) : result.length
          check(end >= 0, 'Обновите историю', 409)
          return { requestId, data: result.slice(Math.max(0, end - 50), end) }
        }
        if (Array.isArray(result))
          return { requestId, ...page(result, q, req.url.split('?')[0] + hash(token)) }
        if (['send', 'reconcile'].includes(name)) reply.code(202)
        const v = result.version ?? result.assignmentVersion
        if (v) reply.header('ETag', '"' + v + '"')
        return { requestId, data: result, version: v }
      } catch (err) {
        const e = err as Problem & { statusCode?: number }
        const status = e.status || e.statusCode || (e.code === '23505' ? 409 : 503)
        if (network && principal)
          await audit(principal.id, principal.org, name, 'denied', requestId).catch(() => {})
        if (status >= 500) console.error(name, e.code || e.name, requestId)
        reply.code(status)
        return {
          requestId,
          code: e instanceof Problem ? e.code : 'ERROR',
          message:
            e instanceof Problem
              ? e.message
              : status === 409
                ? 'Запись уже существует'
                : 'Операция недоступна. Повторите позже.',
          currentVersion: e.currentVersion,
        }
      } finally {
        measure(Date.now() - started, reply.statusCode)
        if (env.LOG_LEVEL !== 'silent')
          console.log(JSON.stringify({ requestId, name, ms: Date.now() - started, status: reply.statusCode }))
      }
    }
  }
}
Injectable()(Gateway)
class AppModule {}
Module({ providers: [Gateway] })(AppModule)
await setup()
if (!network) await checkSnapshot()
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter({
    bodyLimit: 1024 * 1024,
    trustProxy: network && env.TRUSTED_PROXY ? env.TRUSTED_PROXY : false,
  }),
  { logger: false },
)
const server = app.getHttpAdapter().getInstance()
await server.register(multipart, { limits: { files: 1, fields: 0, fileSize: 10 * 1024 * 1024 } })
await server.register(serve, {
  root: resolve(env.WEB_ROOT || 'apps/web/dist'),
  wildcard: false,
  index: false,
})
server.get('/api/v1/environment', environment)
server.get('/api/v1/live', () => ({ status: 'live' }))
if (network) server.post('/api/v1/pilot/:action', { bodyLimit: 16384 }, pilot)
for (const [path, methods] of Object.entries(spec.paths))
  for (const [method, op] of Object.entries(methods)) {
    if (network && ['demoProfiles', 'demoLogin', 'sourceControl', 'grant', 'logout'].includes(op.operationId))
      continue
    server.route({
      method: method.toUpperCase() as HTTPMethods,
      url:
        '/api/v1' +
        (network && !['ready', 'me'].includes(op.operationId) ? '/org/:tenant' : '') +
        path.replace(/\{(\w+)\}/g, ':$1'),
      handler: app.get(Gateway).handler(op),
    })
  }
for (const route of ['/', '/login', '/invite', '/reset', '/welcome', ...ui.navigation.map((n) => n.route)])
  server.get(route, (_req, reply) => reply.sendFile('index.html'))
if (network && env.METRICS_DIR) collect(env.METRICS_DIR)
const timer = env.PAUSE_WORKER ? undefined : worker()
async function shutdown() {
  clearInterval(timer)
  const timeout = setTimeout(() => app.getHttpServer().closeAllConnections(), 3000)
  timeout.unref()
  await app.close()
  await pool.end()
}
process.once('SIGTERM', () => void shutdown())
process.once('SIGINT', () => void shutdown())
await app.listen(Number(env.PORT || 4173), env.IN_CONTAINER ? '0.0.0.0' : '127.0.0.1')
console.log('Fandem', origin.origin)
