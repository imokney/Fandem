const wrap=s=>'<div class="page">'+s+'</div>';
const pal=['var(--a)','#28b599','#f3ac54','#88a2ef'];
const defs=[['Доход','Wallet'],['Новые подписчики','UserRoundPlus'],['Сообщения','MessagesSquare'],['Продажи','ShoppingBag']];
function series(k,prev=false){
 let values=daily(prev),ops=periodOps(prev);
 return values.map(a=>[a.date,k===1?a.joins:k===2?a.events:sum(ops.filter(o=>o.date===a.date),o=>k===3?+(o.v>0):o.v)])
}
function lines(arr,width,height,limit,offset=0){
 let pts=arr.map(([d,v],i)=>[offset+(arr.length===1?.5:i/(arr.length-1))*width,height*(1-v/limit)]);
 let path='M'+pts[0].join(' ');
 for(let i=1;i<pts.length;i++){
 const [x0,y0]=pts[i-1],[x,y]=pts[i],m=(x-x0)/3;
 const slope=j=>j>0&&j<pts.length-1&&(pts[j+1][1]-pts[j][1])*(pts[j][1]-pts[j-1][1])>0?(pts[j+1][1]-pts[j-1][1])/6:0;
 path+=` C${x0+m} ${y0+slope(i-1)},${x-m} ${y-slope(i)},${x} ${y}`
 }
 return {pts,path}
}
function spark(arr,key,c){
 if(arr.length===1)return '';
 let vals=arr.map(a=>a[1]),min=Math.min(...vals)*.84,max=Math.max(...vals);let {path}=lines(arr.map(([d,v])=>[d,v-min]),91,33,max-min||1);
 return `<svg class="spark" viewBox="-1 -2 94 42" aria-hidden="true"><defs><linearGradient id="sp${key}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${c}" stop-opacity=".28"/><stop offset="1" stop-color="${c}" stop-opacity=".015"/></linearGradient></defs><path d="${path} L91 39 L0 39 Z" fill="url(#sp${key})"/><path d="${path}" stroke="${c}" stroke-width="2.1" fill="none" stroke-linecap="round"/></svg>`;
}
function metrics(){
 let keys=ui.view==='home'?cfg().metrics:[0,1,2,3];if(role()===4)keys=keys.filter(k=>k!==2);
 const custom=role()===2||role()===3;
 let d=work();
 if(custom&&ui.view==='home'){
 let fo=d.fans.filter(f=>f.owner===cur()),ls=role()===2?[['Мои чаты','MessagesSquare',fo.length,'mine'],['Ждут ответа','Timer',fo.filter(f=>f.wait).length,'mywait'],['Свободны','Inbox',d.fans.filter(f=>f.owner==null).length,'free'],['Открытые задачи','ListChecks',myTasks().filter(t=>!t.done).length,'tasks']]:[['Альбомы','Images',d.media.length,'vault'],['На согласовании','Clock3',d.posts.filter(p=>p.s===1).length,'review'],['В расписании','CalendarDays',d.posts.filter(p=>p.s===2).length,'planned'],['Открытые задачи','ListChecks',myTasks().filter(t=>!t.done).length,'tasks']];
 return simpleMetrics(keys.map(i=>ls[i]))
 }
 return `<div class="metrics" style="--n:${keys.length}">${keys.map(k=>{
 let arr=series(k),v=sum(arr,a=>a[1]),last=sum(series(k,true),a=>a[1]),delta=last?Math.round((v-last)/last*1000)/10:null;
 return btn('metric:'+k,`<div class="metricTop">${ic(defs[k][1],17)}${defs[k][0]}</div><div class="value">${k?num(v):usd(v)}</div>${row((delta!==null?cap((delta>0?'+':'')+num(delta)+'%',delta>=0?'green':'danger'):cap('Нет базы')),'delta')}${spark(arr,k,pal[k])}`,'metric','','Смотреть показатель · '+defs[k][0])
 }).join('')}</div>`
}
function simpleMetrics(items){
 return `<div class="metrics" style="--n:${items.length}">${items.map(([t,k,n,act])=>{let h=`<div class="metricTop">${ic(k,17)}${t}</div><div class="value">${n}</div>`;return act?btn('jump:'+act,h,'metric smallmetric'):`<div class="metric smallmetric">${h}</div>`}).join('')}</div>`
}
function lineChart(){
 let k=ui.stat,arr=series(k),prev=series(k,true),ceil=Math.max(...[...arr,...prev].map(o=>o[1]),4);
 let tick=[1,2,5,10,20,25,30,40,50,75,100,125,150,175,200,250,300,400,500,700,1000,2500,5000].find(x=>x*4>=ceil)||Math.ceil(ceil/4),limit=tick*4;
 const W=690,H=190,fmt=k?num:usd;
 let {pts,path}=lines(arr,W,H,limit),old=lines(prev,W,H,limit);
 const last=arr.length-1;
 const curves=last?`<svg viewBox="0 0 690 190" preserveAspectRatio="none" class="graph" aria-hidden="true"><defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--a)" stop-opacity=".19"/><stop offset="1" stop-color="var(--a)" stop-opacity=".01"/></linearGradient></defs>
 <path d="${path} L690 190 L0 190 Z" fill="url(#area)"/><path d="${old.path}" stroke="var(--sub)" opacity=".46" vector-effect="non-scaling-stroke" stroke-dasharray="4 5" stroke-width="1.7" fill="none" stroke-linecap="round"/><path d="${path}" stroke="var(--a)" stroke-width="2.8" vector-effect="non-scaling-stroke" stroke-linecap="round" fill="none"/></svg>`:`<div class="barpair"><span style="height:${prev[0][1]/limit*100}%"></span><span style="height:${arr[0][1]/limit*100}%"></span></div>`;
 const data=arr.map(([date,v],i)=>`<button class="point ${last&&i===last?'last':''}" data-a="drill:${i}" style="--x:${last?i/last*100:50}%;--y:${pts[i][1]/H*100}%;--tw:${100/(last||2)}%" aria-label="${fmtDate(date)} · ${fmt(v)}"><i></i><span class="tip" style="--l:${i>last*.7?'-95%':i<last*.3?'-5%':'-50%'}">${fmtDate(date)}<b>${fmt(v)}</b></span></button>`).join('');
 const ticks=arr.map(([dt,v],i)=>last>7&&i%5!==0&&i!==last?'':`<span class="dateTick" style="left:${last?i/last*100:50}%">${fmtDate(dt)}</span>`).join('');
 return card('Динамика',`<div class="plot"><div class="plane">${[0,1,2,3,4].map(y=>`<div class="rule" style="top:${y*25}%"><span>${fmt((4-y)*tick)}</span></div>`).join('')}${curves}${data}${ticks}</div></div>`+row('<i></i>'+fmtDate(arr[0][0])+(last?' – '+fmtDate(arr.at(-1)[0]):'')+'<i class="dashed"></i>'+fmtDate(prev[0][0])+(last?' – '+fmtDate(prev.at(-1)[0]):''),'legend'),select('stat',defs.map(([v],i)=>[i,v]).filter(([i])=>role()!==4||i!==2),k,'Метрика','smallselect'),'chartcard')
}
function donut(){
 let ops=periodOps(),all=sum(ops),nums=income.map((_,k)=>sum(ops.filter(t=>t.type===k)));let pos=0;
 let parts=nums.map((v,k)=>{let pct=v/(all||1)*100,offset=pos;pos+=pct;return v>0?`<circle cx="76" cy="76" r="63" stroke="${pal[k]}" pathLength="100" stroke-width="18" stroke-dasharray="${Math.max(.1,pct-(pct===100?0:1))} 100" stroke-dashoffset="${-offset}" fill="none"/>`:''}).join('');
 return card('Структура дохода',`<div class="ring"><svg viewBox="0 0 152 152" aria-hidden="true" width="100%" height="100%">${parts}</svg><div>${sub('Всего')}<b>${usd(all)}</b></div></div><div class="parts">${nums.map((v,k)=>btn('stream:'+k,`<i style="background:${pal[k]}"></i><span>${income[k]}</span>${grow}<b>${usd(v)}</b><small>${Math.round(100*v/(all||1))}%</small>`,'part')).join('')}</div>`,'','structure')
}
function taskrow(v,full=true){
 return row(btn('done:'+v.id,v.done?ic('Check',14):'','taskcheck '+(v.done?'checked':''),'',v.done?'Вернуть в работу':'Готово')+btn('task:'+v.id,unit(safe(v.t),people[v.u].name+(v.i!=null?' · '+work().fans[v.i].name:''))+grow+cap((v.date===now?'':fmtDate(v.date)+' ')+v.h,v.date<now&&!v.done?'orange':'')+(full?emp(v.u,30):''),'taskbtn'),'taskrow '+(v.done?'completed':''))
}
function queueBlock(){
 let list=ids().filter(i=>work().fans[i].wait).sort((a,b)=>work().fans[b].wait-work().fans[a].wait).slice(0,4);
 return card('Ждут ответа',list.length?list.map(i=>{let f=work().fans[i];return btn('chat:'+i,fanLabel(i,f.phrases[2])+grow+sub(f.owner==null?'Свободен':people[f.owner].name)+cap(f.wait+' мин',f.wait>5?'orange':''),'summaryrow')}).join(''):empty('Все получили ответ'),link('jump:waiting','К чатам'))
}
function tasksBlock(){let items=myTasks().filter(t=>!t.done).sort((a,b)=>(a.date+a.h).localeCompare(b.date+b.h)).slice(0,4);return card('Ближайшие задачи',items.length?items.map(t=>taskrow(t,false)).join(''):empty('Нет открытых задач','',minor('task','Добавить задачу','Plus')),link('go:tasks','Все задачи'))}
function planBlock(){return card('План публикаций',scheduled().filter(t=>!t.mass&&t.s!==3).slice(0,4).map(t=>btn('post:'+t.id,mLabel(t.j,fmtDate(t.date)+' · '+t.h)+grow+statusTag(t.s),'summaryrow')).join('')||empty('Пока нет публикаций'),link('go:calendar','К календарю'))}
function crewBlock(){return card('На смене',work().active.filter(ready).map(u=>btn('member:'+u,person(u)+grow+sub('Чатов в работе · '+work().fans.filter(f=>f.owner===u).length),'summaryrow')).join('')||empty('Нет активных операторов'),link('go:shifts','Все смены'))}
function dashboard(){
 let widgets=cfg().widgets.filter(k=>showWidgets(role()).includes(k));
 let space=[];for(let n=0;n<widgets.length;n++){let id=widgets[n],next=widgets[n+1];if(id===0||next===0||next==null){space.push('fullwidth');continue}if(id===1&&next===2||id===2&&next===1)space.push('','');else space.push('halfwidth','halfwidth');n++}let body=widgets.map((i,n)=>`<div class="wd w${i} ${space[n]}">${[metrics,lineChart,donut,queueBlock,tasksBlock,planBlock,crewBlock][i]()}</div>`).join('');
 return wrap(head('Обзор',lead()||role()===4?period()+ib('drawer:widgets','LayoutGrid','Настроить виджеты','minor'):minor('drawer:widgets','Виджеты','LayoutGrid'))+
 (work().disconnect?between(info('Нет связи с демоисточником. Показаны последние данные.',true),minor('pop:network','Проверить')):'')+
 (body?`<div class="dashboard">${body}</div>`:card('',empty('Соберите рабочий экран','Добавьте нужные виджеты.',primary('drawer:widgets','Выбрать виджеты','LayoutGrid')))))
}
function tasks(){
 let items=myTasks().filter(t=>[!t.done,!t.done&&t.u===cur(),!t.done&&t.date===now,t.done][ui.tab]&&matches(t.t)).sort((a,b)=>(a.date+a.h).localeCompare(b.date+b.h));
 let dates=[...new Set(items.map(x=>x.date))];return wrap(head('Задачи',primary('task','Новая задача','Plus'))+card('',between(tabs(['В работе','Мои','Сегодня','Готово'],ui.tab),search('Найти задачу'),'toolbar')+(dates.map(d=>'<div class="grouphead">'+(d===now?'Сегодня · ':d===dateAt(1)?'Завтра · ':'')+fmtDate(d)+'</div>'+items.filter(x=>x.date===d).map(t=>taskrow(t)).join('')).join('')||empty('Задач нет'))))
}
Object.assign(appScreens,{home:dashboard,tasks});
