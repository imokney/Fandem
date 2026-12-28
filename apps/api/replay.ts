import type { Tx } from '../../db/connection.ts'
import { check, found } from './context.ts'

// The caller has already checked session, membership, operation, grant and shift.
// A notification is addressed by ID under /me but belongs to an account too.
export async function notificationAccount(db: Tx, user: string, notice: string) {
  return found(
    (
      await db.query<{ account_id: string }>(
        `
    select account_id from documents d join grants g using(org_id,account_id)
    where d.org_id=active_org() and d.kind='notices' and d.id=$1 and d.payload->>'userId'=$2
      and g.enabled and g.user_id=$2`,
        [notice, user],
      )
    ).rows[0],
  ).account_id
}

export async function lookup(
  db: Tx,
  user: string,
  key: string,
  account: string | undefined,
  fingerprint?: string,
) {
  const prior = (
    await db.query(
      `
    select r.fingerprint,r.grant_version,g.version as current_version,
      case when $3::text is null or (g.enabled and (
        g.version=r.grant_version or (r.grant_version is null and
          g.updated_at < (select at from schema_migrations where version=3))
      )) then r.result end as result
    from requests r left join grants g on g.org_id=r.org_id and g.user_id=r.user_id and g.account_id=$3
    where r.org_id=active_org() and r.user_id=$1 and r.key=$2
      and (r.account_id is not distinct from $3 or r.grant_version is null)
    order by r.grant_version nulls last limit 1`,
      [user, key, account],
    )
  ).rows[0]
  if (!prior || !fingerprint) return prior
  check(
    prior.fingerprint === fingerprint && prior.result != null,
    'Ключ уже использован или права изменены',
    409,
    'IDEMPOTENCY_CONFLICT',
  )
  // Only the original fingerprint can disambiguate a legacy key. Never guess its account.
  if (prior.grant_version === null)
    await db.query(
      'update requests set account_id=$3,grant_version=$4 where org_id=active_org() and user_id=$1 and key=$2 and grant_version is null',
      [user, key, account, account ? prior.current_version : 0],
    )
  return prior
}

export async function remember(
  db: Tx,
  user: string,
  key: string,
  account: string | undefined,
  fingerprint: string,
  result: unknown,
) {
  await db.query(
    `
    insert into requests(org_id,user_id,key,account_id,fingerprint,result,grant_version)
    values(active_org(),$1,$2,$3,$4,$5,case when $3::text is null then 0 else
      (select version from grants where org_id=active_org() and user_id=$1 and account_id=$3 and enabled) end)`,
    [user, key, account, fingerprint, JSON.stringify(result)],
  )
}
