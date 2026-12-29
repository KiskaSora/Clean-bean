(() => {
'use strict';
const encode = rows => rows.map(r=>JSON.stringify(r)).join('\n');
const bytes = s => new Blob([s]).size;
const fmt = n => n>=1e6 ? (n/1e6).toFixed(2).replace('.',',')+' МБ' : n>=1000 ? (n/1000).toFixed(1).replace('.',',')+' КБ' : n+' Б';
function check(rows){
 if(!Array.isArray(rows)||rows.length<2||!rows[0]?.chat_metadata||typeof rows[0].chat_metadata!=='object'||rows.slice(1).some(m=>typeof m?.mes!=='string'))
  throw Error('Нужен сохранённый чат SillyTavern с заголовком и сообщениями (.jsonl).');
}
function plan(rows,keep,thoughts,swipes){
 let removed=0, skipped=0, count=0, total=0;
 const out=rows.map((m,i)=>{
  if(!i||m.is_user||m.is_system)return m;
  const n=Array.isArray(m.swipes)?m.swipes.length:0;
  total+=Math.max(0,n-1);
  if(i>=rows.length-keep)return m;
  let next={...m};
  if(swipes&&n>1){
   const id=m.swipe_id;
   if(!Number.isInteger(id)||id<0||id>=n||!m.mes.trim()||m.swipes[id]!==m.mes||
      (m.swipe_info!=null&&(!Array.isArray(m.swipe_info)||(m.swipe_info.length&&m.swipe_info.length!==n)))){
    skipped++;return m;
   }
   next.swipes=[m.mes];next.swipe_id=0;
   if(m.swipe_info?.length)next.swipe_info=[m.swipe_info[id]];
   removed+=n-1;
  }
  if(thoughts){
   const strip=x=>{
    if(typeof x?.extra?.reasoning!=='string'||!x.extra.reasoning)return x;
    const extra={...x.extra};delete extra.reasoning;count++;
    return {...x,extra};
   };
   next=strip(next);
   if(Array.isArray(next.swipe_info)) next.swipe_info=next.swipe_info.map(strip);
  }
  return next;
 });
 return {out,removed,skipped,count,total};
}
function download(data,name){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
 a.download=name+'.jsonl';document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
const labels={
 text:'Текст переписки', unused:'Лишние свайпы', copies:'Копии выбранных ответов',
 thoughts:'Рассуждения', images:'Встроенные картинки', extensions:'Поля расширений',
 other:'Остальные данные и формат JSONL'
};
function breakdown(rows,size){
 const bins=Object.fromEntries(Object.keys(labels).map(k=>[k,0]));
 const fields=new Map(),utf=new TextEncoder();
 const length=v=>utf.encode(JSON.stringify(v)).length;
 function add(k,path,n){
  bins[k]+=n;
  fields.set(path,(fields.get(path)||0)+n);
 }
 function visit(v,k,path){
  if(v!==null&&typeof v==='object'){
   if(Array.isArray(v))v.forEach(item=>visit(item,k,path+'[]'));
   else for(const [key,item] of Object.entries(v)){
    const next=/^(extensions?|extension_data|extensionSettings|extension_settings|third_party)$/i.test(key)?'extensions':
      key==='reasoning'&&path.endsWith('.extra')?'thoughts':k;
    visit(item,next,path+'.'+key);
   }
   return;
  }
  let n=length(v);
  if(typeof v==='string'&&/data:image/i.test(v)){
   for(const [uri] of v.matchAll(/data:image\/[\w.+-]+(?:;[\w=.-]+)*;base64,[A-Za-z0-9+/=_-]+/gi)){
    add('images',path+' · изображение',uri.length);n-=uri.length;
   }
  }
  add(k,path,n);
 }
 rows.forEach((m,i)=>{
  if(!i){visit(m,'other','header');return}
  const id=m.swipe_id??(m.swipes?.length===1?0:null);
  const valid=Number.isInteger(id)&&id>=0&&id<m.swipes?.length&&m.swipes[id]===m.mes;
  for(const [key,v] of Object.entries(m)){
   if((key==='swipes'||key==='swipe_info')&&Array.isArray(v)){
    v.forEach((item,j)=>{
     if(valid&&j!==id&&j<m.swipes.length&&!m.is_user&&!m.is_system){
      add('unused',key+'[] · лишние',length(item)+(id<v.length?1:0));
     }else visit(item,valid&&id===j&&key==='swipes'?'copies':'other','msg.'+key+'[]');
    });
   }else visit(v,key==='mes'?'text':'other','msg.'+key);
  }
 });
 bins.other+=size-Object.values(bins).reduce((a,b)=>a+b,0);
 return {bins,fields};
}
const offline=document.getElementById('sora-clean-local');
function show(){
 const dialog=document.createElement('dialog');
 const root=document.createElement('div');
 dialog.append(root);
 const ui=root.attachShadow({mode:'open'});
 dialog.style.cssText='box-sizing:border-box;width:min(94vw,440px);max-height:90dvh;overflow:auto;padding:0;border:1px solid #8885;border-radius:21px;background:var(--SmartThemeBlurTintColor,#25212b);color:var(--SmartThemeBodyColor,#fff6f6);backdrop-filter:blur(35px);margin:auto';
 ui.innerHTML=`<style>
 *{box-sizing:border-box}section{padding:22px;font:15px/1.45 system-ui;text-align:left;overflow-wrap:anywhere}
 header,label,.row{display:flex;align-items:center;justify-content:space-between;gap:9px}
 header{font-size:20px;font-weight:650}small,p{display:block;font-size:13px;opacity:.84;margin:9px 0}
 label{justify-content:flex-start;margin:13px 0}input{accent-color:currentColor;max-width:100%}
 button,select{font:inherit;color:inherit;background:#8882;border:1px solid #8886;border-radius:12px;padding:9px;cursor:pointer}
 option{background:#29242b;color:white}button:hover{background:#8884}button:disabled{opacity:.42;cursor:default}
 button{width:100%;margin-top:8px}#close{width:36px;margin:0;padding:4px}#go{font-weight:bold;background:#9994}
 .card{background:#8882;padding:15px;border-radius:15px;margin:15px 0}.row b{font-size:19px}
 progress{display:block;width:100%;height:9px;accent-color:currentColor;margin:10px 0}
 details{margin:12px 0;border-block:1px solid #8885;font-size:13px;font-variant-numeric:tabular-nums}
 summary{padding:12px 0;cursor:pointer;font-size:15px;font-weight:600}
 .line{display:grid;grid-template-columns:minmax(0,1fr) max-content max-content;gap:7px;align-items:center;padding:6px 0;border-bottom:1px solid #8883}
 .line span+span{min-width:5.6em;text-align:right;white-space:nowrap}
 #tops .line{grid-template-columns:minmax(0,1fr) max-content}
 #tops{margin-bottom:12px}#tops span:first-child{font-family:monospace}
 @media(max-width:380px){section{padding:15px}.line{font-size:12px;gap:4px}.row b{font-size:16px}}
 [hidden]{display:none!important}#status{white-space:pre-line;font-weight:600}
 </style><section><header>Clean Bean<button id="close" aria-label="Закрыть">×</button></header>
 <small id="name"></small><input id="file" type="file" accept=".jsonl,.txt">
 <div id="body" hidden><div class="card"><div class="row">Исходный чат <b id="old"></b></div>
 <div class="row">После очистки <b id="new"></b></div><progress max="100"></progress><span id="gain"></span></div>
 <div id="stats"></div>
 <details id="details"><summary>Что занимает место</summary>
 <div id="bins"></div>
 <small>Лишние свайпы включают их вложения и рассуждения. Копии выбранных ответов хранятся отдельно от текста сообщений. Внешние файлы не учитываются.</small>
 <b>Крупнейшие поля после очистки</b><div id="tops"></div>
 <small>Объём значений по всем сообщениям. Эти поля уже учтены выше. Неопознанные данные расширений входят в остальные данные.</small>
 </details>
 <label><input type="checkbox" id="sw" checked>Убрать невыбранные свайпы</label>
 <label><input type="checkbox" id="th">Удалить тексты рассуждений бота</label>
 <label>Не трогать в конце<select id="keep"><option value="0">0 сообщений</option><option value="5">Последние 5</option><option value="10">Последние 10</option><option value="20">Последние 20</option></select></label>
 <small>Выбранные ответы, твои сообщения и системные записи сохраняются. Отсчёт с конца включает все сообщения.</small>
 <p id="warn"></p><button id="backup">Скачать оригинал · JSONL</button>
 <button id="go"></button><small id="note"></small></div><p id="status" role="status"></p></section>`;
 document.body.append(dialog); dialog.addEventListener('close',()=>dialog.remove());dialog.showModal();
 const $=id=>ui.getElementById(id);
 let rows,raw,source,key,clean,name,busy=false;
 $('close').onclick=()=>dialog.close();
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 const status=s=>$('status').textContent=s;
 let before,afterRows,originalSize,afterSize;
 function renderStats(){
  if(!$('details').open||!afterRows)return;
  before??=breakdown(rows,originalSize);
  const after=breakdown(afterRows,afterSize);
  const line=(host,...values)=>{
   const row=document.createElement('div');row.className='line';
   for(const value of values){
    const cell=document.createElement('span');cell.textContent=value;row.append(cell);
   }
   $(host).append(row);
  };
  $('bins').replaceChildren();$('tops').replaceChildren();
  line('bins','Категория','До','После');
  for(const k of Object.keys(labels).sort((a,b)=>before.bins[b]-before.bins[a])){
   line('bins',labels[k],fmt(before.bins[k]),fmt(after.bins[k]));
  }
  for(const [path,n] of [...after.fields].sort((a,b)=>b[1]-a[1]).slice(0,6))line('tops',path,fmt(n));
 }
 $('details').ontoggle=renderStats;
 function preview(){
  const p=plan(rows,+$('keep').value,$('th').checked,$('sw').checked);
  if(!offline)p.out[0]={...rows[0],chat_metadata:{...rows[0].chat_metadata}};
  if(!offline)delete p.out[0].chat_metadata.integrity;
  clean=(p.removed||p.count)?encode(p.out):raw;
  const a=bytes(raw),b=bytes(clean),gain=a-b;
  originalSize=a;afterSize=b;afterRows=clean===raw?rows:p.out;
  renderStats();
  $('old').textContent=fmt(a);$('new').textContent=fmt(b);
  ui.querySelector('progress').value=100*b/a;
  $('gain').textContent='Экономия '+fmt(Math.max(0,gain))+' · '+Math.max(0,100*gain/a).toFixed(1).replace('.',',')+' %';
  $('stats').textContent='Сообщений '+(rows.length-1)+' · Уйдёт свайпов '+p.removed+' из '+p.total;
  $('warn').textContent=(p.skipped?'Пропущено сообщений с расхождениями в свайпах — '+p.skipped+'. ':'')+($('th').checked?'Удаляемых полей reasoning — '+p.count+'. ':'');
  $('go').disabled=!(p.removed||p.count)||gain<=0;
  status($('go').disabled?'При этих настройках нечего сокращать.':'');
 }
 function ready(){
  before=null;check(rows);$('body').hidden=false;$('name').textContent=name;
  $('go').textContent=offline?'Скачать очищенную копию':'Создать очищенный чат';
  $('note').textContent=offline?'Файл обрабатывается в этом браузере. Исходный файл остаётся у тебя.':'Оригинал останется в списке чатов как резервная копия. Новый чат займёт дополнительное место.';
  preview();
 }
 for(const id of ['sw','th','keep'])$(id).onchange=preview;
 $('backup').onclick=()=>download(raw,'Backup-'+Date.now());
 function current(){
  const c=window.SillyTavern.getContext(),char=c.characters[c.characterId];
  if(c.groupId!=null||!char?.avatar||!c.getCurrentChatId()||!c.chat.length)throw Error('Открой личный чат с персонажем.');
  if(c.isGenerating?.()||document.querySelector('.edit_textarea'))throw Error('Заверши генерацию или редактирование и открой очистку заново.');
  return {avatar_url:char.avatar,ch_name:char.name,file_name:c.getCurrentChatId()};
 }
 async function api(route,params){
  const r=await fetch('/api/chats/'+route,{method:'POST',headers:window.SillyTavern.getContext().getRequestHeaders(),body:JSON.stringify(params),cache:'no-store'});
  if(!r.ok)throw Error('Таверна вернула ошибку '+r.status+'. Оригинал не изменён.');
  return r.json();
 }
 function unchanged(){
  if(JSON.stringify(current())!==key||encode(window.SillyTavern.getContext().chat.map(m=>({mes:m.mes,id:m.swipe_id,s:m.swipes})))!==encode(rows.slice(1).map(m=>({mes:m.mes,id:m.swipe_id,s:m.swipes}))))
   throw Error('Чат изменился или ещё не сохранён. Открой очистку заново.');
 }
 $('file').hidden=!offline;
 if(offline){
  $('name').textContent='Выбери экспорт чата SillyTavern в формате JSONL. Всё обрабатывается локально.';
  $('file').onchange=async()=>{
   const file=$('file').files[0];if(!file)return;
   $('body').hidden=true;$('file').disabled=true;
   try{raw=await file.text();rows=raw.split(/\r?\n/).filter(l=>l.trim()).map(l=>JSON.parse(l));name=file.name;ready()}
   catch{status('Не удалось прочитать чат. Выбери исходный JSONL из SillyTavern.')}
   finally{$('file').disabled=false}
  };
 }else{
  status('Проверяю сохранённую переписку…');
  (async()=>{source=current();key=JSON.stringify(source);rows=await api('get',source);check(rows);unchanged();raw=encode(rows);name=source.file_name;ready()})().catch(e=>status(e.message));
 }
 $('go').onclick=async()=>{
  if(offline){download(clean,'Clean-'+Date.now());return}
  if(busy)return;
  busy=true;ui.querySelectorAll('input,select,button').forEach(b=>b.disabled=true);
  let created='';
  try{
   unchanged();status('Сверяю оригинал…');
   if(encode(await api('get',source))!==raw)throw Error('Запись изменилась. Повтори анализ.');
   unchanged();
   const suffix=Array.from(crypto.getRandomValues(new Uint32Array(2)),v=>v.toString(16)).join('');
   const target={...source,file_name:'Clean-'+new Date().toISOString().slice(0,10)+'-'+suffix};
   const copy=clean.split('\n').map(l=>JSON.parse(l));
   delete copy[0].chat_metadata.integrity;
   status('Сохраняю отдельную копию…');
   const response=await api('save',{...target,chat:copy,force:false,new_chat:true});
   if(!response.ok)throw Error('Сохранение не подтверждено.');
   created=target.file_name;
   const result=encode(await api('get',target));
   if(result!==encode(copy))throw Error('Содержимое копии не совпало с расчётом.');
   $('new').textContent=fmt(bytes(result));
   status('Копия проверена. Открой её в списке чатов персонажа.\n'+created+'\nОригинал сохранён.');
  }catch(e){status(e.message+(created?'\nПроверь копию '+created+'.':'')+'\nИсходный чат не перезаписывался.')}
  finally{busy=false;$('close').disabled=false;$('backup').disabled=false}
 };
}
if(offline){offline.onclick=show;show();}
else{
 const mount=()=>{
  const host=document.getElementById('extensions_settings');
  if(!host||document.getElementById('sora-clean-open'))return false;
  const button=document.createElement('button');button.type='button';button.className='menu_button';
  button.id='sora-clean-open';button.style.cssText='width:100%;margin:6px 0;white-space:normal';
  button.textContent='Clean Bean · Очистка чата';button.onclick=show;host.append(button);return true;
 };
 if(!mount()){const observer=new MutationObserver(()=>{if(mount())observer.disconnect()});observer.observe(document.body,{childList:true,subtree:true})}
}
})();
