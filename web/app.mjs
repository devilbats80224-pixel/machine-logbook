import {models,chambers,types,shifts,statuses,taipeiInput,search,record,followup,canonical,change,applyChange,seed} from './core.mjs';
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const get=id=>document.getElementById(id);
const facets={chamber:['Chamber',chambers],type:['事件類型',types],shift:['班別',shifts],status:['狀態',statuses]};
const selection=(key,label,choices,any=false)=>{
  const wrapper=el('label',label), select=el('select');
  select.name=key;
  if(any)select.add(new Option('全部',''));
  choices.forEach(value=>select.add(new Option(value,value)));
  wrapper.append(select);
  return {wrapper,select};
};
const input=(name,label,max,required=true)=>{
  const wrapper=el('label',label), field=el('input');
  field.name=name;field.required=required;field.maxLength=max;
  wrapper.append(field);return wrapper;
};
const filters={};
const entryForm=get('entry');
for(const [key,label] of [['model','機型'],['machine','Tool ID']]){
  const w=input(key,label,60), field=w.querySelector('input');
  field.placeholder=key==='model'?'例：示範 5500':'例：DEMO-A02';
  field.setAttribute('list',key+'-suggestions');
  const ds=el('datalist');ds.id=key+'-suggestions';w.append(ds);get('entry-fields').append(w);
}
const toolFilter=input('machine','Tool ID',60,false);
const toolField=toolFilter.querySelector('input');toolField.placeholder='全部或輸入 Tool ID';toolField.setAttribute('list','machine-suggestions');
get('filters').append(toolFilter);
filters.machine=toolField;
toolField.addEventListener('input',render);
for(const [key,[label,items]] of Object.entries(facets)){
  const field=selection(key,label,items,true); filters[key]=field.select;
  field.select.addEventListener('change',render); get('filters').append(field.wrapper);
  if(key!=='status')get('entry-fields').append(selection(key,label,items).wrapper);
}
const eventField=input('eventAt','事件時間（台灣時間）',30);
const eventInput=eventField.querySelector('input');
eventInput.type='datetime-local';get('entry-fields').append(eventField);
const preselect = (new URLSearchParams(location.search).get('tool') ?? new URLSearchParams(location.search).get('machine') ?? '').trim().slice(0,60);
if(preselect){filters.machine.value=preselect;entryForm.elements.machine.value=preselect;}
let model='',showArchived=false,editing=null;
function rowLabels(group){
 [...get(group).querySelectorAll('.field-row')].forEach((row,i)=>{
   const name=(group==='actions'?'Action ':'料號 ')+(i+1);
   row.querySelector('.field-caption').textContent=name;
   row.querySelector('button').setAttribute('aria-label','移除 '+name);
   row.querySelector('input').required=group==='actions'&&i===0;
 });
}
function addRow(group,value='',focus=false){
 const target=get(group);
 if(target.children.length>=30){toast('每組最多 30 格');return;}
 const row=el('div'), w=input(group,'',group==='actions'?600:80,false), field=w.querySelector('input');
 row.className='field-row';const caption=el('span');caption.className='field-caption';w.prepend(caption);field.value=value;field.placeholder=group==='actions'?'例：更換密封件':'例：DEMO-OR-042';
 const remove=el('button','移除');remove.type='button';remove.className='quiet';
 remove.onclick=()=>{if(target.children.length===1)field.value='';else row.remove();rowLabels(group);};
 row.append(w,remove);target.append(row);rowLabels(group);if(focus)field.focus();
}
function formRows(r){
 for(const group of ['actions','parts']){get(group).replaceChildren();const values=r?.[group];(values?.length?values:['']).forEach(v=>addRow(group,v));}
}
function finishEditing(r=null){
 editing=r; const editingNow=!!r;
 get('entry-title').textContent=editingNow?'編輯紀錄':'記一筆';
 get('save-entry').textContent=editingNow?'儲存更正':'儲存紀錄';
 get('cancel-edit').hidden=!editingNow;
 if(r)for(const field of ['model','machine','chamber','type','shift'])entryForm.elements[field].value=r[field];
 eventInput.value=taipeiInput(r?.eventAt??new Date().toISOString());
 formRows(r);
 if(r){location.hash='new';entryForm.elements.model.focus();}
}
get('add-action').onclick=()=>addRow('actions','',true);
get('add-part').onclick=()=>addRow('parts','',true);
get('cancel-edit').onclick=()=>{entryForm.reset();finishEditing();};
finishEditing();
const key='machine-logbook-demo-v1';
let rows=structuredClone(seed), online=false, timer;
try{const saved=localStorage.getItem(key);if(saved)rows=JSON.parse(saved).map(canonical);}catch{}
function toast(msg){get('feedback').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>get('feedback').textContent='',3500);}
function sync(){
 try{localStorage.setItem(key,JSON.stringify(rows));}
 catch{toast('這個瀏覽器無法保存；本頁關閉後會遺失。');}
}
async function req(path,body){
 const r=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(4500)}:{cache:'no-store',signal:AbortSignal.timeout(4500)});
 if(!r.headers.get('content-type')?.includes('application/json'))throw new Error('無共用服務');
 const j=await r.json(); if(!r.ok)throw new Error(j.error||'儲存失敗');return j;
}
async function reload(){rows=(await req('/api/records')).map(canonical);render();}
function format(v){return new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Taipei'}).format(new Date(v));}
function render(){
 const f={q:get('keywords').value,model,archived:showArchived,...Object.fromEntries(Object.entries(filters).map(([k,n])=>[k,n.value.trim()]))};
 f.machine=rows.find(r=>r.machine.toLowerCase()===f.machine.toLowerCase())?.machine??f.machine;
 const modelNames=[...new Set([...models,...rows.map(r=>r.model)])];
 for(const [key,values] of [['model',modelNames],['machine',[...new Set(rows.map(r=>r.machine))].sort()]]){
   get(key+'-suggestions').replaceChildren(...values.map(v=>{const option=el('option');option.value=v;return option;}));
 }
 get('model-tabs').replaceChildren(...['',...modelNames].map(value=>{
   const button=el('button',value||'全部機型');button.type='button';button.className='chip';
   button.setAttribute('aria-pressed',String(value===model));button.onclick=()=>{model=value;render();[...get('model-tabs').children].find(b=>b.getAttribute('aria-pressed')==='true')?.focus();};return button;
 }));
 get('archived').textContent=showArchived?'回到一般紀錄':'已刪除';
 get('archived').setAttribute('aria-pressed',String(showArchived));
 const out=search(rows,f);get('pending').setAttribute('aria-pressed',String(f.status==='待驗證'));
 get('count').textContent='找到 '+out.length+' 筆';get('list').replaceChildren();
 if(!out.length){get('list').append(el('p','找不到符合的紀錄。試著拿掉一個篩選條件。'));return;}
 for(const r of out){
   const art=el('article');art.className='event'+(r.archived?' archived':'');
   const meta=el('div');meta.className='meta';
   const left=el('strong',r.model+' · '+r.machine+' · Chamber '+r.chamber+' · '+r.type+' · '+r.shift);
   const right=el('span',r.status);right.className='badge state';right.dataset.state=r.status;meta.append(left,right);
   const time=el('time','事件 '+format(r.eventAt));time.dateTime=r.eventAt;
   const logged=el('time','登錄 '+format(r.created)+' · '+r.actor);logged.dateTime=r.created;
   const times=el('p');times.className='event-times';times.append(time,logged);
   art.append(meta,times);
   for(const [label,entries,tag] of [['動作',r.actions,'ol'],['料號',r.parts,'ul']]){
     if(!entries.length)continue;
     const items=el(tag);items.className='timeline-items';
     entries.forEach(value=>items.append(el('li',value)));art.append(el('strong',label),items);
   }
   const controls=el('div');controls.className='row-controls';
   if(!r.archived){const edit=el('button','編輯');edit.type='button';edit.className='quiet';edit.onclick=()=>finishEditing(r);controls.append(edit);}
   const archive=el('button',r.archived?'還原':'刪除');archive.type='button';archive.className='quiet';
   archive.onclick=async()=>{
     const kind=r.archived?'restore':'archive';
     if(kind==='archive'&&!window.confirm('將這筆移到「已刪除」？之後可以還原。'))return;
     archive.disabled=true;
     try{await revise(r,kind,{});toast(kind==='archive'?'已移到「已刪除」':'已還原');}
     catch(err){toast(err.message);}finally{archive.disabled=false;}
   };
   controls.append(archive);art.append(controls);
   if(r.revisions.length){
     const details=el('details');details.append(el('summary','變更紀錄'));
     const changes=el('ol');changes.className='updates';
     r.revisions.forEach(v=>{
       const li=el('li',format(v.at)+' · '+v.actor+' · '+({edit:'編輯',archive:'刪除',restore:'還原'}[v.kind]));
       if(v.previous)li.append(el('p','更正前：'+v.previous.model+' / '+v.previous.machine+' / Chamber '+v.previous.chamber+' / '+v.previous.type+' / '+v.previous.shift+' / 事件 '+format(v.previous.eventAt??r.created)+'；動作：'+v.previous.actions.join('、')+'；料號：'+(v.previous.parts.join('、')||'無')));
       changes.append(li);
     });
     details.append(changes);art.append(details);
   }
   const list=el('ol');list.className='updates';
   r.updates.forEach(v=>list.append(el('li',format(v.at)+' · '+v.actor+' · '+v.status+'：'+v.note)));
   if(r.updates.length)art.append(list);
   if(r.archived){get('list').append(art);continue;}
   const details=el('details');details.append(el('summary','補驗證／交接'));
   const form=el('form');const status=selection('status','結果',statuses);status.select.value=r.status;
   const submit=el('button','加到紀錄');submit.className='primary';
   form.append(status.wrapper,input('note','補充內容',600),submit);
   form.addEventListener('submit',async e=>{
     e.preventDefault();submit.disabled=true;const data=Object.fromEntries(new FormData(form));
     try{
       if(online){await req('/api/records/'+encodeURIComponent(r.id)+'/updates',data);await reload();}
       else{const u=followup(data,new Date().toISOString(),'本機示範');r.updates.push(u);r.status=u.status;sync();render();}
       toast('已補上，原紀錄保留');
     }catch(err){toast(err.message);}finally{submit.disabled=false;}
   });
   details.append(form);art.append(details);get('list').append(art);
 }
}
get('keywords').addEventListener('input',render);
get('pending').onclick=()=>{filters.status.value=filters.status.value==='待驗證'?'':'待驗證';render();};
get('archived').onclick=()=>{showArchived=!showArchived;render();};
get('clear').onclick=()=>{Object.values(filters).forEach(field=>field.value='');get('keywords').value='';model='';showArchived=false;render();};
async function revise(r,kind,data){
 const input={...data,expectedRevision:r.revisions.length};
 if(online){await req('/api/records/'+encodeURIComponent(r.id)+'/'+kind,input);await reload();}
 else{applyChange(r,change(kind,input,r,new Date().toISOString(),'本機示範'));sync();render();}
}
get('entry').addEventListener('submit',async e=>{
 e.preventDefault();const form=e.currentTarget, button=get('save-entry');button.disabled=true;
 const fields=new FormData(form);const data={...Object.fromEntries(fields),actions:fields.getAll('actions'),parts:fields.getAll('parts')};
 const edit=editing;
 try{
   if(edit)await revise(edit,'edit',data);
   else if(online){await req('/api/records',data);await reload();}
   else{rows.push(record(data,globalThis.crypto?.randomUUID?.()||String(Date.now())+'-'+Math.random(),new Date().toISOString(),'本機示範'));sync();}
   finishEditing();get('clear').click();model=data.model.trim();filters.machine.value=data.machine.trim();render();location.hash='history';
   toast(edit?'更正已儲存，可查舊版':'已儲存，列為待驗證');
 }catch(err){toast(err.message);}finally{button.disabled=false;}
});
render();
if(location.protocol!=='file:'&&!globalThis.STANDALONE_LOGBOOK){
 req('/api/records').then(data=>{
   online=true;rows=data.map(canonical);get('mode').textContent='共用示範';get('notice').textContent='連線至共用示範服務。僅限假資料，正式環境須設定登入和存取權限。';render();
 }).catch(()=>{});
}
