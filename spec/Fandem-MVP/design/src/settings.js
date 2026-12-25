function popover(){
 if(ui.pop==='profiles')return `<div class="poptitle"><h2>Сменить роль</h2>${sub('У каждого профиля свои настройки интерфейса.')}</div>`+people.map((p,i)=>choice('as:'+i,emp(i,36)+unit(p.name,roles[p.r]),cur()===i)).join('');
 if(ui.pop==='creator')return '<div class="poptitle"><b>Мои аккаунты</b></div>'+profilesHere().map(i=>choice('model:'+i,avatar(profiles[i][0],32,profiles[i][2])+unit(profiles[i][0],profiles[i][1]),db.model===i)).join('')+(allowed('accounts')?hr+btn('go:accounts','Управление аккаунтами','choice','Settings2'):'');
 if(ui.pop==='network')return '<h2>Демоисточник</h2>'+detail('Аккаунт',md()[0])+detail('Обновлено',work().updated)+detail('Состояние',work().disconnect?'Нет связи':'Онлайн')+(lead()?row('Потерять подтверждение'+grow+check('loss',work().loss,'Потерять подтверждение'))+sub('Следующая отправка потребует ручной сверки.')+minor('offline',work().disconnect?'Восстановить связь':'Имитировать обрыв','Wifi'):'')+primary('sync','Обновить','RefreshCw')
}
const toggler=(a,s,t,desc='')=>between(unit(t,desc),check(a,s,t),'switchrow');
function settings(){
 let items=[['custom','SlidersHorizontal','Мой интерфейс','Тема, плотность, меню и виджеты'],['notice','Bell','Уведомления','Задачи и согласования'],['access','ShieldCheck','Права','Видимые разделы и возможности роли']];
 return wrap(head('Настройки')+`<div class="twogrid"><div class="vert">${card('Мой профиль',`<div class="padded vert">${person(cur(),roles[role()],52)}${detail('Часовой пояс','Минск · UTC+3')+detail('Язык','Русский')}${minor('pop:profiles','Сменить роль','UsersRound')}</div>`)}${card('Личные настройки',items.map(([a,k,t,s])=>btn('drawer:'+a,ic(k)+unit(t,s)+grow+ic('ChevronRight'),'summaryrow')).join(''))}</div><div class="vert">${card('Подключения',`<div class="padded vert">${row(avatar(md()[0],42,md()[2])+unit(md()[0],'OnlyFans · демоданные')+grow+cap(work().disconnect?'Нет связи':'Локально','purple'))}${minor('pop:network','Проверить состояние','Activity')}${info('Все действия моделируются в этом браузере. Вход во внешние сервисы и отправка реальных сообщений отключены.')}</div>`)}${card('Демонстрационные данные',`<div class="padded vert">${sub('Восстановить исходные диалоги, настройки, публикации, задачи и операции всех профилей в этом браузере.')}${btn('modal:reset','Сбросить демо','minor red','RotateCcw')}</div>`)}</div></div>`)
}
function customPanel(){
 let v=cfg(),r=role(),set=['Вид','Обзор','Меню',...(allowed('inbox')?['Чаты']:[])],h='';
 if(ui.drawerTab===0){
 h=`<h3>Готовые раскладки</h3><div class="presets">${['Фокус','Баланс','Максимум'].map((t,i)=>btn('preset:'+i,`<div class="layoutmock p${i}"><i></i><i></i><i></i><i></i><i></i></div>${t}`,v.mode===i?'current':'')).join('')}</div>${sub(['Только основные разделы и минимум показателей.','Основные показатели и инструменты для вашей роли.','Все доступные виджеты и помощники.'][v.mode]||'Ваша собственная раскладка.')}${motion.controls()}<div class="layoutstore">${between('<h3>Мои раскладки</h3>',link('saveLayout','Сохранить текущую'))}${(db.layouts?.[cur()]||[]).map((l,i)=>row(btn('applyLayout:'+i,safe(l.name),'grow layoutname','LayoutGrid')+ib('removeLayout:'+i,'Trash2','Удалить раскладку','sm'))).join('')||sub('Соберите свой набор виджетов и инструментов для разных задач.')}</div><h3>Оформление</h3>${tabs(['Светлая','Тёмная'],v.theme==='dark'?1:0,'colorMode','segment')}${row(colors.map((c,i)=>btn('color:'+i,v.accent===c?ic('Check',16):'','swatch','',['Фиолетовый','Синий','Зелёный','Розовый','Охра'][i],`style="background:${c}"`)).join(''),'swatches')}${toggler('compact',v.compact,'Компактный режим','Меньше отступы в списках и карточках')}${field('При входе открывать',select('homepage',access[r].map(k=>[k,pages[k][0]]),v.start,'Начальная страница'))}`
 }
 if(ui.drawerTab===1){
 let list=v.widgets,labels=r===2?['Мои чаты','Ждут ответа','Свободны','Задачи']:r===3?['Альбомы','На согласовании','В расписании','Задачи']:defs.map(d=>d[0]);
 h='<h3>Виджеты на обзоре</h3>'+sub('Меняйте порядок кнопками или перетаскивайте строки.')+`<div class="stack">${[...list,...showWidgets(r).filter(j=>!list.includes(j))].map((j,i)=>row((list.includes(j)?ic('GripVertical',15):'')+'<b>'+sections[j]+'</b>'+grow+(list.includes(j)?ib('up:'+j,'ChevronUp','Выше','sm')+ib('down:'+j,'ChevronDown','Ниже','sm'):'')+check('widget:'+j,list.includes(j),sections[j]),'widgetrow').replace('class="row widgetrow"','class="row widgetrow" draggable="'+list.includes(j)+'" data-order="'+j+'"')).join('')}</div>`+(list.includes(0)?'<h3>Карточки показателей</h3><div>'+labels.map((t,i)=>r===4&&i===2?'':toggler('metricToggle:'+i,v.metrics.includes(i),t)).join('')+'</div>':'')
 }
 if(ui.drawerTab===2)h=info('Скрытые пункты доступны через «Ещё разделы». Права доступа сохраняются.')+'<div>'+access[r].filter(k=>!['home','settings'].includes(k)).map(k=>toggler('hide:'+k,!v.hidden.includes(k),pages[k][0])).join('')+'</div>';
 if(ui.drawerTab===3)h='<h3>Очередь и карточка подписчика</h3><div>'+aids.map((t,i)=>(i===6?'</div><h3>Инструменты ответа</h3><div>':'')+toggler('aid:'+i,v.aids[i],t,i===9?'Alt + ↑ / ↓ для переключения чатов':'')).join('')+'</div>'+sub('Проверка получателя, ограничение цены и защита от повторов работают при любой раскладке.');
 return ['Мой интерфейс',person(cur(),roles[r]+' · изменения сохраняются сразу',36)+tabs(set,ui.drawerTab,'customtab','segment')+h,link('restore','Сбросить вид')+grow+primary('close','Готово')]
}
function drawerView(){
 let d=work(),i=ui.edit;
 switch(ui.drawer){
 case 'custom':return customPanel();
 case 'more':return ['Ещё разделы','<div>'+cfg().hidden.filter(allowed).map(navitem).join('')+'</div>',link('drawer:menuset','Настроить меню')];
 case 'access':return ['Роли и права',roles.map((t,i)=>card(t,'<div class="padded">'+unit(people.find(p=>p.r===i).job,access[i].map(k=>pages[k][0]).join(' · '))+'</div>',i===role()?cap('Ваша роль','purple'):'')).join(''),minor('pop:profiles','Сменить роль','UsersRound')];
 case 'notice':{
 let ts=myTasks().filter(t=>!t.done&&t.date<=now),posts=allowed('calendar')?scheduled().filter(t=>t.s===1):[];
 return ['Уведомления',toggler('alerts',cfg().alerts,'Индикатор на колокольчике')+(ts.length?'<h3>На сегодня</h3><div>'+ts.map(t=>taskrow(t,false)).join('')+'</div>':'')+(posts.length?'<h3>На согласовании</h3>'+posts.map(t=>choice('post:'+t.id,mLabel(t.j,safe(t.t)))).join(''):'')+(!ts.length&&!posts.length?empty('Всё просмотрено'):''),minor('seen','Отметить прочитанным','CheckCheck')]}
 case 'fan':{let f=d.fans[i];return ['Карточка подписчика',fanLabel(i,statusOwner(f),54)+detail('Подписан',f.months+' мес.')+detail('Покупки',purchases(i))+detail('Всего потратил',usd(net(i)))+row(f.tags.map(t=>cap(safe(t))).join(''),'wrap')+unit('Заметка команды',safe(f.note)||'Пока нет заметок')+'<h3>Купленные альбомы</h3>'+(f.bought.map(j=>mLabel(j,usd(d.media[j].price))).join('')||sub('Нет покупок')),minor('taskfan:'+i,'Задача','Plus')+primary('chat:'+i,'Открыть чат','MessagesSquare')]}
 case 'member':{let p=people[i];return ['Сотрудник',person(i,roles[p.r],50)+sub(p.job)+'<h3>Доступ к аккаунтам</h3>'+profiles.map((x,j)=>role()===0&&[1,2,3,4].includes(i)?toggler('permission:'+i+':'+j,db.access[i].includes(j),x[0]):detail(x[0],db.access[i].includes(j)?'Есть доступ':'Нет доступа')).join('')+detail('Открытых задач',d.tasks.filter(t=>!t.done&&t.u===i).length)+(p.r===2?detail('Назначено чатов',d.fans.filter(f=>f.owner===i).length):'')+info('Переход откроет личную раскладку сотрудника в демо.'),primary('as:'+i,'Посмотреть от лица '+p.name,'Eye')]}
 case 'breakdown':{
 let k=ui.breakdown,list=periodOps(),t='',extra='';
 if(k==='stream'){list=list.filter(o=>o.type===i);t=income[i]}
 if(k==='streamAlbum'){list=list.filter(o=>o.j===i);t=d.media[i].name}
 if(k==='by'){list=list.filter(o=>o.by===i);t=people[i].name}
 if(k==='drill'){let date=daily()[i];list=list.filter(o=>o.date===date.date);t=fmtDate(date.date);extra=detail('Новые подписчики',date.joins)+detail('Сообщения',date.events)}
 if(k==='metric'){t=defs[i][0];if(i===3)list=list.filter(o=>o.v>0);if(i===1||i===2)return [t,series(i).map(([v,n],j)=>choice('drill:'+j,unit(fmtDate(v),num(n)))).reverse().join('')+detail('Всего',num(sum(series(i),o=>o[1])))]}
 return [t,extra+detail('Операций',list.length)+detail('Итого',usd(sum(list)))+'<div>'+([...list].reverse().map(o=>choice('receipt:'+o.id,unit(safe(opTitle(o)),fmtDate(o.date)+' · '+d.fans[o.i].name)+grow+usd(o.v))).join('')||empty('Нет операций'))+'</div>',allowed('money')?minor('go:money','Все финансы'):'']}
 }
}
function modalView(){
 let i=ui.edit,d=work();
 switch(ui.modal){
 case 'saveLayout':return ['Сохранить раскладку',field('Название',input('layoutname','','Например, вечерняя смена'))+sub('Оформление, виджеты, меню и настройки чата сохранятся для профиля '+who().name+'.'),footer('storeLayout')];
 case 'dropLayout':return ['Удалить раскладку?',sub(safe(db.layouts[cur()][i].name)),footer('delLayout','Удалить')];
 case 'reset':return ['Сбросить демо?',info('Все ваши изменения во всех демопрофилях будут удалены из этого браузера.',true),footer('reset','Сбросить')];
 case 'task':{
 let v=d.tasks[i]||{t:'',u:cur(),date:now,h:'20:00',i:ui.taskFan};
 return [i>=0?'Изменить задачу':'Новая задача',field('Задача',input('title',v.t,'Что нужно сделать?'))+(lead()?field('Исполнитель',optU('u',v.u)):'')+dfields(v)+(v.i!=null&&allowed('inbox')?choice('chat:'+v.i,fanLabel(v.i,'Открыть диалог')):''),(i>=0?link('done:'+i,v.done?'Возобновить':'Завершить')+grow:'')+footer('savetask')]}
 default:return chatModal()||studioModal()||businessModal()
 }
}
appScreens.settings=settings;
