import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {fresh,start,stop,db,A,B,user,base} from './harness.ts'
after(async()=>{await stop();await db.end()})
test('FD-T01 FD-T02 запуск, повторная миграция, сессия и выход',async()=>{
await fresh();await start()
const m=await user('mark')
assert.equal(m.me.accounts.length,2)
assert.equal((await m.api('/demo/profiles')).length,6)
await m.api(A+'/overview')
await stop();await start()
assert.equal((await m.api('/me')).id,'mark')
assert.equal((await db.query('select * from schema_migrations')).rowCount,1)
const s=await user('sasha')
await s.api(B+'/overview',undefined,undefined,'GET',403)
const stream=await m.raw(A+'/events')
await m.api('/logout',{})
await m.api('/me',undefined,undefined,'GET',401)
assert.match(await stream.text(),/access.revoked/)
await stop();await start({DEMO_LOGIN:'false'})
assert.equal((await fetch(base+'/demo/profiles')).status,403)
assert.equal((await s.raw('/demo/sessions',{profileId:'mark'})).status,403)
assert.deepEqual(Object.keys(await s.api('/ready')).sort(),['database','media','migrations','status','worker'])
})

test('FD-T06–08 персональные конфигурации, конфликт и восстановление',async()=>{
await stop();await fresh();await start()
const s=await user('sasha'),l=await user('lera'),path='/me/preferences'
const cfg=(await s.api(path)).config
await s.api(path,{...cfg,theme:'dark'},1,'PUT')
await s.api(path,cfg,1,'PUT',412)
assert.equal((await l.api(path)).config.theme,'light')
const first=await s.api('/me/layouts',{name:'один',config:cfg})
await s.api('/me/layouts',{name:'два',config:cfg})
await s.api('/me/layouts/'+first.id+'/remove',{},1)
await stop();await start()
assert.equal((await s.api(path)).config.theme,'dark')
assert.equal((await s.api('/me/layouts')).length,1)
assert.equal((await l.api('/me/layouts')).length,0)
})
