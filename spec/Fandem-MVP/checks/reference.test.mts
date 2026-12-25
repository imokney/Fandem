// Изолированные контрольные примеры. Код приложения должен проверяться отдельно.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createSandbox,UnknownResult} from '../sandbox/adapter.mts'
const read=(s:string)=>readFileSync(new URL('../'+s,import.meta.url),'utf8')
const config=JSON.parse(read('design/interface.json'))
const sample=JSON.parse(read('fixtures/showcase-reference.json'))
test('Профили и настройки согласованы с эталоном',()=>{
 assert.deepEqual(config.profiles.map((x:any)=>x.id),['mark','nika','sasha','lera','ira','mia'])
 for(const [i,user] of config.profiles.entries()){
  const sets=config.presets[user.role]
  assert.equal(sets.length,3)
  assert.deepEqual(sets[1],sample.cfg[i])
  assert.equal(sets[1].start,user.start)
  for(const x of sets){
   assert.equal(x.aids.length,10)
   assert.equal(new Set(x.widgets).size,x.widgets.length)
   assert.ok(x.widgets.every((i:number)=>i>=0 && i<config.widgets.length))
  }
 }
 const view=structuredClone(sample.cfg[2])
 view.aids[2]=!view.aids[2]
 assert.notDeepEqual(view,sample.cfg[3])
 assert.deepEqual(sample.cfg[2],sample.cfg[3])
})
test('Backstage для первого контакта оставляет 10 новых файлов',()=>{
 const {media,fans}=sample.spaces[0]
 const rights=new Set(fans[0].bought.flatMap((i:number)=>media[i].ids))
 const album=media[0]
 assert.equal(album.name,'Backstage')
 assert.deepEqual(album.ids.filter((x:string)=>rights.has(x)),['1-0','1-1'])
 assert.equal(new Set(album.ids.filter((x:string)=>!rights.has(x))).size,10)
 assert.equal(album.min*100,2000)
 assert.equal(album.price*100,2500)
})
test('Восстановление ленты при C, C сохраняет непрерывную позицию',()=>{
 const box=createSandbox(),a=box.channel('studio-a'),b=box.channel('studio-b')
 const queue=box.simulateGap('studio-a','c01')
 const received=new Set<number>()
 let cursor=30
 const take=(n:number)=>{received.add(n);while(received.has(cursor+1)) cursor++}
 queue.forEach(x=>take(x.seq))
 assert.equal(cursor,30)
 a.changesSince(cursor).forEach(x=>take(x.seq))
 assert.equal(cursor,33)
 assert.equal(received.size,3)
 assert.deepEqual(a.history('c01').map(x=>x.seq),[1,31,32,33])
 assert.equal(b.changesSince(30).length,0)
})
test('Сверка после восстановления снимка без повторного send',()=>{
 const box=createSandbox(),a=box.channel('studio-a')
 let calls=0
 const cmd={commandId:'transfer-1',chatId:'c02',text:'Проверка'}
 box.loseNextResponse('studio-a')
 assert.throws(()=>{calls++;a.send(cmd)},UnknownResult)
 const source=createSandbox(box.save())
 const result=source.channel('studio-a').receipt(cmd.commandId)
 assert.equal(result?.text,cmd.text)
 assert.equal(calls,1)
 assert.equal(source.channel('studio-a').history('c02').length,2)
 assert.equal(source.channel('studio-b').receipt(cmd.commandId),null)
})
// Только простые строки из пяти фиксированных CSV, не парсер загрузок.
type Ledger=Map<string,string[]>
function apply(old:Ledger,account:string,name:string){
 const data=read('fixtures/'+name+'.csv').trim().split(/\r?\n/)
 assert.equal(data.shift(),'account,external_id,kind,parent_id,occurred_at,currency,amount_minor')
 const copy=new Map(old)
 for(const line of data){
  const row=line.split(','),[a,id,kind,parent,,,sum]=row,key=a+'/'+id
  if(a!==account)throw Error('account')
  if(copy.has(key)&&copy.get(key)!.join(',')!==line)throw Error('conflict')
  if(kind==='refund'&&(!copy.has(a+'/'+parent)||Number(sum)>=0))throw Error('parent')
  copy.set(key,row)
 }
 return copy
}
const total=(d:Ledger,a:string)=>[...d.values()].filter(r=>r[0]===a).reduce((v,x)=>v+Number(x[6]),0)
const fee=(n:number,bps=1000)=>Number((BigInt(n)*BigInt(bps)+5000n)/10000n)
test('Контрольный импорт двух аккаунтов, возврат, дубль и откат',()=>{
 const A='studio-a',B='studio-b'
 let d=apply(new Map(),A,'01-sales-a')
 assert.equal(d.size,2)
 assert.equal(total(d,A),4000)
 assert.equal(fee(2000)+fee(2000),400)
 assert.deepEqual(apply(d,A,'01-sales-a'),d)
 d=apply(d,A,'02-refund-a')
 d=apply(d,B,'03-sales-b')
 assert.throws(()=>apply(d,A,'04-invalid-a'),/account/)
 assert.throws(()=>apply(d,A,'05-conflict-a'),/conflict/)
 assert.equal(d.size,4)
 assert.equal(d.has(A+'/s03'),false)
 assert.equal(total(d,A),2000)
 assert.equal(total(d,B),7000)
 assert.equal(fee(Number(d.get(A+'/s01')![6])+Number(d.get(A+'/r01')![6]))+fee(Number(d.get(A+'/s02')![6])),200)
})
test('Округление начисления по остатку и показатели трафика',()=>{
 assert.deepEqual([15,10,0].map(n=>fee(n)),[2,1,0])
 assert.equal((2000-500)*100/500,300)
 assert.equal(2*100/10,20)
})
