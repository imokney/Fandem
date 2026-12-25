import fs from 'node:fs'
import path from 'node:path'
const cases=JSON.parse(fs.readFileSync(new URL('../checks/cases.json',import.meta.url),'utf8'))
const byId=new Set(cases.map(c=>c.id))
const ok=x=>typeof x==='string' && x.trim() && !/^(?:TODO|TBD|N\/A|[-—]+)$/i.test(x.trim())
function main(){
 if(!process.argv[2])throw Error('Использование: node tools/check-results.mjs evidence/results.json')
 const report=fs.realpathSync(process.argv[2]),dir=path.dirname(report)
 const result=JSON.parse(fs.readFileSync(report,'utf8').replace(/^\uFEFF/,''))
 const issues=[],seen=new Set()
 if(result.release!=='0.1'||!ok(result.buildId))issues.push('Нужны release 0.1 и buildId')
 if(result.criticalOpen!==0)issues.push('Не подтверждено отсутствие критических дефектов')
 if(!Array.isArray(result.results))throw Error('Ожидается массив results')
 for(const r of result.results){
  if(!byId.has(r?.id)||seen.has(r.id)){issues.push('Неизвестный или повторный ID '+r?.id);continue}
  seen.add(r.id)
  if(r.status!=='PASS'||!ok(r.method)||!ok(r.actual))issues.push(r.id+' — нет полного успешного результата')
  if(!Array.isArray(r.evidence)||!r.evidence.length){issues.push(r.id+' — нет доказательства');continue}
  for(const name of r.evidence){
   try{
    if(!ok(name)||/[:\\]/.test(name)||path.isAbsolute(name)||name.split('/').includes('..'))throw Error()
    const loc=fs.realpathSync(path.join(dir,name)),rel=path.relative(dir,loc)
    if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)||!path.relative(report,loc))throw Error()
    const stat=fs.statSync(loc)
    if(!stat.isFile()||!stat.size)throw Error()
    fs.accessSync(loc,fs.constants.R_OK)
   }catch{issues.push(r.id+' — недоступный или недопустимый файл '+name)}
  }
 }
 for(const id of byId)if(!seen.has(id))issues.push('Пропущен '+id)
 if(issues.length)throw Error(issues.join('\n'))
 console.log('Заполнено '+seen.size+' из '+byId.size+'. Файлы найдены. Проверьте содержание доказательств отдельно.')
}
try{main()}catch(e){console.error(e.message);process.exitCode=1}
