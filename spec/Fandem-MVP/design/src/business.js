function stats(){
 let d=work(),statTabs=role()===4?['Продажи','Контент']:['Продажи','Контент','Операторы'];
 let ops=periodOps();
 let rows=d.media.map((m,i)=>{let l=ops.filter(o=>o.j===i);return ['streamAlbum:'+i,mLabel(i),l.filter(o=>o.v>0).length,usd(sum(l)),usd(m.price)]});
 let teamRows=[2,3].map(u=>{let l=ops.filter(o=>o.by===u);return ['by:'+u,person(u),l.filter(o=>o.v>0).length,usd(sum(l.filter(o=>o.v<0))),usd(sum(l))]});
 return wrap(head('Аналитика',period()+minor('exportStats','CSV','Download'))+tabs(statTabs,ui.tab)+metrics()+(ui.tab===0?`<div class="dashboard"><div class="wd w1">${lineChart()}</div><div class="wd w2">${donut()}</div></div>`+card('По дням',table(['Дата','Продажи','Возвраты','Доход','Подписчики','Сообщения'],daily().map((a,i)=>{let l=ops.filter(o=>o.date===a.date);return ['drill:'+i,fmtDate(a.date),l.filter(o=>o.v>0).length,usd(sum(l.filter(o=>o.v<0))),usd(sum(l)),a.joins,a.events]}).reverse())):ui.tab===1?card('Альбомы',table(['Альбом','Покупки','Доход','Базовая цена'],rows)):card('Продажи по операторам',table(['Оператор','Продажи','Возвраты','После возвратов'],teamRows))))
}
function moneyOps(){
 return periodOps().filter(o=>(!ui.tab||ui.tab===1&&o.v>0||ui.tab===2&&o.v<0)&&matches(o.id+' '+work().fans[o.i].name+' '+income[o.type]+' '+(o.j==null?'':work().media[o.j].name))).sort((a,b)=>(b.date+b.h).localeCompare(a.date+a.h))
}
function opTitle(o){return o.v<0?'Возврат':o.j!=null?work().media[o.j].name:income[o.type]}
function opTable(l){
 return table(['Дата','Подписчик','Операция',...(lead()?['Оператор']:[]),'Сумма','ID'],l.map(o=>['receipt:'+o.id,fmtDate(o.date)+' · '+o.h,fanLabel(o.i),safe(opTitle(o)),...(lead()?[people[o.by].name]:[]),'<b class="'+(o.v<0?'red':'textok')+'">'+usd(o.v)+'</b>',sub(safe(o.id))]))
}
function money(){
 let ops=periodOps(),pos=ops.filter(o=>o.v>0),ref=ops.filter(o=>o.v<0);
 return wrap(head('Финансы',period()+(role()===0?minor('modal:import','Импорт','Upload'):'')+primary('exportMoney','CSV','Download'),'Операции до вычета комиссий')+simpleMetrics([['Продажи','Wallet',usd(sum(pos)),'sales'],['Возвраты','RotateCcw',usd(sum(ref)),'refund'],['Итого','Banknote',usd(sum(ops)),'total']])+card('',between(tabs(['Все операции','Продажи','Возвраты'],ui.tab),search('ID, альбом, подписчик'),'toolbar')+opTable(moneyOps())))
}
function traffic(){
 let l=work().links,click=sum(l,t=>t.click),join=sum(l,t=>t.join);
 return wrap(head('Трафик',primary('link','Создать ссылку','Plus'),'Результаты за всё время по отслеживаемым ссылкам')+simpleMetrics([['Переходы','MousePointerClick',num(click)],['Подписки','UsersRound',num(join)],['Конверсия','ChartColumn',num(Math.round(join/click*1000)/10)+'%'],['Расходы','Wallet',usd(sum(l,t=>t.cost))]])+card('Источники',table(['Название','Переходы','Подписки','Конверсия','Расходы','Доход','ROI',''],l.map((t,i)=>['link:'+i,unit(safe(t.t),'fandem.example/'+safe(t.slug)),num(t.click),num(t.join),t.click?num(100*t.join/t.click)+'%':'—',usd(t.cost),usd(t.rev),t.cost?num((t.rev/t.cost-1)*100)+'%':'—',ib('copyLink:'+i,'Copy','Скопировать демоссылку')]))))
}
function accounts(){
 return wrap(head('Аккаунты',minor('pop:network','Синхронизация','RefreshCw'))+`<div class="twogrid">${profilesHere().map(i=>{let p=profiles[i],s=db.spaces[i];return card('',`<div class="padded vert">${between(row(avatar(p[0],54,p[2])+unit(p[0],p[1])),cap(i===db.model?'Выбран':'OnlyFans',i===db.model?'purple':''))}<div>${detail('Подключение',s.disconnect?'Прервано':'Демоисточник')+detail('Последняя синхронизация',s.updated)+detail('Доступ у сотрудников',people.filter((_,u)=>db.access[u].includes(i)).length)+detail('Диалоги в ожидании',s.fans.filter(f=>f.wait).length)}</div>${row(primary('accountHome:'+i,'Открыть обзор')+minor('accountChat:'+i,'Чаты','MessagesSquare'),'wrap')}</div>`)}).join('')}</div>`+card('Доступ к аккаунтам',table(['Сотрудник',...profiles.map(p=>p[0])],people.map((p,u)=>['member:'+u,person(u),...profiles.map((_,j)=>role()===0&&[1,2,3,4].includes(u)?check('permission:'+u+':'+j,db.access[u].includes(j),p.name+' · '+profiles[j][0]):cap(db.access[u].includes(j)?'Есть доступ':'Нет доступа'))]))))
}
function team(){
 let items=people.map((p,i)=>({...p,i})).filter(p=>matches(p.name+' '+roles[p.r])&&(!ui.tab||ready(p.i)));
 return wrap(head('Команда',minor('drawer:access','Роли и права','ShieldCheck'))+card('',between(tabs(['Все сотрудники','На аккаунте'],ui.tab),search('Сотрудник или роль'),'toolbar')+table(['Сотрудник','Аккаунты','Статус','Задачи',''],items.map(p=>['member:'+p.i,person(p.i),db.access[p.i].map(i=>cap(profiles[i][0])).join(' '),p.r===2?cap(work().active.includes(p.i)&&ready(p.i)?'На смене':'Вне смены',work().active.includes(p.i)&&ready(p.i)?'green':''):cap('В команде'),work().tasks.filter(t=>!t.done&&t.u===p.i).length,ic('ChevronRight',16)])))+card('Задачи команды',myTasks().filter(t=>!t.done).slice(0,5).map(t=>taskrow(t)).join('')||empty('Все задачи выполнены'),link('go:tasks','Все задачи')))
}
function shifts(){
 let ops=work().ledger.filter(o=>o.date===now&&(lead()||o.by===cur())),items=work().rota.map((it,i)=>({...it,i})).filter(t=>ready(t.who)&&(lead()||t.who===cur())).sort((a,b)=>(a.date+a.from).localeCompare(b.date+b.from));
 let controls=isOp()?own()?minor('modal:stop','Завершить смену','LogOut'):primary('start','Начать смену','Play'):primary('rota','Назначить смену','Plus');
 return wrap(head('Смены',controls,'Сегодня, 25 декабря · время Минска')+simpleMetrics([['Продажи за день','Wallet',usd(sum(ops.filter(o=>o.v>0)))],['Возвраты','RotateCcw',usd(sum(ops.filter(o=>o.v<0)))],['После возвратов','Coins',usd(sum(ops))]])+tabs(['Расписание','Операции','Начисления','Передачи'],ui.tab)+[
 card('График',table(['Сотрудник','Дата','Время','Статус'],items.map(t=>[lead()?'rota:'+t.i:'',person(t.who),fmtDate(t.date),t.from+' – '+t.to,t.date===now?work().active.includes(t.who)?cap('На смене','green'):cap('Вне смены'):cap('По плану','purple')]))),
 card('Журнал операций',opTable([...ops].reverse())),
 card('Расчёт за день',table(['Оператор','Продажи с возвратами','Ставка','Начислено'],[2,3].filter(u=>lead()||u===cur()).map(u=>{let l=ops.filter(o=>o.by===u);return ['',person(u),usd(sum(l)),(work().rate??10)+'%',usd(sum(l)*(work().rate??10)/100)]}))+`<div class="padded">${info('В демо продажа относится к оператору, отправившему альбом. Возврат уменьшает начисление тому же сотруднику.')}</div>`,role()===0?minor('modal:rate','Ставка','PenLine'):''),
 journal(true)
 ][ui.tab])
}
function journal(only=false){let l=work().journal.filter(t=>(!only||/Передача|очередь/.test(t.t))&&matches(t.obj+' '+t.t+' '+people[t.u].name));return card(only?'Передачи чатов':'',(!only?between(search('Поиск по действиям'),minor('exportAudit','CSV','Download'),'toolbar'):'')+table(['Время','Сотрудник','Действие','Объект'],l.map(t=>['',safe(t.h),person(t.u),safe(t.t),safe(t.obj)]),'Нет событий'))}
function businessModal(){
 let i=ui.edit,d=work();
 switch(ui.modal){
 case 'receipt':{
 let o=d.ledger.find(o=>o.id===i),original=o.ref?d.ledger.find(r=>r.id===o.ref):o,refund=d.ledger.filter(r=>r.ref===original.id);
 return ['Операция '+o.id,fanLabel(o.i,md()[0])+detail('Дата',fmtDate(o.date)+' · '+o.h)+detail('Материал',safe(opTitle(original)))+(lead()?detail('Зачтено',people[original.by].name):'')+detail('Покупка '+original.id,usd(original.v))+refund.map(r=>detail('Возврат '+r.id,usd(r.v))).join('')+hr+detail('Итог',usd(original.v+sum(refund))),minor('close','Закрыть')+(allowed('inbox')?primary('chat:'+o.i,'В чат','MessagesSquare'):'')]}
 case 'link':{let v=d.links[i]||{t:'',slug:'',cost:0};return [i<0?'Новая ссылка':'Источник трафика',field('Площадка',input('title',v.t))+field('Адрес в демо',input('slug',v.slug,'summer'),'fandem.example/… · адрес для примера')+field('Расходы, $',input('cost',v.cost,'','number')),footer('savelink')]}
 case 'rota':{let v=d.rota[i]||{who:2,date:dateAt(1),from:'10:00',to:'18:00'},list=[2,3].filter(ready);return ['Смена',list.length?field('Оператор',optU('u',v.who,list))+field('Дата',input('date',v.date,'','date'))+row(field('Начало',input('from',v.from,'','time'))+field('Конец',input('to',v.to,'','time')),'split'):info('Назначьте оператора в разделе «Аккаунты».'),list.length?footer('saverota'):minor('go:accounts','Аккаунты')]}
 case 'stop':return ['Завершить смену?',info('Ваши открытые диалоги вернутся в общую очередь. Черновики сохранятся для вас.'),footer('stop','Завершить смену')];
 case 'rate':return ['Ставка операторов',field('Процент с продаж',input('rate',d.rate??10,'','number'),'Применится к обоим операторам текущего аккаунта.'),footer('saverate')];
 case 'import':return ['Импорт демоопераций',info('Добавить тестовый пакет в финансовый журнал '+md()[0]+'?')+detail('ID операции','TEST-'+db.model)+detail('Тип','Чаевые')+detail('Подписчик',d.fans[0].name)+detail('Сумма','$15')+sub('Повторная загрузка того же пакета не создаст дублей.'),footer('applyimport','Импортировать пример')];
 }
}
Object.assign(appScreens,{stats,money,traffic,accounts,team,shifts,audit:()=>wrap(head('Журнал действий')+journal())});
