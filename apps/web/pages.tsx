import {useApp,useRead,Head,Card} from './ui'
import {Planning,Rules,Vault} from './studio'
import {Tasks,Templates,Shifts,Accounts,Team,Audit} from './work'
import {Fans,Inbox} from './inbox'
import type {Summary} from '../../packages/contracts/types'
function Home(){const {a}=useApp(),s=useRead<Summary>(a+'/overview');return <><Head title="Обзор"/>{s?.metrics.map(m=><Card key={m.code} title={m.label}>{m.value}</Card>)}<Tasks mini/></>}
export function Pages({path}:{path:string}){const Component=({calendar:Planning,campaigns:()=> <Planning mass/>,rules:Rules,vault:Vault,inbox:Inbox,fans:Fans,tasks:Tasks,shifts:Shifts,accounts:Accounts,team:Team,audit:Audit,scripts:Templates,home:Home} as Record<string,React.ComponentType>)[path];return Component?<Component/>:<Head title="Раздел в разработке"/>}
