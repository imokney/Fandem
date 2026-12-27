import { stats } from './telemetry.ts'
import { network } from '../../db/runtime.ts'
import type { FastifyReply } from 'fastify'
import { pool, hash } from '../../db/connection.ts'
export async function stream(
  reply: FastifyReply,
  token: string,
  a: string,
  user: string,
  last?: string,
  org = 'fd',
) {
  const out = reply.raw
  reply.hijack()
  out.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  out.write('retry: 1000\n\n')
  let generation: string | undefined
  let cursor = last ? Number(last) : -1,
    beat = 0,
    closed = false
  function emit(event: string, i: number, packet: object) {
    out.write('id: ' + i + '\nevent: ' + event + '\ndata: ' + JSON.stringify(packet) + '\n\n')
  }
  stats.streams++
  out.on('close', () => {
    stats.streams--
    stats.closed++
    closed = true
  })
  async function poll() {
    if (closed) return
    try {
      const auth = (
        await pool.query(
          `select enabled,g.version::text,cursor::text from organizations o join grants g using(org_id) join ${network ? 'login_sessions' : 'sessions'} s using(org_id,user_id) where token=$1 and s.expires>now() and account_id=$2 and s.user_id=$3 and o.org_id=$4 ${network ? "and s.touched_at>now()-interval '30 minutes'" : ''}`,
          [hash(token), a, user, org],
        )
      ).rows[0]
      if (!auth?.enabled || (generation && generation !== auth.version)) {
        emit('access.revoked', 0, {})
        out.end()
        return
      }
      generation = auth.version
      const head = Number(auth.cursor)
      if (cursor < 0 || !Number.isSafeInteger(cursor) || cursor > head || head - cursor > 500) {
        cursor = head
        emit('reset', cursor, { accountId: a })
      }
      if (head > cursor) {
        const events = await pool.query(
          'select id,action,object_id from events where org_id=$5 and id>$1 and id<=$2 and account_id=$3 and ($4=any(audience) or audience is null) order by id',
          [cursor, head, a, user, org],
        )
        for (const r of events.rows)
          emit('changed', Number(r.id), { accountId: a, objectId: r.object_id, reason: r.action })
        cursor = head
      }
      if (++beat % 40 === 0) out.write(': heartbeat\n\n')
      setTimeout(poll, 260)
    } catch {
      out.end()
    }
  }
  await poll()
}
