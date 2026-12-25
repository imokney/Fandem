import {now} from '../../db/connection.ts'
import type {Ctx} from './context.ts'
import {studio} from './studio.ts'
import {planning} from './planning.ts'
import {work} from './work.ts'
import {source} from './source.ts'
import {inbox} from './inbox.ts'
export async function domain(c:Ctx){
 if(c.op==='ledger')return c.d.ledger
 if(c.op==='overview')return {from:now(),to:now(),asOf:now(),metrics:[{code:'tasks',label:'Мои задачи',value:c.d.tasks.filter(t=>t.userId===c.u.id&&!t.done).length,unit:'count'}]}
 return await source(c)??await work(c)??inbox(c)??await studio(c)??planning(c)
}
