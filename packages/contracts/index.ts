import ui from './interface.json' with {type:'json'}
import type {Config,DemoIdentity} from './types.ts'
export {ui}
export type Role=DemoIdentity['role']
export const profiles:DemoIdentity[]=ui.profiles.map(({id,name,role})=>({id,name,role:role as Role}))
export function sections(role:string){return ui.roles.find(x=>x.id===role)!.sections}
export function preset(role:Role,index=1){return structuredClone(ui.presets[role][index]) as Config}
export type SummaryData={from:string;to:string;asOf:string;metrics:import('./types.ts').Metric[];days?:{date:string;net:number}[];previous?:number;groups?:Record<string,number>;team?:Record<string,number>;target?:number;targetVersion?:number;unread?:number;waiting?:number;sample?:number;median?:number;unassigned?:number}
