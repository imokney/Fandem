/* Transition state is separate from application data. No animation delays a send or a save. */
const motion=(()=>{
 const root=document.documentElement;
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
 const ease='cubic-bezier(.2,.8,.2,1)',settle='cubic-bezier(.18,.93,.29,1.18)';
 const mode=()=>reduced.matches||!Element.prototype.animate?2:(cfg().motion??0);
 const speed=()=>[1,.49,0][mode()]??1;
 let last=null,lastOverlay='',lastTab=0,themeTx=null;
 const tracked=new Set();
 const box=node=>node?.getBoundingClientRect();
 function active(node,frames,ms,delay=0,curve=ease,extra={}){
  if(!node||!node.isConnected||!speed())return;
  let a;try{
   a=node.animate(frames,{duration:ms*speed(),delay:delay*speed(),easing:curve,fill:'backwards',...extra})
  }catch{return}
  tracked.add(a);a.finished.then(()=>tracked.delete(a),()=>tracked.delete(a));return a
 }
 const lift=(el,amount=9,ms=255,delay=0,alpha=.12)=>active(el,[{opacity:alpha,transform:'translateY('+amount+'px)'},{opacity:1,transform:'translateY(0px)'}],ms,delay);
 const sweep=(el,amount=12,ms=220,from=.18)=>active(el,[{opacity:from,transform:'translateX('+amount+'px)'},{opacity:1,transform:'translateX(0px)'}],ms);
 const fade=(el,ms=185,start=0)=>active(el,[{opacity:start},{opacity:1}],ms);
 const pop=(el,ms=320)=>active(el,[{transform:'scale(.64)',opacity:.4},{transform:'scale(1.11)',opacity:1,offset:.55},{transform:'scale(1)'}],ms,0,ease);
 const snap=()=>({v:ui.view,u:cur(),m:db.model,p:ui.period,k:ui.stat,who:ui.selected,t:ui.tab,d:ui.detail,q:ui.queue,week:ui.week,day:ui.day,profile:ui.profile||aid(2)&&!ui.mini,list:!!ui.list,side:ui.side,msg:cf().log.length,draft:cf().draft[cur()]?.j??-1,wait:!!cf().pending,owner:cf().owner,translated:ui.translate});
 function configure(){
  root.dataset.motion=['smooth','fast','off'][mode()];
  if(!speed()){
   for(let a of tracked)a.cancel();tracked.clear();
   $$('.fd-ghost,.fd-check').forEach(n=>n.remove());themeTx?.skipTransition()
  }
 }
 reduced.addEventListener?.('change',()=>{configure();if(ui.drawer==='custom')overlay()});
 function controls(){
  let can=!!speed(),caption=reduced.matches?'Система ограничивает движение. Эффекты отключены.':'';
  return `<section class="motion-choice" aria-label="Анимации">${between(row('<h3>Анимации</h3>'+(can?'<span class="motion-sample" aria-hidden="true"><i></i><i></i><i></i><i></i></span>':''),'tight'),can?btn('replay','Повторить','link','Play','Повторить анимацию текущего экрана'):'')}${tabs(['Плавные','Быстрые','Выкл.'],cfg().motion??0,'motion','segment')}${caption?sub(caption):''}</section>`
 }
 function collect(parent,selector,attr){
  let map=new Map();
  if(!parent)return map;
  parent.querySelectorAll(selector).forEach(n=>{const key=attr(n);if(key!=null&&n.offsetWidth)map.set(key,{r:box(n),text:n.textContent,on:n.classList.contains('on')})});return map
 }
 const byAction=n=>n.dataset.a;
 const byItem=n=>n.dataset.order??n.querySelector('[data-a^=done]')?.dataset.a;
 function focusBoxes(scope){
  return collect(scope,'.tabs .chosen,.navitem.active,.convo.selected,.dateBtn.chosen',n=>n.classList.contains('navitem')?'nav':n.classList.contains('convo')?'convo':n.dataset.a.split(':')[0])
 }
 function highlight(scope,prev){
  if(!scope||!speed())return;
  scope.querySelectorAll('.tabs .chosen,.navitem.active,.convo.selected,.dateBtn.chosen').forEach(n=>{
   let key=n.classList.contains('navitem')?'nav':n.classList.contains('convo')?'convo':n.dataset.a.split(':')[0],r=prev?.get(key)?.r,b=box(n);
   if(!r||!b.width||!r.width)return;
   let dx=r.left-b.left,dy=r.top-b.top;
   if(Math.abs(dx)+Math.abs(dy)<2||Math.abs(dy)>295||Math.abs(dx)>400)return;
   if(n.closest('.under')){active(n,[{transform:'translateX('+dx+'px)'},{transform:'translateX(0px)'}],230,0,ease,{pseudoElement:'::after'});return}
   let bg=getComputedStyle(n).backgroundColor;
   if(bg==='rgba(0, 0, 0, 0)')return;
   n.style.setProperty('--motion-paint',bg);n.classList.add('motion-arriving');
   const done=()=>{n.classList.remove('motion-arriving');n.style.removeProperty('--motion-paint')};
   const a=active(n,[{transform:'translate('+dx+'px,'+dy+'px) scaleX('+r.width/b.width+')'},{transform:'translate(0px,0px) scaleX(1)'}],235,0,ease,{pseudoElement:'::before'});
   if(a)a.finished.then(done,done);else done()
  })
 }
 function shifts(scope,pre,sel,key){
  if(!speed()||!pre?.size)return;
  const items=[];
  scope.querySelectorAll(sel).forEach(n=>{
   let r=pre.get(key(n))?.r,b=box(n);if(!b.width||b.bottom<0||b.top>innerHeight)return;
   items.push([n,b,r])
  });
  for(const [n,b,r] of items){
   if(!r){lift(n,8,260);continue}
   let dx=r.left-b.left,dy=r.top-b.top;
   if(Math.abs(dx)+Math.abs(dy)<2)continue;
   if(Math.abs(dx)>innerWidth*.7||Math.abs(dy)>innerHeight*.9){lift(n,10,200);continue}
   active(n,[{transform:'translate('+dx+'px,'+dy+'px)',opacity:.72},{transform:'translate(0,0)',opacity:1}],295,0,ease)
  }
 }
 function before(){
  if(!last||!speed())return null;
  let prev={focus:focusBoxes($('#app'))};
  if(ui.view!==last.v||cur()!==last.u||db.model!==last.m)return prev;
  if(ui.view==='home')prev.widgets=collect($('#app'),'.wd',n=>n.classList[1]);
  if(ui.view==='home'||ui.view==='tasks')prev.tasks=collect($('#app'),'.taskrow',byItem);
  if(['home','stats'].includes(ui.view)&&(ui.period!==last.p||ui.stat!==last.k)){
   prev.chart=$$('.graph path').map(el=>el.getAttribute('d'));
   prev.arcs=new Map($$('.ring circle').map(el=>[el.getAttribute('stroke'),[el.getAttribute('stroke-dasharray'),el.getAttribute('stroke-dashoffset')]]))
  }
  prev.toggles=collect($('#app'),'.switch',byAction);
  return prev
 }
 function switches(scope,prior){
  if(!prior?.size)return;
  scope.querySelectorAll('.switch').forEach(n=>{
   const previous=prior.get(n.dataset.a),enabled=n.classList.contains('on');
   if(previous&&enabled!==previous.on)active(n.querySelector('.toggle'),[{transform:'translateX('+(enabled?0:14)+'px)'},{transform:'translateX('+(enabled?14:0)+'px)'}],210,0,settle,{pseudoElement:'::before'})
  })
 }
 function graph(prev,initial){
  const paths=$$('.graph path'),delay=initial?148:0,ps=prev?.chart;
  const canMorph=ps?.length===3&&paths.length===3&&ps[0].split('C').length===paths[0].getAttribute('d').split('C').length&&CSS.supports('d','path("M0 0 L1 1")');
  if(canMorph){
   paths.forEach((p,i)=>active(p,[{d:'path("'+ps[i]+'")'},{d:'path("'+p.getAttribute('d')+'")'}],460,0,'cubic-bezier(.33,.04,.16,1)'));
   fade($('.point.last i'),180,0);
  }else if(paths.length){
   const reveal=[{clipPath:'inset(-5px 100% -5px -5px)'},{clipPath:'inset(-5px -5px -5px -5px)'}];
   active($('.graph'),reveal,initial?870:545,delay,'cubic-bezier(.35,.03,.17,1)');
   active(paths[0],[{opacity:.08},{opacity:1}],620,delay+80);
   active($('.point.last i'),[{opacity:0,scale:.4},{opacity:1,scale:1}],240,delay+(initial?570:325),settle)
  }
  $$('.barpair span').forEach((el,i)=>active(el,[{transform:'scaleY(.04)'},{transform:'scaleY(1)'}],450,i*50,ease));
  if(!initial&&prev&&last?.p===ui.period)return;
  $$('.ring circle').forEach(el=>{
   const old=prev?.arcs?.get(el.getAttribute('stroke'));
   const off=el.getAttribute('stroke-dashoffset'),dash=el.getAttribute('stroke-dasharray');
   active(el,[{strokeDasharray:old?old[0]:'0 100',strokeDashoffset:old?old[1]:'0'},{strokeDasharray:dash,strokeDashoffset:off}],initial?910:510,delay,'cubic-bezier(.35,.02,.15,1)')
  });
  lift($('.ring>div'),5,320,delay+50,.3);
  $$('.spark').forEach((el,i)=>active(el,[{clipPath:'inset(-4px 100% -4px -4px)'},{clipPath:'inset(-4px -4px -4px -4px)'}],initial?585:345,delay+i*38));
  if(!initial)$$('.metric .value,.part b,.metric .delta').forEach(n=>lift(n,6,220,10,.25))
 }
 function entry(){
  if(ui.view==='inbox'){
   [$('.queue'),$('.conversation'),$('.inspector')].forEach((n,i)=>lift(n,7,248,23*i,.36));
   $$('.thread .msg').slice(-5).forEach((n,i)=>lift(n,11,308,34*i));
   return
  }
  lift($('.headline'),6,210,0,.4);
  const elements=$$('.page>.card,.page>.tabs,.page>.twogrid>.card,.wd>.card,.page>.metrics>.metric,.wd .metric,.page>.twogrid>.vert,.vaultgrid>.albumcard');
  let i=0;
  for(let n of elements){if(i>11)break;if(box(n).top<innerHeight){lift(n,ui.view==='vault'?14:10,300,Math.min(150,27*i),.18);i++}}
  graph(null,true)
 }
 function preview(){
  if(!speed())return;
  $$('.motion-sample i').forEach((n,i)=>active(n,[{transform:'scaleY(.2)'},{transform:'scaleY(1)'}],430,i*56,settle));
  entry()
 }
 function chat(s,prev){
  if(last.who!==s.who){
   lift($('.thread'),s.who>last.who?8:-8,178,0,.4);
   fade($('.bio'),175,.45);fade($('.comppad'),145,.6)
  }else{
   if(last.d!==s.d)lift($('.bio'),7,190);
   if(last.translated!==s.translated)fade($('.thread'),180,.4);
   if(last.q!==s.q)lift($('.convos'),6,160);
   if(last.msg<s.msg){
    const l=cf().log.at(-1),count=l.t&&l.j>=0?2:1;
    $$('.thread .msg').slice(-count).forEach((n,i)=>active(n.firstElementChild,[{opacity:.15,transform:'translate(4px,13px) scale(.93)'},{opacity:1,transform:'translate(0,0) scale(1)'}],250,44*i,settle))
   }
   if(s.draft>=0&&s.draft!==last.draft)lift($('.attach'),8,230,0,.15);
   if(s.wait!==last.wait||s.owner!==last.owner)lift($('.comppad'),6,220);
   if(s.owner!==last.owner)lift($('.conversation>.hint'),-7,220);
  }
  if(s.profile&&!last.profile)sweep($('.inspector'),24,235);
  if(s.list&&!last.list)sweep($('.queue'),-22,195)
 }
 function after(prev){
  let s=snap(),p=last;
  try{
   if(!speed())return;
   if(!p||s.v!==p.v||s.u!==p.u||s.m!==p.m){
    if(!p){active($('.brand svg'),[{opacity:.4,transform:'translate(-4px,4px) scale(.83)'},{opacity:1,transform:'translate(0px,0px) scale(1)'}],410,0,settle)}
    else if(s.u!==p.u||s.m!==p.m){pop($('.personbtn .avatar'));lift($('.navlist'),6,220)}
    entry()
   }else{
    if(s.side&&!p.side)sweep($('.nav'),-28,230);
    if(s.v==='inbox')chat(s,prev);
    if(s.t!==p.t){
     const n=$('.page .scroll')||$('.page .vaultgrid')||$('.page>.card:last-child');
     lift(n,6,195,0,.35);if(s.v==='stats'&&!s.t)graph(null,true)
    }else if(prev?.chart)graph(prev,false);
    if(s.week!==p.week)sweep($('.week'),s.week>p.week?22:-22,220);
    if(s.day!==p.day)$$('.postrow,.page .empty').slice(0,4).forEach((el,i)=>lift(el,6,200,i*21));
    if(prev?.widgets)shifts($('#app'),prev.widgets,'.wd',n=>n.classList[1]);
    if(prev?.tasks)shifts($('#app'),prev.tasks,'.taskrow',byItem);
    switches($('#app'),prev?.toggles)
   }
   if(!s.side&&p?.side===s.side&&p.u===s.u)highlight($('#app'),prev?.focus)
  }finally{last=s}
 }
 function swap(h){
  const out=$('#overlay'),key=h?(ui.modal?'modal:'+ui.modal:ui.drawer?'drawer:'+ui.drawer:'pop:'+ui.pop):'';
  const same=lastOverlay===key&&key,changed=ui.drawerTab!==lastTab;
  const pre=same&&speed()?{focus:focusBoxes(out),toggles:collect(out,'.switch',byAction),order:collect(out,'.widgetrow',byItem),top:out.querySelector('.sheetbody')?.scrollTop||0}:null;
  if(!key&&lastOverlay&&speed()&&out.children.length){
   const ghost=document.createElement('div');ghost.className='fd-ghost';ghost.inert=true;ghost.setAttribute('aria-hidden','true');
   ghost.append(...out.childNodes);ghost.querySelectorAll('[data-a],[id],[data-s]').forEach(n=>{n.removeAttribute('id');n.removeAttribute('data-a');n.removeAttribute('data-s')});
   document.body.append(ghost);
   let pane=ghost.querySelector('.sheet,.modal,.pop');
   if(pane)active(pane,[{transform:'translateX(0)'},{transform:pane.matches('.sheet')?'translateX(24px)':'translateY(4px) scale(.984)'}],135);
   let a=active(ghost,[{opacity:1},{opacity:0}],136,0,'ease-out');
   if(a)a.finished.then(()=>ghost.remove(),()=>ghost.remove());else ghost.remove()
  }
  if(key)$$('.fd-ghost').forEach(n=>n.remove());
  out.innerHTML=h;lastOverlay=key;lastTab=ui.drawerTab;
  if(!key||!speed())return;
  if(same){
   if(changed)lift(out.querySelector('.sheetbody'),5,170,0,.55);
   if(!changed&&out.querySelector('.sheetbody'))out.querySelector('.sheetbody').scrollTop=pre.top;
   highlight(out,pre.focus);switches(out,pre.toggles);shifts(out,pre.order,'.widgetrow',byItem);return
  }
  fade(out.querySelector('.shade:not(.free)'),185);
  const panel=out.querySelector('.sheet,.modal,.pop');
  if(!panel)return;
  if(panel.matches('.sheet')){sweep(panel,Math.min(66,innerWidth*.13),268,.25);lift(panel.querySelector('.sheetbody'),7,240,40,.35)}
  else if(panel.matches('.pop'))active(panel,[{opacity:0,transform:'translateY(-5px) scale(.975)'},{opacity:1,transform:'translateY(0) scale(1)'}],175,0,ease);
  else active(panel,[{opacity:0,transform:'translateY(10px) scale(.966)'},{opacity:1,transform:'translateY(0) scale(1)'}],225,0,settle);
  if(panel.querySelector('.motion-sample'))panel.querySelectorAll('.motion-sample i').forEach((el,i)=>active(el,[{transform:'scaleY(.25)'},{transform:'scaleY(1)'}],390,110+i*55,settle))
 }
 function completed(r){
  const mark=document.createElement('span');mark.className='fd-check';mark.innerHTML=ic('Check',14);mark.setAttribute('aria-hidden','true');mark.style.left=(r.left+r.width/2-10.5)+'px';mark.style.top=(r.top+r.height/2-10.5)+'px';document.body.appendChild(mark);
  const a=active(mark,[{opacity:.9,transform:'scale(.7)'},{opacity:1,transform:'scale(1.1)',offset:.28},{opacity:1,transform:'scale(1)',offset:.62},{opacity:0,transform:'scale(.9)'}],425);
  if(a)a.finished.then(()=>mark.remove(),()=>mark.remove());else mark.remove()
 }
 function click(el,event){
  let action=el.dataset.a;
  if(!speed())return route(action);
  const r=box(el),t=action.split(':')[0];
  const checkDone=t==='done'&&el.matches('.taskcheck:not(.checked)');
  const theme=t==='theme'||t==='colorMode'&&Number(action.split(':')[1])!==Number(cfg().theme==='dark');
  if(theme&&mode()===0&&document.startViewTransition&&!themeTx){
   const x=r.left+r.width/2,y=r.top+r.height/2,rad=Math.ceil(Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y)));
   root.style.setProperty('--from-x',x+'px');root.style.setProperty('--from-y',y+'px');root.style.setProperty('--radius',rad+'px');root.classList.add('fd-theme');
   let applied=false;const apply=()=>{if(!applied){applied=true;route(action)}};
   try{
    const tx=document.startViewTransition(apply);themeTx=tx;
    tx.ready.catch(()=>{});const done=()=>{root.classList.remove('fd-theme');themeTx=null};tx.finished.then(done,done);return
   }catch{root.classList.remove('fd-theme');apply();return}
  }
  if(themeTx)themeTx.skipTransition();
  route(action);
  if(checkDone)completed(r);
  if(t==='star')pop(document.querySelector('[data-a="'+action+'"] .icon'));
  if(t==='color')pop(document.querySelector('[data-a="'+action+'"] svg'));
  if(t==='preset')pop(document.querySelector('.presets .current .layoutmock'));
  if(t==='translate')pop($('.threadhead .active .icon'))
 }
 return {before,after,configure,swap,controls,preview,click}
})();
