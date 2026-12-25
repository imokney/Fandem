import {useApp,useRead,Head,Card} from './ui'
import type {Summary} from '../../packages/contracts/types'
export function Pages({path}:{path:string}){const {a}=useApp(),s=useRead<Summary>(a+'/overview');return <><Head title={path==='home'?'Обзор':'Раздел в разработке'}/>{s?.metrics.map(m=><Card key={m.code} title={m.label}>{m.value}</Card>)}</>}
