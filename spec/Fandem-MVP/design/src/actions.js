function toggle(list,i){let k=list.indexOf(i);if(k<0)list.push(i);else list.splice(k,1)}
function moveWidget(n,dest){
 let l=cfg().widgets,i=l.indexOf(n);if(i<0||dest<0||dest>=l.length)return;
 l.splice(i,1);l.splice(dest,0,n);cfg().mode=-1;storeDB();render()
}
function pickChat(i){
 if(!allowed('inbox'))return;
 ui.selected=i;cf().unread=false;storeDB();
 if(ui.view!=='inbox'){go('inbox');return}
 Object.assign(ui,{list:false,profile:false,detail:'Профиль',unseen:false,modal:'',drawer:'',pop:''});
 render();$('.thread').scrollTop=$('.thread').scrollHeight;$('.bio').scrollTop=0;$('.convo.selected')?.scrollIntoView({block:'nearest'});
}
function nextChat(step=1){let l=filtered();if(!l.length)return toast('Нет подходящих диалогов');pickChat(l[(Math.max(-1,l.indexOf(ui.selected))+step+l.length)%l.length])}
function saveCSV(name,rows){
 const quote=x=>{let s=String(x??'');if(typeof x==='string'&&/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
 const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(quote).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const node=document.createElement('a');node.href=url;node.download='Fandem-'+name+'.csv';node.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
async function clipboard(t){try{await navigator.clipboard.writeText(t);toast('Скопировано')}catch{window.prompt('Скопируйте текст',t)}}
function changeAccount(i){if(!profilesHere().includes(i))return;db.model=i;newSession();storeDB();render(true)}
function saveItem(field,v,t){if(ui.edit<0)work()[field].unshift(v);else work()[field][ui.edit]=v;record(t,v.t||v.name||'');ui.search='';closeOverlay();render();toast('Сохранено в демо')}
function complete(t,obj='',msg=''){record(t,obj);closeOverlay();render();toast(msg||t)}
function saveCustom(msg=''){storeDB();render();if(msg)toast(msg)}
function route(action){
 let [a,b,z]=action.split(':'),i=+b,u=cur(),d=work(),s=cfg(),f=cf(),k=ui.edit,t=val('title'),body=val('body'),date=val('date'),h=val('hour'),j=+vs('album');
 const missing=()=>toast('Заполните все обязательные поля');
 switch(a){
 case 'go':return go(b);
 case 'pop':closeOverlay();ui.pop=b;ui.side=false;paint();$('.menu-shade')?.remove();overlay();return;
 case 'modal':return modal(b);
 case 'drawer':if(b==='widgets'||b==='menuset'){drawer('custom');ui.drawerTab=b==='widgets'?1:2;overlay()}else drawer(b);return;
 case 'menu':ui.side=true;render();return;
 case 'closemenu':ui.side=false;render();return;
 case 'close':return closeOverlay();
 case 'as':db.actor=i;newSession();storeDB();render(true);return;
 case 'model':return changeAccount(i);
 case 'accountHome':case 'accountChat':changeAccount(i);return go(a==='accountHome'?'home':'inbox');
 case 'member':case 'fan':drawer(a,i);return;
 case 'permission':{
 let m=+z;if(role()!==0||![1,2,3,4].includes(i))return;
 let l=db.access[i];if(l.includes(m)&&l.length<2)return toast('Оставьте сотруднику хотя бы один аккаунт');
 toggle(l,m);if(!l.includes(m)){
 let w=db.spaces[m];w.active=w.active.filter(n=>n!==i);w.fans.filter(g=>g.owner===i).forEach(g=>g.owner=null);
 }
 record('Изменён доступ',people[i].name+' · '+profiles[m][0]);render();return}
 case 'theme':s.theme=s.theme==='dark'?'light':'dark';return saveCustom();
 case 'fold':s.fold=!s.fold;return saveCustom();
 case 'customtab':ui.drawerTab=i;return overlay();
 case 'preset':ui.mini=false;ui.profile=false;db.cfg[u]={...defaults(u,i),theme:s.theme,motion:s.motion??0,accent:s.accent,compact:s.compact,alerts:s.alerts,fold:s.fold,start:s.start};return saveCustom();
 case 'aid':s.aids[i]=!s.aids[i];s.mode=-1;if(i===2){ui.mini=false;ui.profile=false}return saveCustom();
 case 'widget':toggle(s.widgets,i);s.mode=-1;return saveCustom();
 case 'metricToggle':if(s.metrics.includes(i)&&s.metrics.filter(k=>role()!==4||k!==2).length<2)return toast('Последнюю карточку можно скрыть вместе со сводкой');toggle(s.metrics,i);s.mode=-1;return saveCustom();
 case 'up':case 'down':return moveWidget(i,s.widgets.indexOf(i)+(a==='up'?-1:1));
 case 'hide':toggle(s.hidden,b);s.mode=-1;return saveCustom();
 case 'saveLayout':return modal('saveLayout');
 case 'storeLayout':{let name=val('layoutname');if(!name)return missing();db.layouts||={};let records=(db.layouts[u]||=[]);if(records.some(r=>r.name===name))return toast('Выберите другое имя');records.push({name,config:structuredClone(s)});drawer('custom');return saveCustom('Раскладка сохранена')}
 case 'applyLayout':db.cfg[u]=structuredClone(db.layouts[u][i].config);ui.mini=false;ui.profile=false;return saveCustom('Раскладка применена');
 case 'removeLayout':return modal('dropLayout',i);
 case 'delLayout':db.layouts[u].splice(k,1);drawer('custom');return saveCustom('Раскладка удалена');
 case 'restore':ui.mini=false;ui.profile=false;db.cfg[u]=defaults(u);return saveCustom('Стандартный вид восстановлен');
 case 'motion':s.motion=i;saveCustom();motion.preview();return;
 case 'replay':motion.preview();return;
 case 'colorMode':s.theme=i?'dark':'light';return saveCustom();
 case 'color':s.accent=colors[i];return saveCustom();
 case 'alerts':case 'compact':s[a]=!s[a];return saveCustom();
 case 'seen':db.seen[cur()+':'+db.model]=true;closeOverlay();return saveCustom('Прочитано');
 case 'reset':db=fresh();newSession();saveCustom('Демо восстановлено');return;
 case 'loss':d.loss=!d.loss;return saveCustom();
 case 'offline':d.disconnect=!d.disconnect;return complete(d.disconnect?'Связь прервана':'Связь восстановлена',md()[0]);
 case 'sync':d.disconnect=false;d.updated=currentTime();return complete('Данные демо обновлены');
 case 'tab':ui.planOnly=false;ui.tab=i;render();return;
 case 'jump':
 if(['mine','mywait','free','waiting'].includes(b))return go('inbox',{queue:filters[({mine:2,mywait:6,free:5,waiting:1})[b]],list:window.innerWidth<981});
 if(['sales','refund','total'].includes(b)){ui.tab={sales:1,refund:2,total:0}[b];ui.search='';return render()}
 if(['planned','review'].includes(b))return go('calendar',{tab:b==='planned'?2:1,planOnly:b==='planned'});
 return go(b);
 case 'metric':case 'drill':case 'stream':case 'streamAlbum':case 'by':ui.breakdown=a;return drawer('breakdown',i);
 case 'receipt':return modal('receipt',b);
 case 'chat':return pickChat(i);
 case 'queue':ui.list=!ui.list;ui.profile=false;return render();
 case 'clearqueue':ui.search='';ui.queue='Все';return render();
 case 'filterchat':ui.queue=vs('queue');ui.sort=+vs('sort');closeOverlay();return render();
 case 'q':ui.queue=filters[i];render();if($('.convos'))$('.convos').scrollTop=0;return;
 case 'next':return nextChat();
 case 'detail':ui.detail=['Профиль','Медиа','История'][i];render();$('.bio').scrollTop=0;return;
 case 'profile':ui.mini=false;ui.profile=!ui.profile;return render();
 case 'hideprofile':ui.mini=true;ui.profile=false;return render();
 case 'vaultpick':ui.mini=false;ui.profile=true;ui.detail='Медиа';ui.unseen=false;render();$('.bio').scrollTop=0;return;
 case 'unseen':ui.unseen=!ui.unseen;return render();
 case 'translate':ui.translate=!ui.translate;return render();
 case 'note':$('#note').focus();return;
 case 'savetags':f.tags=[...new Set(val('tags').split(',').map(t=>t.trim()).filter(Boolean))].slice(0,8);f.vip=!!+vs('vip');return complete('Метки обновлены',f.name);
 case 'claim':if(f.owner!==null||!own())return;f.owner=u;return complete('Чат назначен вам',f.name);
 case 'release':case 'handoff':{
 let next=a==='release'?null:+vs('u'),memo=val('memo');if(!memo&&a==='handoff')return toast('Добавьте заметку для коллеги');
 if(!canWrite()||next!=null&&(!ready(next)||!d.active.includes(next)))return toast('Оператор сейчас недоступен');
 f.hand=memo?who().name+' · '+memo:'';f.owner=next;return complete(next==null?'Возврат в очередь':'Передача чата',f.name+' · '+statusOwner(f))}
 case 'insert':case 'hint':case 'use':{
 if(!canWrite())return toast('Сначала возьмите диалог в работу');
 let dr=draft();dr.t=(dr.t+' '+(a==='hint'?hintText(i):d.scripts[i].body)).trim();storeDB();closeOverlay();if(a==='use')go('inbox');else render();$('#message')?.focus();return}
 case 'send':return submitMessage(false);
 case 'confirmSend':return submitMessage(true);
 case 'reconcile':if(!f.pending)return;if(d.disconnect)return toast('Восстановите соединение в меню «Нет связи»');acceptMessage(f.pending);return complete('Отправка подтверждена',f.name);
 case 'album':return modal('album',i);
 case 'openinchat':go('inbox');return modal('album',k);
 case 'attach':{
 let [tag,cl,n]=medState(k),m=d.media[k];if(!canWrite()||['Куплено','Отправлено'].includes(tag))return;
 Object.assign(draft(),{v:m.price,j:k,n:m.n-n});ui.profile=false;closeOverlay();storeDB();render();$('#message')?.focus();return}
 case 'unlink':draft().j=-1;draft().n=0;storeDB();return render();
 case 'task':case 'taskchat':case 'taskfan':ui.taskFan=a==='task'?null:a==='taskchat'?ui.selected:i;return modal('task',a==='task'&&b!=null?i:-1);
 case 'savetask':{
 if(!t||!date||!h)return missing();let user=lead()?+vs('u'):u;db.seen[user+':'+db.model]=false;
 return saveItem('tasks',{t,date,h,done:d.tasks[k]?.done||false,u:user,i:k<0?ui.taskFan:d.tasks[k].i},'Задача сохранена')}
 case 'done':{let v=d.tasks[i];v.done=!v.done;return complete(v.done?'Задача выполнена':'Задача возобновлена',v.t)}
 case 'media':case 'post':case 'script':case 'campaign':case 'rule':case 'try':case 'rota':case 'link':modal(a,b==null?-1:i);if(a==='campaign'&&$('#audience'))previewReach();return;
 case 'star':d.media[i].star=!d.media[i].star;storeDB();return render();
 case 'savemedia':{
 let min=+val('min'),price=+val('cost'),n=k<0?+val('count'):d.media[k].n;
 if(!t||!Number.isInteger(price)||!Number.isInteger(min)||!(min>0&&price>=min&&price<=9999)||!Number.isInteger(n)||n<1||n>200)return toast('Проверьте название, число фото и цены. Минимум не может быть выше цены.');
 if(ui.loading)return toast('Дождитесь загрузки обложки');
 let old=k<0?{img:ui.picture||vs('cover'),star:false,ids:Array.from({length:n},(_,i)=>'custom-'+Date.now()+'-'+i)}:d.media[k];
 ui.tab=0;if(k<0){d.media.push({...old,name:t,min,price,n});ui.search='';return complete('Альбом добавлен',t)}
 return saveItem('media',{...old,name:t,price,min,n},'Альбом обновлён')}
 case 'savepost':{
 let p=d.posts[k];if(!editContent()&&p?.s!==1)return;
 let v=editContent()?{t,body,date,h,j,s:i}:{...p,s:i};if(!v.t||!v.date||!v.h)return missing();
 ui.tab=0;ui.day=v.date;ui.week=Math.floor(((Date.parse(v.date+'T12:00:00Z')-fixed)/day+4)/7);
 if(i===1)db.seen['5:'+db.model]=false;return saveItem('posts',v,['Создан черновик','Отправлено на согласование','Публикация одобрена'][i])}
 case 'savecamp':{
 let seg=+vs('seg');if(!t||!date||!h||!body)return missing();if(i===2&&!reach(seg,j).list.length)return toast('Нет подходящих получателей. Выберите другой альбом или сегмент.');
 ui.tab=0;return saveItem('campaigns',{t,j,seg,body,date,h,s:i},i===2?'Рассылка запланирована':'Черновик сохранён')}
 case 'duplicatecampaign':{let v={...d.campaigns[k],s:0,date:dateAt(1),t:d.campaigns[k].t+' · копия'};d.campaigns.unshift(v);ui.tab=0;return complete('Черновик создан',v.t)}
 case 'savescript':if(!t||!body)return missing();return saveItem('scripts',{t,body},'Обновлены шаблоны');
 case 'copyScript':return clipboard(d.scripts[i].body);
 case 'ruleon':d.rules[i].on=!d.rules[i].on;return complete(d.rules[i].on?'Включено':'Выключено',d.rules[i].t);
 case 'saverule':if(!t)return missing();return saveItem('rules',{t,ev:+vs('ev'),act:+vs('effect'),on:d.rules[k]?.on||false},'Правило сохранено');
 case 'copyLink':return clipboard('https://fandem.example/'+d.links[i].slug);
 case 'savelink':{let slug=val('slug'),cost=+val('cost');if(!t||!slug||cost<0||!/^[a-zA-Z0-9_-]+$/.test(slug)||d.links.some((v,i)=>i!==k&&v.slug===slug))return toast('Укажите уникальный адрес латиницей, название и расходы.');
 return saveItem('links',{click:0,join:0,rev:0,...d.links[k],t,slug,cost},'Ссылка сохранена')}
 case 'week':ui.week+=i;ui.day=dateAt(ui.week*7-4);return render();
 case 'date':ui.day=b;return render();
 case 'today':ui.tab=0;ui.day=now;ui.week=0;return render();
 case 'start':if(!isOp()||own())return;d.active.push(u);if(!d.rota.some(r=>r.who===u&&r.date===now))d.rota.push({who:u,date:now,from:'16:00',to:'23:59'});return complete('Смена открыта',who().name);
 case 'stop':d.active=d.active.filter(n=>n!==u);d.fans.filter(f=>f.owner===u).forEach(f=>f.owner=null);return complete('Смена завершена',who().name);
 case 'saverota':{let from=val('from'),to=val('to'),user=+vs('u');if(!from||!to||!date||from>=to)return toast('Укажите дату и время окончания позже начала');
 if(d.rota.some((r,i)=>k!==i&&r.who===user&&r.date===date&&r.to>from&&r.from<to))return toast('Интервал пересекается со сменой этого оператора');ui.tab=0;return saveItem('rota',{date,from,to,who:user},'Расписание обновлено')}
 case 'saverate':if(!val('rate')||+val('rate')>100||+val('rate')<0)return toast('Ставка от 0 до 100%');d.rate=+val('rate');return complete('Ставка изменена',d.rate+'%');
 case 'applyimport':{let id='TEST-'+db.model;if(d.ledger.some(t=>t.id===id)){closeOverlay();return toast('Операция уже загружена. Новых строк нет.')}d.ledger.push({id,date:now,v:15,j:null,i:0,type:2,by:2,h:currentTime()});ui.tab=0;ui.search='';return complete('Операция добавлена',id)}
 case 'exportMoney':return saveCSV('sales',[['ID','Дата','Тип','Подписчик','USD'],...moneyOps().map(o=>[o.id,o.date,opTitle(o),d.fans[o.i].name,o.v])]);
 case 'exportStats':return saveCSV('stats',[['Дата','Доход','Подписчики','Сообщения','Покупки'],...daily().map((t,i)=>[t.date,...defs.map((v,k)=>series(k)[i][1])])]);
 case 'exportAudit':return saveCSV('audit',[['Время','Оператор','Действие','Объект'],...d.journal.map(t=>[t.h,people[t.u].name,t.t,t.obj])]);
 case 'exportFans':return saveCSV('fans',[['Имя','Месяцы','Сумма','Покупки'],...filtered().map(i=>[d.fans[i].name,d.fans[i].months,net(i),purchases(i)])]);
 default:console.error('Неизвестное действие',a)
 }
}
document.addEventListener('click',e=>{let el=e.target.closest('[data-a]');if(!el||el.disabled)return;if(el.dataset.a.startsWith('media')){ui.picture=null;ui.loading=false}motion.click(el,e)});
document.addEventListener('input',e=>{
 let t=e.target;if(t.id==='message'){draft().t=t.value;storeDB();$('.send').disabled=!t.value.trim()&&draft().j<0}
 if(t.id==='note'){cf().note=t.value;storeDB()}
 if(t.id==='price'){draft().v=+t.value;storeDB()}
 if(t.id==='search'){ui.search=t.value;let pos=t.selectionStart;render();$('#search')?.focus();$('#search')?.setSelectionRange(pos,pos)}
});
document.addEventListener('change',async e=>{
 let t=e.target,v=t.value;
 switch(t.dataset.s){
 case 'period':ui.period=+v;render();break;
 case 'stat':ui.stat=+v;render();break;
 case 'homepage':cfg().start=v;storeDB();toast('Стартовый раздел · '+pages[v][0]);break;
 case 'seg':case 'album':if($('#audience'))previewReach();if($('.previewpic'))$('.previewpic').src=photos[work().media[+v].img]||work().media[+v].img;break
 }
 if(t.id==='upload'&&t.files[0]){
 ui.loading=true;try{
 const bitmap=await createImageBitmap(t.files[0]),can=document.createElement('canvas'),s=Math.min(1,640/Math.max(bitmap.width,bitmap.height));can.width=Math.round(bitmap.width*s);can.height=Math.round(bitmap.height*s);can.getContext('2d').drawImage(bitmap,0,0,can.width,can.height);bitmap.close();if(t.isConnected)ui.picture=can.toDataURL('image/webp',.8)
 }catch{t.value='';toast('Не удалось открыть изображение')}finally{ui.loading=false}
 }
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(ui.modal||ui.drawer||ui.pop)closeOverlay();else{ui.list=ui.profile=ui.side=false;render()}return}
 if(e.key==='Enter'&&e.target.matches('tr[data-a]')){route(e.target.dataset.a);return}
 if(ui.modal||ui.drawer||ui.pop)return;
 if(e.key==='Enter'&&!e.shiftKey&&e.target.id==='message'&&!e.isComposing){e.preventDefault();submitMessage()}
 if(ui.view==='inbox'&&aid(9)&&e.altKey&&['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();nextChat(e.key==='ArrowDown'?1:-1)}
});
let dragging=null;
document.addEventListener('dragstart',e=>{let t=e.target.closest('[data-order]');if(t&&t.draggable){dragging=+t.dataset.order;e.dataTransfer.setData('text/plain',String(dragging))}});
document.addEventListener('dragover',e=>{if(dragging!=null&&e.target.closest('[data-order]'))e.preventDefault()});
document.addEventListener('drop',e=>{let t=e.target.closest('[data-order]');if(t&&dragging!=null){e.preventDefault();moveWidget(dragging,cfg().widgets.indexOf(+t.dataset.order))}dragging=null});
document.addEventListener('dragend',()=>dragging=null);
render(true);
