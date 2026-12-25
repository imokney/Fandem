'use strict';
const pages={
 home:['Обзор','LayoutDashboard',0],inbox:['Чаты','MessagesSquare',0],fans:['Подписчики','UsersRound',0],tasks:['Задачи','ListChecks',0],
 vault:['Медиатека','Images',1],calendar:['Календарь','CalendarDays',1],campaigns:['Рассылки','Megaphone',1],scripts:['Шаблоны','Zap',1],rules:['Автоматизации','Workflow',1],
 stats:['Аналитика','ChartNoAxesCombined',2],traffic:['Трафик','Link2',2],money:['Финансы','Wallet',2],
 accounts:['Аккаунты','CircleUserRound',3],team:['Команда','Users',3],shifts:['Смены','Clock3',3],audit:['Журнал','History',3],settings:['Настройки','Settings',4]
};
const groups=['Работа','Контент','Показатели','Управление','Личное'];
const roles=['Владелец','Менеджер','Оператор','Контент-менеджер','Модель'];
const people=[
 {name:'Марк',r:0,job:'Бизнес, финансы и права доступа',initial:'МР'},
 {name:'Ника',r:1,job:'Команда, кампании и контроль смен',initial:'НК'},
 {name:'Саша',r:2,job:'Чаты и продажи в смене',initial:'СА'},
 {name:'Лера',r:2,job:'Чаты и передача диалогов',initial:'ЛВ'},
 {name:'Ира',r:3,job:'Медиатека, рассылки и публикации',initial:'ИК'},
 {name:'Mia Vale',r:4,job:'Свои материалы, согласования и доход',initial:'MV'}];
const access=[Object.keys(pages),Object.keys(pages).filter(k=>k!=='money'),['home','inbox','fans','tasks','vault','scripts','shifts','settings'],['home','tasks','vault','calendar','campaigns','scripts','settings'],['home','tasks','vault','calendar','stats','money','settings']];
const profiles=[['Mia Vale','@miavale','creator'],['Lina Ray','@linaray','m3']];
const sections=['Сводка','Динамика','Структура продаж','Очередь чатов','Задачи','План публикаций','Команда в смене'];
const aids=['Суммы в очереди','Метки VIP','Профиль справа','Показатели подписчика','Заметки команды','Миниатюры альбомов','Перевод','Шаблоны','ИИ-подсказки','Горячие клавиши'];
const colors=['#6356ed','#147bc3','#087f70','#c14c73','#ad6222'];
const now='2026-12-25', fixed=Date.parse(now+'T12:00:00Z'), day=86400000;
function dateAt(n){return new Date(fixed+n*day).toISOString().slice(0,10)}
function fmtDate(val,year=false){return new Date(val+'T12:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'short',...(year?{year:'numeric'}:{})}).replace(' г.','').replace('.','')}
const currentTime=()=>new Date().toLocaleTimeString('ru-RU',{timeZone:'Europe/Minsk',hour:'2-digit',minute:'2-digit'});
const names=['Miles J.','Finn Black','Chris Dave','Tom Evans','James D.','Henri Klein','Ben Ray','Gabe Leon','Austin M.','Nico Lee','Mark Lucas','Sam West','Leo Davis','Sven K.','Rami Blake','Paul Hill','Josh Reid','Jacob Knox','Marco Lee','Vincent D.','Kai Moore','Frank Fox','Taylor H.','Ryan King','Louis May','Adrian Lane','Eddy Vale','Manuel L.','Tony Fu','Kevin Ellis'];
const baseMedia=[['Backstage','m0',12,25],['Amalfi','m1',8,35],['Espresso','m2',6,15],['Milano','m3',14,30],['Blue hour','m4',9,25],['Postcards','m5',10,20],['Sunset diary','photo',11,30],['Duomo','vid',4,18]];
const income=['Платные сообщения','Подписки','Чаевые','Публикации'];
function seed(a){
 let media=baseMedia.map(([name,img,n,price],j)=>({name:a?['On set','Summer coast','Caffè','Milano','After hours','Lemon grove','Mare','Vogue'][j]:name,img,n,price,star:j<2,min:Math.max(price-5,5),ids:Array.from({length:n},(_,k)=>j===0&&k<2?'1-'+k:j+'-'+k)}));
 let fans=Array.from({length:30},(_,i)=>{
 const f=contacts[i%7],k=f[4],p=i<7&&!a;
 return {name:p?f[0]:names[(i+(a?0:6))%30],ava:i<7?'a'+(i+a*3)%7:'',vip:p?!!f[5]:i%7===2,months:f[2],note:p?f[11]:'',tags:p&&i===0?['Путешествия','Бэкстейдж']:i%4===0?['Фото']:[],owner:i<5?2+f[6]:i%4===1?3:i%4===2?2:null,unread:i===1||i===2||i===4||i>=7&&i<14,wait:i<5?f[7]:i>=7&&i<14?1:0,phrases:[...f.slice(8,11),...f.slice(13,16)],pack:k,bought:i===1?[2]:i===2?[]:[k],sent:i===0?[3]:i===1?[3]:i===2?[2]:[],prior:f[1],qty:f[3],log:[],draft:{},pending:null,hand:'',source:i%4};
 });
 let ledger=[],activity=[];
 let rnd=198+a*37;const roll=n=>{rnd=rnd*16807%2147483647;return rnd%n};
 function op(d,v,j,i,type,by,h,ref){ledger.push({id:(a?'B':'A')+(1001+ledger.length),date:dateAt(d),v,j,i,type,by,h,ref})}
 for(let d=-59;d<0;d++){
 let n=Math.max(2,Math.round((a?8:15)+d/7+Math.sin(d*1.6)*4+roll(10)));
 for(let l=0;l<n;l++){
 let j=roll(8),i=7+roll(23),r=roll(10),type=r<5?0:r<8?1:r===8?2:3,v=[media[j].price,15,5+roll(5)*5,10][type],by=2+roll(2);
 let h=String(7+roll(16)).padStart(2,'0')+':'+String(roll(60)).padStart(2,'0');op(d,v,type===0?j:null,i,type,by,h);
 if(!l&&d%11===0)op(d,-v,type===0?j:null,i,type,by,'23:57',ledger.at(-1).id)
 }
 activity.push({date:dateAt(d),events:(d>=-6?175:120)+roll(260)+n*3,joins:(d>=-6?15:6)+roll(25),minutes:2+roll(4)});
 }
 const t=[[4,5,20,1,'17:04'],[2,5,20,1,'17:23'],[2,5,-20,1,'17:40'],[3,4,25,0,'17:51'],[1,2,15,1,'18:02'],[0,1,35,0,'18:15']];
 for(const [i,j,v,by,h] of t)if(!a||i!==2)op(0,v,j,i,0,by+2,h,v<0?ledger.at(-1).id:null);
 activity.push({date:now,events:a?171:325,joins:a?7:24,minutes:3});
 fans.forEach((f,i)=>{let ops=ledger.filter(o=>o.i===i);if(i>=7){f.prior=0;f.qty=0;f.bought=[];f.sent=[f.pack]}
 for(const o of ops){if(o.j!=null&&o.v>0&&!ops.some(r=>r.ref===o.id)&&!f.bought.includes(o.j))f.bought.push(o.j)}
 f.sent=f.sent.filter(j=>!f.bought.includes(j))});
 return {media,fans,ledger,activity,loss:false,disconnect:false,updated:'18:33',active:[2,3],rota:[{who:2,date:now,from:'16:00',to:'23:59'},{who:3,date:now,from:'16:00',to:'23:59'},{who:2,date:dateAt(1),from:'10:00',to:'18:00'},{who:3,date:dateAt(1),from:'18:00',to:'23:59'}],
 tasks:[['Прислать Alex бэкстейдж',2,0,'19:00',0],['Согласовать вечерний пост',5,0,'19:30'],['Проверить рассылку для VIP',1,0,'20:00'],['Добавить фото из Милана',4,1,'12:00'],['Сверить возвраты за день',0,0,'23:00'],['Передать чаты перед выходом',3,0,'22:45'],['Разобрать новые материалы',4,-1,'18:00']].map(([t,u,d,h,i])=>({t:a&&i===0?'Уточнить время съёмки':t,u:a&&u===5?1:u,date:dateAt(d),h,i,done:d<0})),
 posts:[['Кофе в Риме',-2,'10:00',2,3],['Вечер на побережье',0,'20:30',6,1],['Милан в деталях',1,'14:00',3,2],['Из поездки в Амальфи',2,'17:30',1,0],['Зимние открытки',4,'14:00',5,2],['Утренний свет',5,'10:30',0,0]].map(([t,d,h,j,s])=>({t,date:dateAt(d),h,j,s})),
 campaigns:[{t:'Закулисье для VIP',seg:1,j:0,date:dateAt(1),h:'19:30',s:0,body:'Here’s a little behind the scenes from Italy.'},{t:'Открытки из Италии',seg:2,j:5,date:dateAt(2),h:'17:00',s:2,body:'Which one would you choose?'},{t:'Первый день лета',seg:0,j:1,date:dateAt(-4),h:'18:00',s:3,body:'A little sunshine from the coast.'}],
 scripts:[['Бэкстейдж','I’ve got some behind-the-scenes photos from that day. Want a look?'],['Благодарность','Thank you! I’m so glad you enjoyed them.'],['Новый альбом','I just finished editing a new set from Italy. Would you like a preview?'],['Уточнить запрос','Which one did you like most?'],['Приветствие','Hey! So happy you’re here. How’s your day going?']].map(([t,body])=>({t,body})),
 rules:[{t:'Встреча нового подписчика',ev:0,act:0,on:true},{t:'Нет ответа 15 минут',ev:1,act:1,on:true},{t:'Первая покупка',ev:2,act:2,on:false}],
 links:[['Instagram',2480,235,410,850],['Reddit',1850,148,220,470],['TikTok',910,85,130,320],['Прямые переходы',620,62,0,240]].map(([t,click,join,cost,rev],k)=>({t,click,join,cost,rev,slug:['ig-bio','rd-profile','tt-main','direct'][k]})),
 journal:[{u:2,h:'18:15',t:'Покупка альбома',obj:'Amalfi · $35'},{u:3,h:'17:40',t:'Возврат по покупке',obj:'Postcards · $20'},{u:4,h:'16:35',t:'На согласовании',obj:'Вечер на побережье'},{u:1,h:'16:00',t:'Открыта смена',obj:'Саша и Лера'}]}
}
function defaults(user,mode=1){
 let r=people[user].r;
 return {mode,motion:0,theme:'light',accent:colors[0],compact:false,start:['home','home','inbox','calendar','home'][r],widgets:(r===1?[3,6,4,5,0,1,2]:r===4?[0,5,4,1,2]:[0,1,2,3,4,5,6]).filter(i=>showWidgets(r).includes(i)&&!(mode===0&&![0,3,4,5].includes(i))&&!(mode===1&&i===6&&r!==1)),metrics:mode===0?[0,1]:[0,1,2,3],aids:aids.map((_,i)=>mode===2||mode===1&&i!==8||mode===0&&[2,4,9].includes(i)),hidden:mode===0?access[r].filter(k=>!['home','inbox','tasks','calendar','money','settings','vault'].includes(k)):[],alerts:true,fold:false}
}
function showWidgets(r){return [[0,1,2,3,4,5,6],[0,1,2,3,4,5,6],[0,3,4],[0,4,5],[0,1,2,4,5]][r]}
function fresh(){return {model:0,actor:0,access:[[0,1],[0,1],[0],[0],[0,1],[0]],cfg:people.map((_,i)=>defaults(i)),spaces:[seed(0),seed(1)],seen:{}}}
const storageKey='fandem.v5.local';
let db;try{db=JSON.parse(localStorage.getItem(storageKey))}catch{}if(!db)db=fresh();
let ui={view:'home',period:7,selected:0,tab:0,queue:'Все',search:'',detail:'Профиль',sort:0,drawer:'',side:false,pop:'',modal:'',filter:'Все',sel:0,day:now,week:0,mini:false,translate:false,drawerTab:0,stat:0,edit:null,return:'',report:0,slice:0};
const cur=()=>db.actor,who=()=>people[cur()],role=()=>who().r,cfg=()=>db.cfg[cur()],allowed=k=>access[role()].includes(k),lead=()=>role()<=1,work=()=>db.spaces[db.model],profilesHere=()=>db.access[cur()],md=()=>profiles[db.model],cf=()=>work().fans[ui.selected],own=()=>work().active.includes(cur()),ids=()=>work().fans.map((_,i)=>i),ready=u=>db.access[u].includes(db.model),aid=n=>cfg().aids[n],isOp=()=>role()===2;
const inPeriod=(item,prev=false)=>item.date>=dateAt(1-ui.period*(prev?2:1))&&item.date<=dateAt(prev?-ui.period:0);
const sum=(list,f=i=>i.v)=>list.reduce((s,n)=>s+f(n),0),net=(i)=>work().fans[i].prior+sum(work().ledger.filter(x=>x.i===i)),purchases=i=>work().fans[i].qty+work().ledger.filter(x=>x.i===i&&x.v>0).length;
const periodOps=(prev=false)=>work().ledger.filter(o=>inPeriod(o,prev));
const daily=(prev=false)=>work().activity.filter(o=>inPeriod(o,prev));
const visits=(f,prev=false)=>sum(daily(prev),f);
const myTasks=()=>work().tasks.map((v,i)=>({...v,id:i})).filter(v=>lead()||v.u===cur());
const stage=['Черновик','На согласовании','Запланировано','Опубликовано'],segments=['Все подписчики','VIP','Без покупок за 7 дней','Ждут ответа'];
const pendingCount=()=>work().fans.filter(f=>f.wait).length;
function storeDB(){try{localStorage.setItem(storageKey,JSON.stringify(db));return true}catch{toast('Изменения доступны до закрытия страницы. Проверьте доступ к хранилищу браузера.');return false}}
function record(t,obj=''){let d=work();d.journal.unshift({u:cur(),t,obj,h:currentTime()});d.journal=d.journal.slice(0,180);storeDB()}
function resetView(k){Object.assign(ui,{view:k,tab:0,planOnly:false,unseen:false,drawer:'',pop:'',modal:'',side:false,filter:'Все',search:'',queue:'Все',return:'',detail:'Профиль',mini:false,translate:false,stat:0,report:0,day:now,week:0,slice:0,sort:0,drawerTab:0,edit:null});}
function go(k,patch={}){if(!allowed(k))return toast('Раздел недоступен для этой роли');resetView(k);Object.assign(ui,patch);render(true)}
function newSession(){if(!ready(cur()))db.model=profilesHere()[0];ui.selected=isOp()?Math.max(0,work().fans.findIndex(f=>f.owner===cur())):0;ui.period=7;resetView(cfg().start)}
newSession()
