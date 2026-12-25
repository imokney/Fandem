const filters=['Все','Ждут','Мои','VIP','Непрочитанные','Без оператора','Мои без ответа','На сверке'];
function filtered(){
 const a=ids().filter(i=>{let f=work().fans[i];return matches(f.name+' '+f.tags.join(' '))&&([true,!!f.wait,f.owner===cur(),f.vip,f.unread,f.owner===null,f.owner===cur()&&f.wait,f.pending][Math.max(0,filters.indexOf(ui.queue))])});
 return a.sort((a,b)=>{let x=work().fans[a],y=work().fans[b];return [y.wait-x.wait,net(b)-net(a),x.name.localeCompare(y.name)][ui.sort]})
}
function draft(){let f=cf();return f.draft[cur()]||={t:'',j:-1,v:0,n:0}}
const statusOwner=f=>f.owner==null?'Без оператора':f.owner===cur()?'Вы':people[f.owner].name;
const lastLine=f=>f.log.length?f.log.at(-1).t||'Альбом · '+work().media[f.log.at(-1).j].name:f.phrases[2];
function convos(){
 return filtered().map(i=>{
 let f=work().fans[i],dr=f.draft[cur()],last=f.log.at(-1);
 let what=dr&&(dr.t||dr.j>=0)?'Черновик · '+(dr.t||work().media[dr.j].name):last?(last.u===cur()?'Вы':people[last.u].name)+' · '+lastLine(f):lastLine(f);
 return btn('chat:'+i,fanAv(i,39)+`<div class="grow">${between('<b>'+f.name+(f.vip&&aid(1)?' '+cap('VIP','purple'):'')+'</b>',aid(0)?sub(usd(net(i))):'')}<div class="preview">${safe(what)}</div>${between(row((f.unread?'<i class="dot"></i>':'')+statusOwner(f),'tight'),'<span class="'+(f.pending||f.wait>5?'orangeText':!f.wait?'textok':'')+'">'+(f.pending?'Нужна сверка':f.wait?f.wait+' мин':'Отвечено')+'</span>','meta')}</div>`,'convo '+(i===ui.selected?'selected':''),'',f.name+' · '+what)
 }).join('')||empty('Диалогов нет','Попробуйте другой фильтр.',link('clearqueue','Сбросить'))
}
function queue(){
 let extra=filters.indexOf(ui.queue)>3;
 return `<aside class="queue">${between(row('<h2>Входящие</h2>'+cap(filtered().length)),row(ib('modal:chatfilter','ListFilter','Фильтры и сортировка',extra?'selected':'')+ib('queue','X','Закрыть список','onlySm'),'tight'),'inhead')}<div class="searchwrap">${search('Поиск по имени или тегу')}</div>${tabs(['Все','Ждут '+pendingCount(),'Мои','VIP'],filters.indexOf(ui.queue),'q','qfilters')}${extra?btn('clearqueue',safe(ui.queue),'active slim','X'):''}<div class="convos">${convos()}</div>${between(sub(['По ожиданию','По сумме','По имени'][ui.sort]),link('next','Следующий'),'qfoot')}</aside>`
}
const localTime=n=>{let t=18*60+33-n;return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')};
function medState(j,f=cf()){
 let m=work().media[j],known=new Set(f.bought.flatMap(k=>work().media[k].ids));
 let overlap=m.ids.filter(k=>known.has(k)).length;
 return f.bought.includes(j)||overlap===m.n?['Куплено','green',m.n]:f.sent.includes(j)?['Отправлено','purple',overlap]:overlap?[overlap+' повтора','orange',overlap]:['Новое','',0]
}
function vaultGrid(all=false){
 return `<div class="tiles">${work().media.map((m,j)=>{let [t,c]=medState(j);if(!all&&j>3||all&&ui.unseen&&t!=='Новое')return '';return btn('album:'+j,`<div class="cover">${photo(j,'')}${cap(t,c)}</div>${between('<b>'+safe(m.name)+'</b>',sub(usd(m.price)))}`,'tile')}).join('')||empty('Новых альбомов нет')}</div>`
}
function message(t,h,own=false){return `<div class="msg ${own?'out':''}"><div class="bubble">${safe(t)}</div><time>${h}</time></div>`}
function albumMsg(j,cost,n,h,bought){
 let m=work().media[j];return `<div class="msg out">${btn('album:'+j, (j===1?img('photo',''):photo(j,''))+between(unit(safe(m.name),n+' фото · '+h),cap((bought?'Куплено':'Отправлено')+' · '+usd(cost),bought?'green':'purple')),'albummsg')}</div>`;
}
function timeline(){
 let f=cf(),k=f.pack,m=work().media[k],off=ui.translate&&aid(6)?3:0,t=f.phrases,w=contacts[ui.selected%7][7]||12;
 return `<div class="thread"><div class="day">${off?'Перевод на русский · пример':'Сегодня'}</div>${message(t[off],localTime(w+16))}${message(t[off+1],localTime(w+11),true)}${albumMsg(k,m.price,m.n,localTime(w+9),f.bought.includes(k))}${message(t[off+2],localTime(w))}${!contacts[ui.selected%7][7]?message(off?'Спасибо!':'Thank you!',localTime(4),true):''}${f.log.map(l=>(l.j>=0?albumMsg(l.j,l.v,l.n,l.h,f.bought.includes(l.j)):'')+(l.t?message(l.t,l.h,true):'')).join('')}</div>`
}
function canWrite(){return lead()||isOp()&&own()&&cf().owner===cur()}
function composer(){
 let f=cf(),dr=draft();
 if(f.pending)return between(info('Подтверждение потеряно. Проверьте отправку.',true),primary('reconcile','Сверить'),'wrap');
 if(isOp()&&!own())return between(sub('Чтобы отвечать, начните смену.'),primary('start','Начать смену'));
 if(!canWrite())return f.owner==null?between(sub('Диалог в общей очереди'),primary('claim','Взять чат')):between(sub('Чат ведёт '+statusOwner(f)),minor('taskchat','Создать задачу'));
 let m=work().media[dr.j];
 let attach=m?row(photo(dr.j)+unit(safe(m.name),dr.n+' фото · от '+usd(m.min))+grow+'$'+input('price',dr.v,'','number','min="1" max="9999" aria-label="Цена"')+ib('unlink','X','Убрать альбом'),'attach'):'';
 return `<div class="route">${md()[0]} · для ${f.name} ${lead()&&f.owner!=null?' · оператор '+statusOwner(f):''}</div><div class="composer">${attach}${area('message',dr.t,'Написать сообщение…',2)}${row(ib('vaultpick','Images','Добавить медиа')+(aid(7)?ib('modal:quick','Zap','Шаблоны'):'')+(aid(8)?ib('modal:ai','Sparkles','ИИ-подсказки','key'):'')+ib('taskchat','CalendarPlus','Напоминание')+grow+btn('send','<span>Отправить</span>','primary send','SendHorizontal','Отправить в демо',!m&&!dr.t.trim()?'disabled':''),'comptools')}</div>`
}
function profilePanel(){
 let f=cf(),i=ui.selected,k=['Профиль','Медиа','История'].indexOf(ui.detail);
 let profile=(aid(3)?`<div class="bioblock">${between(sub('Всего потратил'),cap('Подписан','green'))}<strong class="spent">${usd(net(i))}</strong>${between(unit(purchases(i),'Покупки'),unit(usd(Math.round(net(i)/Math.max(purchases(i),1))),'Ср. чек')+unit(f.months+' мес.','Вместе'),'figs')}</div>`:'')+
 `<div class="bioblock">${between('<b>Метки</b>',ib('modal:tags','Plus','Настроить метки','sm'))}${row((f.vip?cap('VIP','purple'):'')+f.tags.map(k=>cap(safe(k))).join('')||sub('Нет меток'),'wrap tight')}</div>`+
 (aid(4)?`<div class="bioblock">${between('<b>Заметки</b>',ib('note','PenLine','Редактировать заметку','sm'))}${area('note',f.note,'Заметка для команды',3)}</div>`:'')+
 (aid(5)?`<div class="bioblock">${between('<b>Медиатека</b>',link('vaultpick','Все '+work().media.length))}${vaultGrid()}</div>`:'');
 let media=`<div class="bioblock">${between('<b>Только новые</b>',check('unseen',ui.unseen,'Только новые'))}${vaultGrid(true)}</div>`;
 let history=`<div class="bioblock">${unit(f.name,'Отправки и покупки альбомов') }${[...new Set([...f.bought,...f.sent])].map(j=>{let [t,c]=medState(j);return btn('album:'+j,mLabel(j,t)+grow+usd(f.log.findLast(l=>l.j===j)?.v||work().media[j].price),'choice')}).join('')||empty('Пока нет покупок')}</div>`;
 return `<aside class="inspector">${row(tabs(['Профиль','Медиа','История'],k,'detail','under')+ib('hideprofile','X','Скрыть профиль','sm'),'profilehead')}<div class="bio">${[profile,media,history][k]}</div></aside>`
}
function inbox(){
 let f=cf();
 return `<div class="inbox ${ui.list?'liston':''} ${ui.profile?'profileon':''} ${!aid(2)||ui.mini?'noprofile':''}">${queue()}<section class="conversation">${row(ib('queue','Menu','Список чатов','onlySm')+fanAv(ui.selected,39)+unit(f.name+(aid(1)&&f.vip?' '+cap('VIP','purple'):''),(ui.selected<3?'В сети':'Был недавно')+' · '+statusOwner(f))+grow+(aid(6)?ib('translate','Languages','Перевести чат',ui.translate?'active':''):'')+((canWrite()&&!f.pending)?btn('modal:give','<span>Передать</span>','minor give','ArrowRightLeft','Передать чат'):'')+ib('profile','PanelRight','Профиль подписчика','panelopener'),'threadhead')}${f.hand?info('<b>Для команды</b> · '+safe(f.hand)):''}${timeline()}<div class="comppad">${composer()}</div></section>${profilePanel()}</div>`
}
function fans(){
 let list=filtered();
 return wrap(head('Подписчики',minor('exportFans','Экспорт CSV','Download'))+card('',between(tabs(['Все','Ждут ответа','Мои','VIP'],filters.indexOf(ui.queue),'q'),search('Имя или метка'),'toolbar')+table(['Подписчик','Метки','Покупки','Потратил','Подписка','Оператор',''],list.map(i=>{let f=work().fans[i];return ['fan:'+i,fanLabel(i,f.wait?'Ждёт '+f.wait+' мин':'Отвечено'),f.tags.map(t=>cap(safe(t))).join(' ')||'—',purchases(i),'<b>'+usd(net(i))+'</b>',f.months+' мес.',statusOwner(f),ib('chat:'+i,'MessagesSquare','Перейти в чат')]}))))
}
function submitMessage(confirmed=false){
 let f=cf(),d=draft(),m=work().media[d.j];if(!canWrite()||f.pending||!m&&!d.t.trim())return;
 if(m){
 if(!Number.isFinite(d.v)||d.v<m.min||d.v>9999||!Number.isInteger(d.v))return toast('Укажите целую цену от '+usd(m.min)+' до $9 999');
 if(work().disconnect)return toast('Платная отправка возможна только после восстановления связи');
 if(!confirmed)return modal('paid')
 }
 let l={...d,t:d.t.trim(),u:cur(),h:currentTime()};delete f.draft[cur()];
 let lost=work().loss||work().disconnect;work().loss=false;
 if(lost)f.pending=l;else acceptMessage(l);record(lost?'Нужна сверка':'Сообщение отправлено',f.name);closeOverlay();render(true);toast(lost?'Ждём подтверждения демоисточника':'Отправлено в демо')
}
function acceptMessage(l){let f=cf();f.log.push(l);f.pending=null;f.wait=0;f.unread=false;if(l.j>=0&&!f.sent.includes(l.j))f.sent.push(l.j);work().activity.at(-1).events++}
function chatModal(){
 let i=ui.edit,f=cf(),dr=draft(),d=work(),m=d.media[i];
 switch(ui.modal){
 case 'tags':return ['Метки подписчика',field('Метки через запятую',input('tags',f.tags.join(', '),'Фото, путешествия'))+field('Приоритет',select('vip',[[0,'Обычный'],[1,'VIP']],+f.vip)),footer('savetags')];
 case 'chatfilter':return ['Настройки очереди',field('Показать',select('queue',filters,ui.queue))+field('Порядок',select('sort',[[0,'Сначала дольше ждут'],[1,'По сумме покупок'],[2,'По имени']],ui.sort)),footer('filterchat','Показать')];
 case 'give':{let rest=d.active.filter(u=>u!==f.owner&&ready(u));return ['Передать чат',fanLabel(ui.selected,md()[0])+(rest.length?field('Кому передать',optU('u',rest[0],rest)):'')+field('Внутренняя заметка',area('memo',f.hand,'Что обещали подписчику?'))+sub('Заметка доступна только команде. Черновики остаются у их авторов.'),minor('release','В общую очередь')+(rest.length?primary('handoff','Передать'):'')]}
 case 'album':{let [tag,c,n]=medState(i),blocked=f.bought.includes(i)||f.sent.includes(i)||n>=m.n;
 return [m.name,photo(i,'bigphoto')+between(unit(f.name,m.n+' фото · '+usd(m.price)),cap(tag,c))+(n>0&&!blocked?info(n+' из '+m.n+' фото уже куплены в составе другого альбома. Исключим их из отправки.',true):blocked?info('Этот альбом уже '+(f.bought.includes(i)?'куплен.':'отправлен.')):sub('Вы сможете уточнить цену и проверить получателя.')),minor('close','Закрыть')+(!blocked&&canWrite()&&!f.pending?primary('attach','Добавить '+(m.n-n)+' фото'):'')]}
 case 'paid':{let k=d.media[dr.j];return ['Проверка отправки',fanLabel(ui.selected,'От '+md()[0])+mLabel(dr.j,dr.n+' фото')+detail('Цена для подписчика',usd(dr.v))+(dr.t?info(safe(dr.t)):'')+sub('Демонстрация. Сумма появится в доходах только после покупки.'),footer('confirmSend','Отправить в демо','SendHorizontal')]}
 case 'quick':return ['Быстрые ответы',d.scripts.map((s,i)=>choice('insert:'+i,unit(safe(s.t),safe(s.body)))).join(''),minor('go:scripts','Изменить шаблоны')];
 case 'ai':return ['Помощник',info('Пример подсказок по последнему сообщению. Текст можно изменить перед отправкой.')+choice('hint:0',unit('Дружелюбно',hintText(0)))+choice('hint:1',unit('Коротко',hintText(1))),minor('close','Закрыть')];
 }
}
function hintText(i){return ui.selected===0?['I saved some backstage photos from Amalfi! Want to see them?','Yes, I have a few more from that day.'][i]:['Thanks for asking! Let me check what I have for you.','Sure! Let me take a look.'][i]}
Object.assign(appScreens,{fans,inbox});
