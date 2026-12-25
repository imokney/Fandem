import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=fileURLToPath(new URL('../',import.meta.url))
const P=x=>path.join(dir,x),buf=x=>fs.readFileSync(P(x)),read=x=>buf(x).toString('utf8'),json=x=>JSON.parse(read(x))
const hash=x=>createHash('sha256').update(buf(x)).digest('hex')
const html='design/Fandem-Motion.html',name='design/src/'
assert.equal(hash(html),'89d36c15a06cfeec083b1f1e524f5a04bb6b35002b6e65e9a7970d218b448866')
const built=read(name+'index.html').replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,n)=>'<style>'+read(name+n)+'</style>').replace(/<script src="([^"]+)"><\/script>/g,(_,n)=>'<script>\n'+read(name+n)+'\n</script>')
assert.ok(built===read(html),'Сборка эталона отличается от утверждённого HTML')
const spec=json('contracts/openapi.json'),ui=json('design/interface.json'),shots=json('design/screens/index.json'),cases=json('checks/cases.json'),tmpl=json('templates/results.json')
const ids=ui.navigation.map(n=>n.id),roles=ui.roles.map(r=>r.id),users=ui.profiles.map(p=>p.id)
assert.deepEqual([ids,roles,users,shots.map(x=>x.file),cases.map(x=>x.id)].map(x=>new Set(x).size),[17,5,6,31,41])
assert.equal(ui.tools.length,10)
assert.equal(ui.accents.length,5)
for(const n of ui.navigation){
 assert.equal(n.route,'/'+n.id)
 assert.ok(shots.some(x=>x.file===n.id+'.png'))
 assert.ok(cases.some(x=>x.sections.length===1&&x.sections.includes(n.id))||cases.some(x=>x.sections.length<17&&x.sections.includes(n.id)))
}
for(const r of ui.roles)assert.ok(r.sections.every(x=>ids.includes(x)))
for(const u of ui.profiles)assert.ok(ui.roles.find(r=>r.id===u.role)?.sections.includes(u.start))
for(const x of shots){
 const b=buf('design/screens/'+x.file)
 assert.ok(users.includes(x.profile)&&ids.includes(x.section),x.file)
 assert.equal(b.readUInt32BE(16),x.width)
 assert.equal(b.readUInt32BE(20),x.height)
}
assert.equal(spec.openapi,'3.1.0')
function walk(x){
 if(!x||typeof x!=='object')return
 if(x.$ref)assert.ok(x.$ref.split('/').slice(1).reduce((a,b)=>a?.[b],spec),x.$ref)
 if(x.properties&&x.required)assert.ok(x.required.every(k=>k in x.properties))
 Object.values(x).forEach(walk)
}
walk(spec)
let routes=new Map()
for(const [url,methods] of Object.entries(spec.paths))for(const [verb,op] of Object.entries(methods)){
 const id=op.operationId
 assert.ok(!routes.has(id)&&op.responses.default,id)
 assert.deepEqual(op.parameters.filter(x=>x.in==='path'&&x.required).map(x=>x.name),Array.from(url.matchAll(/\{(\w+)\}/g),m=>m[1]))
 assert.ok(op['x-roles'].every(r=>roles.includes(r)))
 if(!op['x-roles'].length)assert.ok(['ready','demoProfiles','demoLogin'].includes(id))
 if(verb!=='get')assert.ok(op.parameters.some(x=>x.name==='Idempotency-Key'&&x.required))
 routes.set(id,url)
}
assert.equal(routes.size,86)
assert.deepEqual(tmpl.results.map(x=>x.id),cases.map(x=>x.id))
assert.equal(cases.length,41)
const matrix=read('docs/11-traceability.md')
for(const x of cases){
 assert.ok(matrix.includes(x.id)&&x.expected&&x.steps&&/^G[1-6]$/.test(x.gate))
 assert.ok(x.operations.every(k=>routes.has(k))&&x.sections.every(k=>ids.includes(k)),x.id)
}
for(const id of routes.keys())assert.ok(cases.some(c=>c.operations.includes(id)),id)
let links=0
const docs=['README.md','Fandem-MVP.md',...fs.readdirSync(P('docs')).filter(x=>x.endsWith('.md')).map(x=>'docs/'+x)]
assert.equal(docs.length,14)
for(const f of docs)for(const m of read(f).matchAll(/\]\(([^)]+)\)/g)){
 if(m[1].includes('://'))continue
 const q=path.resolve(path.dirname(P(f)),m[1].split('#')[0])
 assert.ok(fs.existsSync(q),f+' -> '+q);links++
}
if(fs.existsSync(P('manifest.json'))){
 const manifest=json('manifest.json')
 for(const [name,value] of Object.entries(manifest.sha256))assert.equal(hash(name),value,name)
 console.log('SHA-256 · '+Object.keys(manifest.sha256).length+' файлов')
}
console.log('Эталон совпал. 17 страниц, 31 снимок, 5 ролей, 6 профилей. '+links+' ссылок, '+routes.size+' операций, '+cases.length+' критерий.')
execFileSync(process.execPath,['--test','--test-reporter=spec','sandbox/adapter.test.mts','checks/reference.test.mts'],{cwd:dir,stdio:'inherit'})
console.log('Проверен только комплект разработки. Готовность CRM оценивается отдельно.')
