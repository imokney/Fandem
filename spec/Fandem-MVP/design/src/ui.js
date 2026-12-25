const $=q=>document.querySelector(q), $$=q=>Array.from(document.querySelectorAll(q));
const safe=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const num=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2}),usd=n=>(n<0?'−':'')+'$'+num(Math.abs(n));
const ic=(k,n=18)=>`<svg class="icon" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyph[k]||glyph.Circle}</svg>`;
const btn=(a,t,cl='',k='',title='',other='')=>`<button type="button" class="${cl}" data-a="${safe(a)}" ${title?'title="'+safe(title)+'" aria-label="'+safe(title)+'"':''} ${other}>${k?ic(k):''}${t}</button>`;
const ib=(a,k,title,cl='')=>btn(a,'','ib '+cl,k,title);
const primary=(a,t,k)=>btn(a,t,'primary',k),minor=(a,t,k)=>btn(a,t,'minor',k),link=(a,t)=>btn(a,t,'link'),cap=(t,cl='')=>`<span class="pill ${cl}">${t}</span>`;
const row=(x,cl='')=>`<div class="row ${cl}">${x}</div>`,between=(a,b,cl='')=>row(a+b,'between '+cl),grow='<span class="grow"></span>',sub=s=>`<span class="sub">${s}</span>`,unit=(t,s='')=>`<div class="unit"><strong>${t}</strong>${s?sub(s):''}</div>`,hr='<hr>';
function img(k,cl='',alt=''){let url=photos[k]||(/^data:image\/(jpeg|webp|png);base64,/.test(k)?k:'');return `<img draggable="false" class="${cl}" src="${safe(url)}" alt="${safe(alt)}">`}
function avatar(name,s=34,k='',id=0,live=false){let letters=name.split(' ').map(w=>w[0]).join('').slice(0,2);return `<span class="avatar av${id%6} ${live?'live':''}" style="--av:${s}px">${k?img(k):safe(letters)}</span>`}
const emp=(i,s=32)=>avatar(people[i].name,s,i===5?'creator':'',i),fanAv=(i,s=37)=>avatar(work().fans[i].name,s,work().fans[i].ava,i,i<3),photo=(j,cl='thumb')=>img(work().media[j].img,cl,work().media[j].name);
const person=(u,extra='',size=34)=>row(emp(u,size)+unit(people[u].name,extra||roles[people[u].r]));
const fanLabel=(i,subtitle='',size=34)=>row(fanAv(i,size)+unit(work().fans[i].name+(aid(1)&&work().fans[i].vip?' '+cap('VIP','purple') :''),subtitle));
const mLabel=(j,s='')=>row(photo(j)+unit(safe(work().media[j].name),s));
const empty=(title,desc='',act='',icon='Inbox')=>`<div class="empty">${ic(icon,30)}<b>${title}</b>${sub(desc)}${act}</div>`;
const check=(action,on,label='')=>btn(action,`<span class="toggle"></span>`,'switch '+(on?'on':''),'',label,`role="switch" aria-checked="${!!on}"`);
const select=(key,opts,value,title='',cl='')=>`<select aria-label="${safe(title||key)}" class="${cl}" data-s="${key}">${opts.map(v=>{let [k,t]=Array.isArray(v)?v:[v,v];return `<option value="${safe(k)}" ${String(k)===String(value)?'selected':''}>${safe(t)}</option>`}).join('')}</select>`;
const field=(name,body,tip='')=>`<label class="field"><span>${name}</span>${body}${tip?sub(tip):''}</label>`;
const input=(id,v='',ph='',type='text',extra='')=>`<input id="${id}" type="${type}" value="${safe(v)}" placeholder="${safe(ph)}" maxlength="120" ${extra}>`;
const area=(id,v,ph='',rows=3)=>`<textarea id="${id}" placeholder="${safe(ph)}" rows="${rows}" maxlength="1600">${safe(v)}</textarea>`;
const search=(ph='Поиск')=>`<label class="search">${ic('Search',17)}${input('search',ui.search,ph,'search')}</label>`;
const matches=s=>s.toLowerCase().includes(ui.search.trim().toLowerCase());
const tabs=(arr,sel,key='tab',cl='')=>row(arr.map((k,i)=>btn(key+':'+i,k,i===sel?'chosen':'')).join(''),'tabs '+cl);
const table=(cols,rows,emptyLabel='Здесь пока нет данных')=>rows.length?`<div class="scroll"><table><thead><tr>${cols.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(([act,...cells])=>`<tr ${act?'data-a="'+safe(act)+'" tabindex="0"':''}>${cells.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:empty(emptyLabel);
const head=(t,actions='',note='')=>between(`<div><h1>${t}</h1>${note?sub(note):''}</div>`,row(actions,'wrap'),'headline wrap');
const card=(t,body,action='',cl='')=>`<section class="card ${cl}">${t?between('<h2>'+t+'</h2>',action,'cardhead'):''}${body}</section>`;
const info=(t,warn=false)=>row(ic(warn?'CircleAlert':'Info')+'<span>'+t+'</span>','hint '+(warn?'warning':''));
const period=()=>row(ic('CalendarDays',16)+select('period',[[1,'Сегодня'],[7,'За 7 дней'],[30,'За 30 дней']],ui.period,'Период'),'period');
const statusTag=s=>cap(stage[s],['','orange','purple','green'][s]);
const noticeCount=()=>myTasks().filter(x=>!x.done&&x.date<=now).length+(allowed('calendar')?work().posts.filter(x=>x.s===1).length:0);
const logo=`<svg viewBox="0 0 32 32" width="30" height="30" fill="var(--a)" aria-hidden="true"><path d="M4 13Q4.6 5.3 10 4.7L31 1.5Q30 9 23 10L4 13M3.3 16.4L21 13.5Q20 20 9 21.3L8 27.1L1 28.5Z"/></svg>`;
function badge(k){return k==='inbox'?pendingCount():k==='tasks'?myTasks().filter(t=>!t.done&&t.date<=now).length:0}
function navitem(k){let [t,i]=pages[k],count=badge(k);return btn('go:'+k,'<span>'+t+'</span>'+(count?`<em>${count}</em>`:''),'navitem '+(ui.view===k?'active':''),i,t)}
function nav(){let links=access[role()].filter(k=>k!=='settings'&&!cfg().hidden.includes(k));return `<aside class="nav"><div class="logo">${btn('go:home',logo+'<b>Fandem</b>','brand','', 'Обзор')}${ib('fold',cfg().fold?'PanelLeftOpen':'PanelLeftClose','Свернуть или развернуть меню','foldbtn')}${ib('closemenu','X','Закрыть','mobile')}</div>
<div class="accountwrap">${btn('pop:creator',avatar(md()[0],32,md()[2])+unit(md()[0],'OnlyFans')+ic('ChevronDown',16),'account','','Выбрать аккаунт')}</div>
<div class="navlist">${groups.slice(0,4).map((t,g)=>{let l=links.filter(k=>pages[k][2]===g);return l.length?`<div class="navgroup"><p>${t}</p>${l.map(navitem).join('')}</div>`:''}).join('')}${cfg().hidden.length?btn('drawer:more','<span>Ещё разделы</span>','navitem','Ellipsis','Ещё разделы'):''}</div>
<div class="navend">${navitem('settings')}${btn('pop:network',`<i class="dot ${work().disconnect?'offline':''}"></i><span>${work().disconnect?'Нет связи':'Демо · локально'}</span>`,'network','','Состояние демо')}</div></aside>`}
function topbar(){return `<header>${ib('menu','Menu','Открыть меню','mobile')}${btn('pop:creator',avatar(md()[0],28,md()[2])+'<b>'+md()[0]+'</b>'+ic('ChevronDown',14),'mobile modeltop')}<div class="crumb">${groups[pages[ui.view][2]]}${ic('ChevronRight',15)}<b>${pages[ui.view][0]}</b></div>${grow}
${btn('drawer:custom','<span>Настроить</span>','tune','SlidersHorizontal','Настроить интерфейс')}
${ib('theme',cfg().theme==='dark'?'Sun':'Moon','Сменить тему','themebtn')}
${btn('drawer:notice',cfg().alerts&&noticeCount()&&!db.seen[cur()+':'+db.model]?'<i class="new"></i>':'','ib bell','Bell','Уведомления')}
<span class="divider"></span>
${btn('pop:profiles',emp(cur(),34)+unit(who().name,roles[role()])+ic('ChevronDown',16),'personbtn','','Сменить роль')} </header>`}
let to;
function toast(message){let e=$('#toast');e.textContent=message;e.classList.add('visible');clearTimeout(to);to=setTimeout(()=>e.classList.remove('visible'),3200)}
let appScreens={};
function paint(){let root=document.documentElement;root.dataset.theme=cfg().theme;root.style.setProperty('--a',cfg().accent);document.body.className=(cfg().compact?'compact ':'')+(cfg().fold?'fold ':'')+(ui.side?'menu-open':'')}
function render(reset=false){
 const frame=motion.before();
 const positions={};for(const k of ['.navlist','.content','.thread','.convos','.bio','.sheetbody','.modalbody'])positions[k]=$(k)?.scrollTop||0;
 motion.configure();paint();
 const fn=appScreens[ui.view];document.title=pages[ui.view][0]+' · Fandem';
 $('#app').innerHTML=nav()+`<div class="workspace">${topbar()}<main class="content ${ui.view==='inbox'?'chatbox':''}">${fn()}</main></div>`+(ui.side?'<div class="shade menu-shade" data-a="closemenu"></div>':'');
 for(const k of ['.navlist','.content','.thread','.convos','.bio'])if($(k))$(k).scrollTop=k==='.thread'&&(reset||!positions[k])?$(k).scrollHeight:reset&&k!=='.navlist'?0:positions[k];
 if(reset){let b=$('.navitem.active'),p=$('.navlist');if(b&&p&&p.contains(b)){let br=b.getBoundingClientRect(),pr=p.getBoundingClientRect();if(br.bottom>pr.bottom||br.top<pr.top)p.scrollTop+=br.top-pr.top-66}}
 overlay();if(!reset&&$('.sheetbody'))$('.sheetbody').scrollTop=positions['.sheetbody'];
 motion.after(frame);
}
function overlay(){
 let h='';
 if(ui.pop)h=`<div data-a="close" class="shade free"></div><section class="pop ${ui.pop}" role="dialog">${popover()}</section>`;
 if(ui.drawer){let [t,inner,foot]=drawerView();h=`<div class="shade" data-a="close"></div><aside class="sheet" role="dialog" aria-label="${safe(t)}">${between('<h2>'+t+'</h2>',ib('close','X','Закрыть'),'sheettop')}<div class="sheetbody">${inner}</div>${foot?row(foot,'sheetfoot'):''}</aside>`}
 if(ui.modal){let [title,inner,foot]=modalView();h=`<div class="modalshade"><div class="shade" data-a="close"></div><section class="modal" role="dialog" aria-modal="true" aria-label="${safe(title)}">${between('<h2>'+safe(title)+'</h2>',ib('close','X','Закрыть'),'sheettop')}<div class="modalbody">${inner}</div>${foot?row(foot,'sheetfoot'):''}</section></div>`}
 motion.swap(h);
}
function closeOverlay(){ui.drawer='';ui.pop='';ui.modal='';ui.edit=null;overlay()}
function modal(name,id=-1,from=''){ui.pop='';ui.drawer='';ui.modal=name;ui.edit=id;ui.return=from;overlay()}
function drawer(name,id=-1){ui.modal='';ui.pop='';ui.drawer=name;ui.edit=id;ui.drawerTab=0;ui.side=false;paint();$('.menu-shade')?.remove();overlay()}
const footer=(a,t='Сохранить',k='')=>minor('close','Отмена')+primary(a,t,k);
const detail=(t,v)=>between(sub(t),'<b>'+v+'</b>','detail');
const choice=(act,body,active=false)=>btn(act,body+grow+(active?ic('Check',18):''),'choice '+(active?'active':''));
const val=k=>$('#'+k)?.value.trim()||'';
const vs=k=>document.querySelector('[data-s="'+k+'"]')?.value||'';
const optU=(k,id,list=people.map((p,i)=>i).filter(ready))=>select(k,list.map(i=>[i,people[i].name]),id,'Сотрудник');
