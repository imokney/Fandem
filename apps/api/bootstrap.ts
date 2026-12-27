import { setup } from '../../db/setup.ts'
import { transaction, pool } from '../../db/connection.ts'
import { network } from '../../db/runtime.ts'
import { email, invite, deliver } from './access.ts'
if (!network) throw Error('Только для закрытого контура')
try {
  const address = email(process.argv[2])
  await setup()
  const letter = await transaction(async (db) => {
    await db.query('select pg_advisory_xact_lock(41002)')
    if ((await db.query('select 1 from logins where bootstrap')).rowCount)
      throw Error('Владелец уже зарегистрирован')
    await db.query(
      "update invitations set revoked=now() where purpose='founder' and (expires<=now() or delivery='failed') and revoked is null",
    )
    if (
      (
        await db.query(
          "select 1 from invitations where purpose='founder' and delivery<>'failed' and revoked is null and redeemed is null",
        )
      ).rowCount
    )
      throw Error('Приглашение уже выдано')
    return invite(db, 'founder', address)
  })
  const outcome = await deliver(letter)
  console.log('Доставка', outcome)
  if (outcome === 'failed') process.exitCode = 1
} finally {
  await pool.end()
}
