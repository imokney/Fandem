import {createRoot} from 'react-dom/client'
import {useState,useEffect} from 'react'
import type {DemoIdentity,Viewer,Summary} from '../../packages/contracts/types'
async function api(path:string,profileId?:string){return (await (await fetch('/api/v1'+path,profileId?{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({profileId})}:{})).json()).data}
function App(){
 const [users,setUsers]=useState<DemoIdentity[]>([]),[me,setMe]=useState<Viewer>(),[summary,setSummary]=useState<Summary>()
 useEffect(()=>{api('/demo/profiles').then(setUsers);api('/me').then(setMe)},[])
 useEffect(()=>{if(me?.accounts.length)api('/accounts/'+me.accounts[0].id+'/overview').then(setSummary)},[me])
 return <main><h1>Fandem · Демо</h1>{users.map(p=><button key={p.id} onClick={()=>api('/demo/sessions',p.id).then(setMe)}>{p.name}</button>)}<h2>{me?.name} · Обзор</h2>{summary?.metrics.map(m=><p key={m.code}>{m.label} · {m.value}</p>)}</main>
}
createRoot(document.getElementById('app')!).render(<App/>)
