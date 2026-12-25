import {now} from '../../db/connection.ts'
import type {Ctx} from './context.ts'
import {work} from './work.ts'
import {source} from './source.ts'
import {inbox} from './inbox.ts'
export async function domain(c:Ctx){
 if(c.op==='overview')return {from:now(),to:now(),asOf:now(),metrics:[{code:'tasks',label:'Мои задачи',value:c.d.tasks.filter(t=>t.userId===c.u.id&&!t.done).length,unit:'count'}]}
 return await source(c)??await work(c)??inbox(c)
}
