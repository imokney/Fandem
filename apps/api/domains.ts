import {now} from '../../db/connection.ts'
import type {Ctx} from './context.ts'
export async function domain(c:Ctx){
 if(c.op==='sourceStatus')return c.d.source[0]
 if(c.op==='overview')return {from:now(),to:now(),asOf:now(),metrics:[{code:'tasks',label:'Мои задачи',value:c.d.tasks.filter(t=>t.userId===c.u.id&&!t.done).length,unit:'count'}]}
}
