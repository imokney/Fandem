const dfields=v=>row(field('Дата',input('date',v.date,'','date'))+field('Время',input('hour',v.h,'','time')),'split');
const pickMedia=j=>select('album',work().media.map((m,i)=>[i,m.name+' · '+usd(m.price)]),j,'Альбом');
const scheduled=()=>[...work().posts.map((p,id)=>({...p,id})),...(allowed('campaigns')?work().campaigns.map((p,id)=>({...p,id,mass:true})):[])].sort((a,b)=>(a.date+a.h).localeCompare(b.date+b.h));
const editContent=()=>lead()||role()===3;
function vault(){
 let ls=work().media.map((m,i)=>({...m,i})).filter(m=>(!ui.tab||m.star)&&matches(m.name));
 return wrap(head('Медиатека',editContent()?primary('media','Новый альбом','Plus'):isOp()?minor('go:inbox','К чатам','MessagesSquare'):'')+between(tabs(['Все альбомы','Избранное'],ui.tab),search('Название альбома'),'wrap')+
 `<div class="vaultgrid">${ls.map(m=>`<article class="card albumcard">${btn('media:'+m.i,photo(m.i,'')+'<span>'+ic('Images',15)+m.n+'</span>','albumphoto') }${ib('star:'+m.i,'Star','В избранное','star '+(m.star?'lit':''))}${between(unit(safe(m.name),m.n+' фото · от '+usd(m.min)),'<b>'+usd(m.price)+'</b>','albuminfo')}${btn('media:'+m.i,'','stretch','','Открыть '+m.name)}</article>`).join('')}</div>`+(!ls.length?empty('Альбомы не найдены'):''))
}
function dateBtn(n){
 let dt=dateAt(n),items=scheduled().filter(t=>t.date===dt);
 return btn('date:'+dt,`<span>${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][((n+4)%7+7)%7]}</span><b>${+dt.slice(-2)}</b><div class="dots">${items.map(i=>'<i class="d'+i.s+'"></i>').join('')}</div>`,'dateBtn '+(dt===ui.day?'chosen':dt===now?'today':''),'',fmtDate(dt,true))
}
function calendar(){
 let first=ui.week*7-4,all=scheduled(),items=all.filter(p=>ui.tab===0?p.date===ui.day:ui.tab===1?p.s===1:ui.planOnly?p.s===2:p.s!==3);
 let days=Array.from({length:7},(_,i)=>dateBtn(first+i)).join('');
 let html=items.map(p=>btn((p.mass?'campaign:':'post:')+p.id,`<div class="datecol"><b>${p.h}</b>${sub(fmtDate(p.date))}</div>${photo(p.j,'bigthumb')}${unit(safe(p.t),(p.mass?'Рассылка':'Публикация')+' · '+safe(work().media[p.j].name))}${grow}${statusTag(p.s)}${ic('ChevronRight',16)}`,'postrow')).join('');
 return wrap(head('Календарь',editContent()?primary('post','Публикация','Plus'):'')+card('',between(tabs(['По дням','На согласовании','План'],ui.tab),minor('today','Сегодня'),'toolbar')+(ui.tab===0?`<div class="weekwrap">${row(ib('week:-1','ChevronLeft','Предыдущая неделя')+'<b>'+fmtDate(dateAt(first))+' – '+fmtDate(dateAt(first+6),true)+'</b>'+ib('week:1','ChevronRight','Следующая неделя'),'between')}<div class="week">${days}</div></div>`:'')+(html||empty('Записей нет','',editContent()?minor('post','Запланировать публикацию','CalendarPlus'):'')))+card('Ближайшие материалы',`<div class="strip">${all.filter(p=>p.s!==3).slice(0,5).map(p=>btn((p.mass?'campaign:':'post:')+p.id,photo(p.j,'')+unit(safe(p.t),fmtDate(p.date)+' · '+p.h),'striptile')).join('')}</div>`))
}
function reach(seg,j){
 let all=ids().filter(i=>[true,work().fans[i].vip,!work().ledger.some(o=>o.i===i&&o.v>0&&o.date>=dateAt(-6)),work().fans[i].wait>0][seg]);
 let list=all.filter(i=>medState(j,work().fans[i])[0]==='Новое');
 return {total:all.length,list}
}
function campaigns(){
 let list=work().campaigns.map((v,id)=>({...v,id})).filter(c=>[true,c.s===0,c.s===2,c.s===3][ui.tab]&&matches(c.t));
 return wrap(head('Рассылки',primary('campaign','Новая рассылка','Plus'))+card('',between(tabs(['Все','Черновики','По расписанию','Завершены'],ui.tab),search('Название'),'toolbar')+table(['Кампания','Сегмент','Дата','Статус',''],list.map(v=>['campaign:'+v.id,row(photo(v.j)+unit(safe(v.t),safe(work().media[v.j].name))),segments[v.seg],fmtDate(v.date)+' · '+v.h,v.s===3?cap('Отправлено','green'):statusTag(v.s),ic('ChevronRight',16)])))+info('Перед запуском проверяем получателей. Уже отправленные и частично купленные наборы исключаются из рассылки.'))
}
function scripts(){
 let list=work().scripts.map((v,i)=>({...v,i})).filter(v=>matches(v.t+' '+v.body));
 return wrap(head('Шаблоны',primary('script','Создать шаблон','Plus'))+search('Найти по названию или тексту')+`<div class="twogrid">${list.map(v=>card(safe(v.t),`<div class="padded copytext">${safe(v.body)}</div>`+row(minor('copyScript:'+v.i,'Скопировать','Copy')+(allowed('inbox')?link('use:'+v.i,'Вставить в чат'):''),'scriptfoot'),ib('script:'+v.i,'PenLine','Изменить'))).join('')}</div>`+(!list.length?empty('Нет подходящих шаблонов'):''))
}
const events=['Новая подписка','Ждёт ответа 15 минут','Первая покупка'],effects=['Подготовить приветствие','Создать задачу','Добавить метку «Покупатель»'];
function rules(){
 return wrap(head('Автоматизации',primary('rule','Новое правило','Plus'))+work().rules.map((r,i)=>card(safe(r.t),between(row(cap(events[r.ev],'purple')+ic('ChevronRight')+cap(effects[r.act]),'wrap'),row(minor('try:'+i,'Проверить','Play')+ib('rule:'+i,'Pencil','Изменить')),'wrap padded'),row(sub(r.on?'Включено':'Выключено')+check('ruleon:'+i,r.on,'Активность правила')))).join('')+info('Проверка моделирует срабатывание правила. Фоновые процессы в демо отключены.'))
}
function previewReach(){
 let {list,total}=reach(+vs('seg'),+vs('album'));$('#audience').innerHTML=info('Получателей после проверки · '+list.length+' из '+total+'. Исключено повторов · '+(total-list.length))+sub(list.slice(0,4).map(i=>work().fans[i].name).join(', ')+(list.length>4?' и ещё '+(list.length-4):''))
}
function studioModal(){
 let i=ui.edit,d=work(),add=i<0;
 switch(ui.modal){
 case 'media':{
 let m=add?{name:'',price:25,min:20,n:1,img:'m0'}:d.media[i],editable=editContent();
 if(!editable)return [m.name,photo(i,'bigphoto')+detail('Фотографии',m.n)+detail('Стоимость',usd(m.price))+detail('Минимальная цена',usd(m.min)),minor('close','Закрыть')+(isOp()?primary('openinchat','В текущий чат'):'')];
 return [add?'Создать альбом':'Альбом',add?field('Обложка из демогалереи',select('cover',baseMedia.map(([n,k])=>[k,n]),m.img))+field('Своя обложка',input('upload','','','file','accept="image/png,image/jpeg,image/webp"'),'Сохранится в браузере в уменьшенном виде.')+field('Количество фото',input('count',m.n,'','number','min="1" max="200"')):photo(i,'bigphoto')+sub(m.n+' фото · '+d.fans.filter(f=>f.bought.includes(i)).length+' покупателей'),footer('savemedia')].map((s,k)=>k===1?s+field('Название альбома',input('title',m.name))+row(field('Цена, $',input('cost',m.price,'','number'))+field('Минимум, $',input('min',m.min,'','number')),'split'):s);
 }
 case 'post':{
 let p=d.posts[i]||{t:'',j:0,date:ui.day,h:'20:00',s:0},approve=lead()||role()===4,editable=editContent()&&p.s!==3;
 let act=editable?primary('savepost:'+(p.s===2?'2':'0'),p.s===2?'Сохранить':'В черновики'):minor('close','Закрыть');
 if(editable&&p.s===0)act+=minor('savepost:1','На согласование');
 if(p.s===1&&approve)act=minor('savepost:0','Вернуть')+primary('savepost:2','Одобрить','Check');
 if(p.s===2&&editable)act=minor('savepost:0','В черновики')+act;
 return [add?'Новая публикация':'Публикация',statusTag(p.s)+(editable?field('Название',input('title',p.t,'Название публикации'))+field('Альбом',pickMedia(p.j))+dfields(p)+field('Текст публикации',area('body',p.body||'','Добавьте подпись')):unit(safe(p.t),fmtDate(p.date)+' · '+p.h)+safe(p.body||''))+photo(p.j,'bigphoto previewpic'),act]
 }
 case 'campaign':{
 let v=d.campaigns[i]||{t:'',body:'',date:dateAt(1),h:'19:00',seg:0,j:0,s:0};
 if(v.s===3)return [v.t,photo(v.j,'bigphoto')+safe(v.body)+detail('Аудитория',segments[v.seg])+detail('Отправка',fmtDate(v.date)+' · '+v.h),footer('duplicatecampaign','Создать копию')];
 return [add?'Новая рассылка':'Изменить рассылку',field('Название',input('title',v.t))+field('Сегмент',select('seg',segments.map((t,j)=>[j,t]),v.seg))+field('Альбом',pickMedia(v.j))+'<div id="audience" class="vert tight"></div>'+field('Сообщение',area('body',v.body))+dfields(v),minor('savecamp:0','В черновики')+primary('savecamp:2','Запланировать')]}
 case 'script':{let v=d.scripts[i];return [add?'Новый шаблон':'Изменить шаблон',field('Название',input('title',v?.t))+field('Текст ответа',area('body',v?.body)),footer('savescript')]}
 case 'rule':{let v=d.rules[i]||{t:'',ev:0,act:0};return [add?'Новое правило':'Правило',field('Название',input('title',v.t))+field('Событие',select('ev',events.map((s,i)=>[i,s]),v.ev))+field('Действие',select('effect',effects.map((s,i)=>[i,s]),v.act)),footer('saverule')]}
 case 'try':{let r=d.rules[i];return [r.t,fanLabel(0,events[r.ev])+detail('Результат',r.on?'Правило сработает':'Правило выключено')+info(r.on?[safe(d.scripts[4].body),'Задача «Ответить '+d.fans[0].name+'» будет назначена оператору.','В карточке появится метка «Покупатель».'][r.act]:'Включите правило, чтобы увидеть результат.'),minor('close','Закрыть')]}
 }
}
Object.assign(appScreens,{vault,calendar,campaigns,scripts,rules});
