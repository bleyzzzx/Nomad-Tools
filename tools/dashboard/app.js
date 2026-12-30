const $=id=>document.getElementById(id);
const date=ms=>ms?new Date(ms).toLocaleString('ru-RU'):'нет замера';
const num=n=>Number(n).toLocaleString('ru-RU');
const labels={rolling:'5 ч',primary:'5 ч',weekly:'Неделя',secondary:'Неделя',monthly:'Месяц'};
let state,tab='recent',online=false,busy=false,seq=0;
function add(parent,text,cls='',tag='div'){
  const el=document.createElement(tag); el.className=cls; el.textContent=text; parent.append(el);return el;
}
function meter(p,name,n){
  const d=add(p,'','meter');
  add(d,name);const bar=add(d,'','','progress');bar.max=100;bar.value=n;bar.setAttribute('aria-label',name);
  add(d,Math.round(n)+'%',n>=90?'warn':'','span');
}
async function api(path,body){
  const opts={headers:{'X-Nomad':'dashboard'},signal:AbortSignal.timeout(8000)};
  if(body){opts.method='POST';opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
  const r=await fetch(path,opts);
  if(!r.ok)throw Error(r.status===409?'Состояние изменилось. Обновите данные.':r.status===404?'Сводка отсутствует.':'Не удалось выполнить запрос.');
  return r.json();
}
function renderTab(){
  const box=$('content');box.replaceChildren();
  const list=state[tab];
  if(!list.length)add(box,({recent:'Здесь появятся отчёты после первого запуска команды.',models:'Пока нет данных о моделях этого шлюза. Запустите команду или бенчмарк.',facts:'В памяти проекта пока нет фактов.'})[tab],'','p');
  for(const item of list){
    const row=add(box,'','row'),main=add(row,'');
    if(tab==='recent'){
      add(main,item.task||item.name,'','strong');
      add(main,date(item.at)+' · '+[...new Set(item.models||[])].join(', '),'muted');
      const btn=add(row,'Сводка','','button');
      btn.onclick=async()=>{
        try{$('report').textContent=(await api('/report/'+encodeURIComponent(item.name))).text;$('reader').showModal();}
        catch(e){$('alert').textContent=e.message;}
      };
    }else if(tab==='models'){
      add(main,item.id,'','strong');
      add(main,item.count?'Успешно '+item.ok+' из '+item.count+' · '+item.status:'Нет истории запросов','muted');
      if(item.score)add(row,'Тесты '+item.score.passed+'/'+item.score.total+' · '+(item.score.meanMs/1000).toFixed(1)+' с');
    }else{
      add(main,item.topic,'','strong');add(main,item.fact);add(main,date(item.updated)+' · '+item.source,'muted');
    }
  }
}
function draw(){
  if(!state)return;
  const {project,provider,policy,idle,job,recent}=state;
  $('project').textContent=project;$('provider').textContent=provider+' · '+policy;
  $('notice').textContent='Задание и контекст проекта будут отправлены через '+provider+' ('+policy+'). Запуск расходует лимит.';
  const active=['running','stopping'].includes(job?.status);
  $('job').textContent=({running:'Задача выполняется',stopping:'Остановка…',failed:'Ошибка запуска',finished:'Запуск завершён',stopped:'Остановлено'})[job?.status]||'Нет активных задач в панели';
  $('new').disabled=busy||active||!online;$('stop').hidden=!active;$('stop').disabled=busy||!online||job?.status==='stopping';
  const stale=!idle?.at||Date.now()-idle.at>45000;
  $('idle').textContent=!idle?'Не подключён':idle.paused?'Запрошена пауза':stale?'Нет свежего сигнала':idle.reason;
  $('details').textContent=idle?'Готово '+idle.done+' · Сигнал '+date(idle.at):'Добавьте --idle с путём к папке IdleAgents.';
  $('pause').hidden=!idle;$('pause').disabled=busy||!online;
  $('pause').textContent=idle?.paused?'Возобновить':'Пауза';
  $('meters').replaceChildren();
  for(const [key,m] of Object.entries(idle?.meters||{})){
    const g=add($('meters'),'','group');add(g,key==='codex'?'Codex':'OpenCode Go','','strong');
    const old=Date.now()-m.at>3600000;
    add(g,(old?'Расход по старому замеру · ':'Расход · ')+date(m.at),old?'warn':'muted');
    for(const v of m.values||[])meter(g,labels[v.name]||v.name,v.percent);
  }
  $('usage').replaceChildren();
  const g=add($('usage'),'','group'),b=recent[0]?.budget;
  add(g,'Последний запуск проекта','','strong');
  if(b){
    add(g,recent[0].task);meter(g,'Бюджет',100*b.charged/b.limit);
    add(g,num(b.charged)+' из '+num(b.limit)+' токенов с учётом резерва. Шлюз сообщил '+num(b.reported)+'.','muted');
  }else add(g,'Данных о расходе токенов пока нет.','muted');
  $('updated').textContent='Обновлено '+date(state.at);renderTab();
}
async function refresh(){
  const n=++seq;
  try{
    const next=await api('/state');if(n!==seq)return;
    state=next;online=true;
  }catch{if(n!==seq)return;online=false;}
  $('health').textContent=online?'На связи':'Нет связи';$('health').classList.toggle('warn',!online);
  draw();
}
async function act(body){
  if(!online||busy)return;
  busy=true;$('alert').textContent='';draw();
  try{await api('/action',body);}catch(e){$('alert').textContent=e.message;}
  finally{busy=false;await refresh();}
}
$('refresh').onclick=refresh;
$('pause').onclick=()=>act({action:state.idle.paused?'resume':'pause',expected:state.idle.paused});
$('stop').onclick=()=>{if(confirm('Остановить текущую задачу Nomad?'))act({action:'stop',id:state.job.id});};
$('new').disabled=true;
$('new').onclick=()=>$('compose').showModal();
$('cancel').onclick=()=>$('compose').close();
$('close').onclick=()=>$('reader').close();
$('taskForm').onsubmit=e=>{
  e.preventDefault();const data=Object.fromEntries(new FormData(e.target));
  $('compose').close();act({...data,tokens:Number(data.tokens),action:'run'});
};
for(const btn of document.querySelectorAll('nav button'))btn.onclick=()=>{
  document.querySelector('.selected').classList.remove('selected');btn.classList.add('selected');
  tab=btn.dataset.tab;if(state)renderTab();
};
refresh();setInterval(()=>{if(!document.hidden&&!busy)refresh();},10000);