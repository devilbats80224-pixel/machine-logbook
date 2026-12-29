import {models,chambers,types,shifts,statuses,taipeiInput,search,partItemsOf,record,followup,canonical,change,applyChange,seed,inviteTokenFromPastedLink,openSharedRecordView} from './core.mjs';
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const get=id=>document.getElementById(id);
const shared=!!document.querySelector('meta[name="logbook-mode"][content="shared"]');
let identity=null, pagedViewer=null, pagedEdit=null;
const isViewer=()=>shared&&identity?.role==='viewer';
const newChamberOption='@logbook:add-chamber';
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
  field.placeholder=shared?(key==='model'?'輸入機型':'輸入 Tool ID'):(key==='model'?'例：示範 5500':'例：DEMO-A02');
  field.setAttribute('list',key+'-suggestions');
  const ds=el('datalist');ds.id=key+'-suggestions';w.append(ds);get('entry-fields').append(w);
}
const toolFilter=input('machine','Tool ID',60,false);
const toolField=toolFilter.querySelector('input');toolField.placeholder='全部或輸入 Tool ID';toolField.setAttribute('list','machine-suggestions');
get('filters').append(toolFilter);
filters.machine=toolField;
toolField.addEventListener('input',render);
for(const [key,[label,items]] of Object.entries(facets)){
  const field=selection(key,label,shared&&key==='chamber'?[]:items,true); filters[key]=field.select;
  field.select.setAttribute('aria-label',label);
  field.select.addEventListener('change',render); get('filters').append(field.wrapper);
  if(key!=='status'){
    const entry=selection(key,label,items);
    if(key==='chamber')entry.select.add(new Option('＋ 新增 Chamber',newChamberOption));
    get('entry-fields').append(entry.wrapper);
  }
}
const chamberEntry=entryForm.elements.chamber;
const newChamber=input('newChamber','新增 Chamber 名稱',48);
const chamberInput=newChamber.querySelector('input');
chamberInput.placeholder='例：PM-7';
function showChamberName(focus=false){
 const add=chamberEntry.value===newChamberOption;
 newChamber.hidden=!add;chamberInput.disabled=!add;chamberInput.required=add;
 if(add&&focus)chamberInput.focus();
}
get('entry-fields').append(newChamber);
chamberEntry.addEventListener('change',()=>showChamberName(true));showChamberName();
const eventFields=el('fieldset');eventFields.className='event-fields';
eventFields.append(el('legend','事件時間（台灣時間）'));
const eventGrid=el('div');eventGrid.className='grid event-grid';
const dateField=input('eventDate','事件日期',10), clockField=input('eventClock','事件時間',5);
const eventDate=dateField.querySelector('input'), eventClock=clockField.querySelector('input');
eventDate.type='date';eventClock.type='time';
eventGrid.append(dateField,clockField);eventFields.append(eventGrid);get('entry-fields').append(eventFields);
const preselect = (new URLSearchParams(location.search).get('tool') ?? new URLSearchParams(location.search).get('machine') ?? '').trim().slice(0,60);
if(preselect){filters.machine.value=preselect;entryForm.elements.machine.value=preselect;}
let model='',showArchived=false,editing=null;
const groupState=new Map();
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
 row.className='field-row';const caption=el('span');caption.className='field-caption';w.prepend(caption);field.value=group==='parts'&&typeof value==='object'?value.number:value;field.placeholder=group==='actions'?'例：更換密封件':shared?'輸入料號':'例：DEMO-OR-042';
 const remove=el('button','移除');remove.type='button';remove.className='quiet';
 let material;
 if(group==='parts'){
   material=input('partName','耗材名稱',120,false);
   const n=material.querySelector('input');n.value=typeof value==='object'?value.name:'';n.placeholder='例：密封件';
 }
 remove.onclick=()=>{if(target.children.length===1){field.value='';if(material)material.querySelector('input').value='';}else row.remove();rowLabels(group);};
 row.append(w);if(material)row.append(material);row.append(remove);target.append(row);rowLabels(group);if(focus)field.focus();
}
function formRows(r){
 for(const group of ['actions','parts']){get(group).replaceChildren();const values=group==='parts'?partItemsOf(r):r?.[group];(values?.length?values:['']).forEach(v=>addRow(group,v));}
}
function finishEditing(r=null){
 editing=r; const editingNow=!!r;
 if(!r)pagedEdit=null;
 get('entry-title').textContent=editingNow?'編輯紀錄':'記一筆';
 get('save-entry').textContent=editingNow?'儲存更正':'儲存紀錄';
 get('cancel-edit').textContent=editingNow?'取消編輯':'取消';
 if(r){
   if(![...chamberEntry.options].some(option=>option.value===r.chamber))
     chamberEntry.add(new Option(r.chamber,r.chamber),chamberEntry.options.length-1);
   for(const field of ['model','machine','chamber','type','shift'])entryForm.elements[field].value=r[field];
 }
 [eventDate.value,eventClock.value]=taipeiInput(r?.eventAt??new Date().toISOString()).split('T');
 formRows(r);showChamberName();
 if(r){get('new').hidden=false;location.hash='new';entryForm.elements.model.focus();}
}
get('add-action').onclick=()=>addRow('actions','',true);
get('add-part').onclick=()=>addRow('parts','',true);
get('cancel-edit').onclick=()=>{entryForm.reset();finishEditing();get('new').hidden=true;location.hash='history';};
for(const link of document.querySelectorAll('[data-start]'))link.addEventListener('click',e=>{
 e.preventDefault();get('new').hidden=false;
 if(!editing&&!entryForm.elements.model.value&&model)entryForm.elements.model.value=model;
 get('new').scrollIntoView({block:'start'});
 entryForm.elements.model.focus({preventScroll:true});
});
if(location.hash==='#new')get('new').hidden=false;
finishEditing();
const key='machine-logbook-demo-v1';
let rows=shared?[]:structuredClone(seed), online=false, timer;
if(!shared)try{const saved=localStorage.getItem(key);if(saved)rows=JSON.parse(saved).map(canonical);}catch{}
function toast(msg){get('feedback').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>get('feedback').textContent='',3500);}
function sync(){
 try{localStorage.setItem(key,JSON.stringify(rows));}
 catch{toast('這個瀏覽器無法保存；本頁關閉後會遺失。');}
}
async function req(path,body,{signal}={}){
 const deadline=AbortSignal.timeout(4500), requestSignal=signal?AbortSignal.any([signal,deadline]):deadline;
 const r=await fetch(shared?path.replace(/^\/api\//,'/api/shared/'):path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:requestSignal}:{cache:'no-store',signal:requestSignal});
 if(r.status===204)return null;
 if(!r.headers.get('content-type')?.includes('application/json'))throw new Error('無共用服務');
 const j=await r.json(); if(!r.ok)throw Object.assign(new Error(j.error||'儲存失敗'),{status:r.status,code:j.code});return j;
}
let readbackNeeded=false, recordWriteActive=false, listReadActive=false;
let unknownWrite=false, unknownListRefreshed=false;
const handoffDrafts=new Map(); // Tab-local, never sent again by refresh.
const unknownBeforeRefresh='未收到儲存結果。請先重新讀取清單確認，再決定是否重送。';
const unknownAfterRefresh='清單已更新，儲存結果仍未確認。請檢查紀錄，若有篩選可先清除。';
function recordReadbackMessage(message){
 readbackNeeded=!!message;
 get('record-readback').textContent=message;
 get('resolve-record-write').hidden=!(unknownWrite&&unknownListRefreshed);
 get('save-entry').disabled=readbackNeeded;
 // Only mutation controls are locked while the list is stale. Browsing remains available.
 for(const control of get('list').querySelectorAll('[data-record-write]'))control.disabled=readbackNeeded;
}
async function reload(){
 if(pagedViewer){
  await pagedViewer.restart();
  if(unknownWrite){unknownListRefreshed=true;recordReadbackMessage(unknownAfterRefresh);}
  return;
 }
 if(shared){
   const picked=await openSharedRecordView({request:req,openPaged:async()=>{
     const {mountPagedViewer}=await import('./paged-viewer.mjs');
     pagedViewer=mountPagedViewer({get,req,readFilters:()=>{
       const fields=Object.fromEntries(Object.entries(filters).map(([key,node])=>[key,node.value.trim()]));
       return {...fields,model,q:get('keywords').value,...dateFilter(),archive:showArchived};
     },setModel:value=>{model=value;render();},role:identity.role,
     onEdit:(header,submit,draft)=>{
      if(!header){if(pagedEdit){pagedEdit=null;finishEditing();get('new').hidden=true;}return;}
      pagedEdit=submit;finishEditing({...header,...draft});
     },notify:toast});
     await pagedViewer.ready;return null;
   }});
   if(pagedViewer)return;
   rows=picked.map(canonical);
 }else rows=(await req('/api/records')).map(canonical);
 // A fresh list may be filtered, or an identical note may belong to another write.
 // Without an acknowledgement we cannot infer the result from matching text.
 if(unknownWrite)unknownListRefreshed=true;
 recordReadbackMessage(unknownWrite?unknownAfterRefresh:'');
 render();
}
get('resolve-record-write').onclick=()=>{
 if(!unknownWrite||!unknownListRefreshed||recordWriteActive||listReadActive)return;
 if(!window.confirm('清單更新不代表上次沒有儲存。你已核對、確定要解除鎖定嗎？解除後不會自動重送，草稿會保留。'))return;
 unknownWrite=false;unknownListRefreshed=false;
 recordReadbackMessage('');
};
function recordMutationBlocked(){
 if(pagedViewer&&!pagedViewer.canMutate()){toast('請先核對前一筆操作，系統不會重送。');return true;}
 if(recordWriteActive||listReadActive||readbackNeeded){
   toast(readbackNeeded?'請先重新讀取清單，不要重複送出。':'正在處理紀錄，請稍候。');
   return true;
 }
 return false;
}
async function saveSharedRecord(path,data,confirmed,rememberDraft){
 recordWriteActive=true;
 try{
   try{await req(path,data);}
   catch(err){
     if(!err.status||err.status>=500){
       unknownWrite=true;unknownListRefreshed=false;
       rememberDraft?.();
       recordReadbackMessage(unknownBeforeRefresh);
     }else toast(err.message);
     return;
   }
   confirmed();
   try{await reload();}
   catch{recordReadbackMessage('已儲存，但清單更新失敗。請重新讀取，不必再送出。');}
 }finally{recordWriteActive=false;}
}
function attachRecordListRefresh(){
 if(get('refresh-records'))return;
 const button=el('button','重新讀取');button.id='refresh-records';button.className='quiet';button.type='button';button.onclick=refreshRecordList;
 get('notice').append(' ',button);
}
async function refreshRecordList(){
 if(listReadActive||recordWriteActive)return;
 listReadActive=true;
 try{await reload();}
 catch{toast('清單暫時無法讀取，請稍後再試。');}
 finally{listReadActive=false;}
}
function format(v){return new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Taipei'}).format(new Date(v));}
function dateFilter(){
 const mode=get('date-mode').value, range=mode==='range';
 get('date-single-wrap').hidden=range;get('date-from-wrap').hidden=!range;get('date-to-wrap').hidden=!range;
 return range?{dateFrom:get('date-from').value,dateTo:get('date-to').value}:{
  dateFrom:get('date-single').value,dateTo:get('date-single').value};
}
function fold(key, title, className, defaultOpen){
 const node=el('details');node.className=className;node.dataset.key=key;
 const heading=el('summary',title);node.append(heading);
 node.open=groupState.get(key)??defaultOpen;
 heading.addEventListener('click',()=>groupState.set(key,!node.open));
 return node;
}
function refreshChambers(){
 const names=[...new Set(rows.map(r=>r.chamber))],filterNames=[...new Set(rows.filter(r=>r.archived===showArchived).map(r=>r.chamber))];
 for(const [select,all] of [[filters.chamber,true],[chamberEntry,false]]){
    const current=select.value,choices=all&&shared?filterNames:[...new Set([...chambers,...names])];
    select.replaceChildren(...(all?[new Option('全部','')]:[]),...choices.map(v=>new Option(v,v)),...(all?[]:[new Option('＋ 新增 Chamber',newChamberOption)]));
    if([...select.options].some(o=>o.value===current))select.value=current;
 }
 showChamberName();
}
function render(){
 if(pagedViewer){
   get('archived').textContent=showArchived?'回到一般紀錄':'已刪除';
   get('archived').setAttribute('aria-pressed',String(showArchived));
   const {dateFrom,dateTo}=dateFilter();
   get('date-hint').hidden=!(dateFrom&&dateTo&&dateFrom>dateTo);
   return pagedViewer.refreshFilters();
 }
 refreshChambers();
 const f={q:get('keywords').value,model,archived:showArchived,...dateFilter(),...Object.fromEntries(Object.entries(filters).map(([k,n])=>[k,n.value.trim()]))};
 f.machine=rows.find(r=>r.machine.toLowerCase()===f.machine.toLowerCase())?.machine??f.machine;
 const modelNames=[...new Set([...(shared?[]:models),...(shared?rows.filter(r=>r.archived===showArchived):rows).map(r=>r.model)])];
 for(const [key,values] of [['model',modelNames],['machine',[...new Set(rows.map(r=>r.machine))].sort()]]){
   get(key+'-suggestions').replaceChildren(...values.map(v=>{const option=el('option');option.value=v;return option;}));
 }
 get('model-tabs').replaceChildren(...['',...modelNames].map(value=>{
   const button=el('button',value||'全部機型');button.type='button';button.className='chip';
   button.setAttribute('aria-pressed',String(value===model));button.onclick=()=>{model=value;render();[...get('model-tabs').children].find(b=>b.getAttribute('aria-pressed')==='true')?.focus();};return button;
 }));
 get('archived').textContent=showArchived?'回到一般紀錄':'已刪除';
 get('archived').setAttribute('aria-pressed',String(showArchived));
 const invalid=f.dateFrom&&f.dateTo&&f.dateFrom>f.dateTo;
 get('date-hint').hidden=!invalid;
 const out=invalid?[]:search(rows,f);
 get('count').textContent='找到 '+out.length+' 筆';get('list').replaceChildren();
 if(!out.length){get('list').append(el('p','找不到符合的紀錄。試著拿掉一個篩選條件。'));return;}
 const grouped=new Map(), dayFiltered=!!(f.dateFrom||f.dateTo||f.q);
 out.forEach(r=>{
   if(!grouped.has(r.model))grouped.set(r.model,new Map());
   const months=grouped.get(r.model), period=taipeiInput(r.eventAt).slice(0,7);
   if(!months.has(period))months.set(period,[]);
   months.get(period).push(r);
 });
 const prefix=(showArchived?'archived':'active')+(dayFiltered?':filtered':'');
 for(const [mi,[name,months]] of [...grouped].entries()){
   const count=[...months.values()].reduce((n,v)=>n+v.length,0);
   const modelGroup=fold(JSON.stringify([prefix,name]),name+' · '+count+' 筆','log-model',dayFiltered||mi===0);
   for(const [yi,[period,records]] of [...months].entries()){
     const [year,month]=period.split('-');
     const dateGroup=fold(JSON.stringify([prefix,name,period]),year+'年'+month+'月 · '+records.length+' 筆','log-month',dayFiltered||yi===0);
     for(const r of records)dateGroup.append(eventCard(r));
     modelGroup.append(dateGroup);
   }
   get('list').append(modelGroup);
 }
}
function eventCard(r){

   const art=el('article');art.className='event'+(r.archived?' archived':'');
   const meta=el('div');meta.className='meta';
   const left=el('strong',r.model+' · '+r.machine+' · Chamber '+r.chamber+' · '+r.type+' · '+r.shift);
   const right=el('span',r.status);right.className='badge state';right.dataset.state=r.status;meta.append(left,right);
   const time=el('time','事件 '+format(r.eventAt));time.dateTime=r.eventAt;
   const logged=el('time','登錄 '+format(r.created)+' · '+r.actor);logged.dateTime=r.created;
   const times=el('p');times.className='event-times';times.append(time,logged);
   art.append(meta,times);
   for(const [label,entries,tag] of [['動作',r.actions,'ol'],['料號／耗材名稱',partItemsOf(r).map(x=>[x.number,x.name].filter(Boolean).join(' · ')),'ul']]){
     if(!entries.length)continue;
     const items=el(tag);items.className='timeline-items';
     entries.forEach(value=>items.append(el('li',value)));art.append(el('strong',label),items);
   }
   const controls=el('div');controls.className='row-controls';
   if(!r.archived&&!isViewer()){const edit=el('button','編輯');edit.type='button';edit.className='quiet';edit.dataset.recordWrite='';edit.disabled=readbackNeeded;edit.onclick=()=>finishEditing(r);controls.append(edit);}
   const archive=el('button',r.archived?'還原':'刪除');archive.type='button';archive.className='quiet';
   archive.dataset.recordWrite='';archive.disabled=readbackNeeded;
   archive.onclick=async()=>{
     if(online&&recordMutationBlocked())return;
     const kind=r.archived?'restore':'archive';
     if(kind==='archive'&&!window.confirm('將這筆移到「已刪除」？之後可以還原。'))return;
     archive.disabled=true;
     const done=()=>toast(kind==='archive'?'已移到「已刪除」':'已還原');
     try{
       if(online)await saveSharedRecord(recordPath(r,kind),{expectedRevision:r.revisions.length},done);
       else{reviseLocal(r,kind,{});done();}
     }catch(err){toast(err.message);}finally{archive.disabled=readbackNeeded;}
   };
   if(!isViewer()&&(!shared||!r.archived||identity?.role==='owner'))controls.append(archive);
   if(r.archived&&(shared&&identity?.role==='owner'||!shared&&!online)){
     const purge=el('button','永久刪除');purge.type='button';purge.className='quiet';purge.dataset.recordWrite='';purge.disabled=readbackNeeded;
     purge.onclick=async()=>{
       if(online&&recordMutationBlocked())return;
       if(!window.confirm('永久刪除這筆紀錄及所有交接與修訂內容？')||!window.confirm('確認永久刪除，這筆紀錄將無法還原？'))return;
       purge.disabled=true;
       const done=()=>toast('已永久刪除，無法還原。');
       try{
        if(online)await saveSharedRecord(recordPath(r,'purge'),{expectedRevision:r.revisions.length,confirmPermanent:true},done);
        else {rows=rows.filter(x=>x.id!==r.id);sync();render();done();}
       }catch(err){toast(err.message);}finally{purge.disabled=readbackNeeded;}
     };
     controls.append(purge);
   }
   art.append(controls);
   if(r.revisions.length){
     const details=el('details');details.append(el('summary','變更紀錄'));
     const changes=el('ol');changes.className='updates';
     r.revisions.forEach(v=>{
       const li=el('li',format(v.at)+' · '+v.actor+' · '+({edit:'編輯',archive:'刪除',restore:'還原'}[v.kind]));
       if(v.previous)li.append(el('p','更正前：'+v.previous.model+' / '+v.previous.machine+' / Chamber '+v.previous.chamber+' / '+v.previous.type+' / '+v.previous.shift+' / 事件 '+format(v.previous.eventAt??r.created)+'；動作：'+v.previous.actions.join('、')+'；料號：'+(partItemsOf(v.previous).map(x=>[x.number,x.name].filter(Boolean).join(' · ')).join('、')||'無')));
       changes.append(li);
     });
     details.append(changes);art.append(details);
   }
   const list=el('ol');list.className='updates';
   r.updates.forEach(v=>list.append(el('li',format(v.at)+' · '+v.actor+' · '+v.status+'：'+v.note)));
   if(r.updates.length)art.append(list);
   if(r.archived||isViewer())return art;
   const details=el('details');details.append(el('summary','補驗證／交接'));
   const form=el('form');const status=selection('status','結果',statuses);status.select.value=r.status;
   const submit=el('button','加到紀錄');submit.className='primary';
   form.append(status.wrapper,input('note','補充內容',600),submit);
   const priorDraft=handoffDrafts.get(r.id);
   if(priorDraft){
     status.select.value=priorDraft.status;
     form.elements.note.value=priorDraft.note;
     details.open=true;
   }
   form.addEventListener('input',()=>{
     if(handoffDrafts.has(r.id))handoffDrafts.set(r.id,Object.fromEntries(new FormData(form)));
   });
   submit.dataset.recordWrite='';submit.disabled=readbackNeeded;
   form.addEventListener('submit',async e=>{
     e.preventDefault();if(online&&recordMutationBlocked())return;submit.disabled=true;const data=Object.fromEntries(new FormData(form));
     try{
       const done=()=>{handoffDrafts.delete(r.id);form.reset();toast('已補上，原紀錄保留');};
       if(online)await saveSharedRecord(recordPath(r,'updates'),data,done,()=>handoffDrafts.set(r.id,data));
       else{const u=followup(data,new Date().toISOString(),'本機示範');r.updates.push(u);r.status=u.status;sync();render();done();}
     }catch(err){toast(err.message);}finally{submit.disabled=readbackNeeded;}
   });
   details.append(form);art.append(details);return art;
}
get('keywords').addEventListener('input',render);
for(const id of ['date-mode','date-single','date-from','date-to'])get(id).addEventListener('change',render);
get('archived').onclick=()=>{showArchived=!showArchived;render();};
get('clear').onclick=()=>{Object.values(filters).forEach(field=>field.value='');get('keywords').value='';get('date-mode').value='single';for(const id of ['date-single','date-from','date-to'])get(id).value='';model='';showArchived=false;groupState.clear();void pagedViewer?.clearFacetFilters();render();};
const recordPath=(row,kind)=>'/api/records/'+encodeURIComponent(row.id)+'/'+kind;
function reviseLocal(r,kind,data){
 applyChange(r,change(kind,{...data,expectedRevision:r.revisions.length},r,new Date().toISOString(),'本機示範'));sync();render();
}
get('entry').addEventListener('submit',async e=>{
 e.preventDefault();if(online&&recordMutationBlocked())return;const form=e.currentTarget, button=get('save-entry');button.disabled=true;
 const fields=new FormData(form);const data={...Object.fromEntries(fields),actions:fields.getAll('actions'),parts:fields.getAll('parts'),eventAt:fields.get('eventDate')+'T'+fields.get('eventClock')};
 const names=fields.getAll('partName');data.partItems=data.parts.map((number,i)=>({number,name:names[i]??''}));delete data.partName;
 delete data.eventDate;delete data.eventClock;
 if(data.chamber===newChamberOption){
    const typed=(data.newChamber??'').trim();
    if(!typed||typed===newChamberOption){button.disabled=false;toast('請輸入 Chamber 名稱');return;}
    data.chamber=[...chambers,...rows.map(r=>r.chamber)].find(v=>v.toLowerCase()===typed.toLowerCase())??typed;
 }
 delete data.newChamber;
 const edit=editing;
 if(pagedViewer&&pagedEdit){
  try{
   const saved=await pagedEdit(data);
   if(saved){pagedEdit=null;finishEditing();get('new').hidden=true;}
  }finally{button.disabled=false;}
  return;
 }
 const done=()=>{
   form.reset();finishEditing();get('new').hidden=true;get('clear').click();chamberEntry.value=data.chamber;showChamberName();chamberInput.value='';model=data.model.trim();filters.machine.value=data.machine.trim();render();location.hash='history';
   toast(edit?'更正已儲存，可查舊版':'已儲存，列為待驗證');
 };
 try{
   if(online)await saveSharedRecord(edit?recordPath(edit,'edit'):'/api/records',
     edit?{...data,expectedRevision:edit.revisions.length}:data,done);
   else{
      if(edit)reviseLocal(edit,'edit',data);
      else{rows.push(record(data,globalThis.crypto?.randomUUID?.()||String(Date.now())+'-'+Math.random(),new Date().toISOString(),'本機示範'));sync();}
      done();
   }
 }catch(err){toast(err.message);}finally{button.disabled=readbackNeeded;}
});
function manageInvites(){
 const panel=el('details');panel.className='panel invite-manager';panel.append(el('summary','管理邀請連結'));
 const form=el('form'),submit=el('button','產生邀請連結'),items=el('ul'),output=el('section');
 submit.className='primary';
 const role=selection('role','權限',['editor','viewer']);
 role.select.options[0].text='可填寫';role.select.options[1].text='唯讀';
 const days=selection('days','有效時間',['7','30','90','unlimited']);
 for(const option of days.select.options)option.text=option.value==='unlimited'?'不限期（可手動停用）':option.value+' 天';
 days.select.value='30';
 form.append(input('label','對象或用途',80),role.wrapper,days.wrapper,submit);
 const load=async()=>{
   const rows=await req('/api/invites');
   items.replaceChildren(...rows.map(r=>{
     const expired=r.expires_at!==null&&Date.parse(r.expires_at)<=Date.now();
     const li=el('li',r.label+' · '+(r.role==='viewer'?'唯讀':'可填寫')+' · '+(r.revoked_at?'已停用':expired?'已過期':r.expires_at===null?'不限期':'到期 '+format(r.expires_at)));
     if(!r.revoked_at&&!expired){
       const stop=el('button','停用');stop.className='quiet';stop.onclick=async()=>{
         if(!window.confirm('停用後，這條連結已開啟的瀏覽器也會失去權限。確定停用？'))return;
         stop.disabled=true;
         try{await req('/api/invites/'+encodeURIComponent(r.id)+'/revoke',{});await load();toast('邀請已停用');}
         catch(e){toast(e.message);}finally{stop.disabled=false;}
       };
       li.append(' ',stop);
     }
     return li;
   }));
 };
 panel.addEventListener('toggle',()=>{if(panel.open)load().catch(e=>toast(e.message));});
 form.addEventListener('submit',async e=>{
   e.preventDefault();submit.disabled=true;const data=Object.fromEntries(new FormData(form));if(data.days!=='unlimited')data.days=Number(data.days);
   try{
     const result=await req('/api/invites',data);
     const w=input('invite-result','只顯示這次，請複製後傳給對方',2048,false);const field=w.querySelector('input');
     field.value=result.link;field.readOnly=true;
     const copy=el('button','複製');copy.className='primary';
     copy.onclick=async()=>{try{await navigator.clipboard.writeText(field.value);toast('已複製邀請連結');}catch{field.select();toast('請手動複製選取的連結');}};
     output.replaceChildren(w,copy);form.reset();days.select.value='30';await load();
   }catch(e){toast(e.message);}finally{submit.disabled=false;}
 });
 panel.append(el('p','不限期連結仍可單獨停用；瀏覽器登入最多保留 7 天，到期後可重新開啟原連結。'),form,output,items);
 document.querySelector('main').append(panel);
}
let enteringShared=false;
async function enterShared(pastedToken=null){
 if(enteringShared)return;
 const main=document.querySelector('main'), gate=document.querySelector('.gate'), paste=get('invite-paste');
 const fragmentToken=new URLSearchParams(location.hash.slice(1)).get('invite');
 const token=pastedToken??fragmentToken;
 if(fragmentToken!==null)history.replaceState(null,'',location.pathname+location.search);
 enteringShared=true;
 let redeemed=false;
 try{
   if(token!==null){
     try{await req('/api/redeem',{token});redeemed=true;}
     catch(error){
       // A rejected old shortcut must not mask an independently valid session.
       // Only the explicit unavailable-invite response may proceed to /session.
       if(error.status!==401||error.message!=='邀請連結不存在、已停用或過期')throw error;
     }
   }
   identity=await req('/api/session');
   online=true;await reload();
   gate.hidden=true;main.hidden=false;
   const badge=get('mode');badge.textContent=identity.role==='viewer'?'唯讀連結':'共用紀錄';
   const end=el('button','離開共用');end.className='quiet';end.onclick=async()=>{
      try{await req('/api/logout',{});location.replace(location.pathname+location.search);}
      catch(e){toast(e.message);}
   };
   document.querySelector('.header-tools').append(end);
   attachRecordListRefresh();
   for(const link of document.querySelectorAll('[data-start]'))link.hidden=isViewer();
   if(isViewer())get('new').hidden=true;
   if(identity.role==='owner')manageInvites();
 }catch(e){
   get('gate-help').hidden=e.status!==401;
   if(paste)paste.hidden=e.status!==401;
   const ownerPanel=get('owner-password-panel');
   if(ownerPanel){
     ownerPanel.hidden=true;
     if(e.status===401)req('/api/owner-login').then(status=>{
       if(!gate.hidden&&status?.enabled===true)ownerPanel.hidden=false;
     }).catch(()=>{}); // An unavailable status check never hides invite access.
   }
   get('gate-message').textContent=e.status!==401?'共用服務暫時無法使用，請稍候再試。':
      redeemed?'連結已確認，但這個瀏覽器沒有保留登入。請在 Safari 的一般分頁開啟後再貼一次。':
      token?'邀請連結已過期或停用，請向管理者索取新連結。':'請從管理者給你的邀請連結進入，不用建立帳號。';
 }finally{
   enteringShared=false;
 }
}
if(shared){
 const paste=get('invite-paste'), address=get('invite-address');
 paste?.addEventListener('submit',async e=>{
   e.preventDefault();
   if(enteringShared)return;
   const token=inviteTokenFromPastedLink(address.value,location.origin);
   if(!token){
     get('gate-message').textContent='請複製完整的機台日誌管理或邀請連結，再貼到這裡。';
     return;
   }
   const submit=paste.querySelector('button');
   address.value='';
   submit.disabled=true;
   try{await enterShared(token);}finally{submit.disabled=false;}
 });
 const ownerForm=get('owner-password-form'), password=get('owner-password');
 ownerForm?.addEventListener('submit',async e=>{
   e.preventDefault();if(enteringShared)return;
   const value=password.value, submit=ownerForm.querySelector('button');
   password.value='';submit.disabled=true;enteringShared=true;
   try{await req('/api/owner-login',{password:value});enteringShared=false;await enterShared();}
   catch(error){get('gate-message').textContent=error.status===401||error.status===404?error.message:'管理者登入暫時無法使用，請稍候再試。';}
   finally{enteringShared=false;submit.disabled=false;}
 });
 enterShared();
 // Reopening the original URL in an expired tab can be fragment-only navigation.
 window.addEventListener('hashchange',()=>{
   if(!new URLSearchParams(location.hash.slice(1)).has('invite'))return;
   if(document.querySelector('.gate').hidden)location.reload();
   else enterShared();
 });
}
else render();
if(!shared&&location.protocol!=='file:'&&!globalThis.STANDALONE_LOGBOOK){
 req('/api/records').then(data=>{
   online=true;rows=data.map(canonical);get('mode').textContent='共用示範';get('notice').textContent='連線至共用示範服務。僅限假資料，正式環境須設定登入和存取權限。';attachRecordListRefresh();render();
 }).catch(()=>{});
}
