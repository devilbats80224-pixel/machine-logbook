import {mountContractSummaryView} from '/prototype/summary-contract.mjs';
import {mountBoundEditReadback} from '/prototype/bound-editor.mjs';
const editorReadbackFixture=!!document.querySelector('meta[name="logbook-paged-editor"][content="fixture-only"]');
const get=id=>document.getElementById(id);
const cap={protectedSummaries:true,collectionEpoch:true,protectedDetail:true,protectedHistory:true,
 pagedFacets:true,sameOriginRecordWrites:true,draftReconciliation:true};
async function request(path,{method='GET',body,signal}={}){
 if(!path.startsWith('/api/shared/'))throw Error('invalid fixture path');
 const res=await fetch(path,{method,signal,cache:'no-store',credentials:'same-origin',
   ...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const value=await res.json();
 if(!res.ok)throw Object.assign(Error(value.error),{status:res.status,code:value.code});
 return value;
}
const filter=get('filters'),editor=get('editor'),entry=get('entry'),draft=get('draft-input');
let change,view,active,latest,interaction=0;
const values=()=>Object.fromEntries(new FormData(filter));
function actions(value){return value.split('、').map(x=>x.trim()).filter(Boolean);}
function editBody(record,text){
 const {model,machine,chamber,type,shift,eventAt,parts}=record;
 return {model,machine,chamber,type,shift,eventAt,parts,actions:actions(text)};
}
function showRecord(value){
 const detail=get('detail'),write=get('write');
 if(!value){detail.textContent='';get('read-revisions').hidden=true;get('read-handoffs').hidden=true;return;}
 const {kind,record}=value;
 get('read-revisions').hidden=!record.historyLinks.revision;
 get('read-handoffs').hidden=!record.historyLinks.handoff;
 detail.textContent=record.machine+'：'+record.actions.join('、');
 if(kind==='read')return;
 interaction++;
 active={kind,record};latest=null;
 get('draft-label').textContent=kind==='handoff'?'交接草稿':'修改草稿';
 draft.value=kind==='handoff'?(value.draft?.note??''):(value.draft?.actions??record.actions).join('、');
 editor.hidden=false;write.textContent='';
}
function showWrite(v){
 get('write').textContent={saved:'已儲存',unknown:'未收到儲存結果，草稿仍保留',conflict:'這筆已有較新紀錄，草稿仍保留',rejected:'本次未儲存，草稿仍保留'}[v.phase];
 get('reconcile').hidden=!['unknown','conflict'].includes(v.phase);
 get('retry').hidden=!v.checked;
 if(v.phase==='saved'){editor.hidden=true;latest=null;}
}
try{
 const {role}=await request('/api/shared/session');
 if(editorReadbackFixture){
  const descriptor=await request('/api/shared/record-view');
  if(role!=='editor'||descriptor?.contract!==1||descriptor.mode!=='paged'||Object.keys(descriptor).length!==2)
    throw Error('沒有開放編輯試用');
 }
 get('session').textContent=role==='viewer'?'唯讀':'可編輯';
 entry.hidden=role==='viewer';
 view=mountContractSummaryView({root:get('records'),controls:{read:values,onChange:fn=>{change=fn;}},
  capabilities:cap,role,request,showRecord,showWrite,
  showHistory:m=>{if(m.phase==='locked'){editor.hidden=true;entry.hidden=true;draft.value='';}
   get('history').textContent=m.phase==='stale'?'歷史有變動，請重新讀取分頁':
   m.items.map(i=>i.entry.note??i.entry.previous?.actions?.join('、')??i.entry.kind).join('｜');},
  showFacets:m=>{
   if(m.facet==='chamber'&&m.phase==='ready'){
    const field=filter.elements.chamber,current=field.value;
    field.replaceChildren(new Option('全部',''),...m.items.map(x=>new Option(x,x)));
    field.value=current;
   }
  }});
 await view.ready;
}catch{get('session').textContent='沒有讀取權限';}
filter.onsubmit=e=>{e.preventDefault();interaction++;return change?.();};
get('facet-load').onclick=()=>view?.readFacet({scope:'filter',facet:'chamber'});
get('read-revisions').onclick=()=>view?.readHistory('revision');
get('read-handoffs').onclick=()=>view?.readHistory('handoff');
entry.onsubmit=async e=>{
 e.preventDefault();if(!view||entry.hidden)return;
 const {model,machine,eventAt,action}=Object.fromEntries(new FormData(entry));
 try{
  await request('/api/shared/records',{method:'POST',body:{model,machine,eventAt,actions:[action],chamber:'新 Chamber',type:'保養',shift:'夜班',parts:[]}});
  entry.reset();get('entry-status').textContent='已新增合成紀錄';
  await change();
 }catch(e){get('entry-status').textContent=e.message;}
};
editor.onsubmit=async e=>{
 e.preventDefault();if(!active)return;
 const {kind,record}=active;
 const value=kind==='handoff'?{status:'待驗證',note:draft.value}:editBody(record,draft.value);
 if(editorReadbackFixture&&kind==='edit'){
  const generation=interaction;
  const submit=mountBoundEditReadback({view,selection:active,
    stillCurrent:()=>generation===interaction,refreshCurrent:()=>change?.()});
  const result=await submit?.(value);
  if(result?.saved)get('write').textContent=result.reopened?'已儲存，已重新讀取同一筆紀錄':'已儲存，這筆紀錄目前未顯示';
 }else if(view.setDraft(kind,value))await view.saveDraft(record.id,kind);
};
get('reconcile').onclick=async()=>{latest=await view.readBeforeRetry();};
get('retry').onclick=()=>{
 if(!latest||!active||!window.confirm('確認已核對新紀錄；解鎖不會直接送出。'))return;
 const reconciledEdit=active.kind==='edit'?editBody(latest,draft.value):undefined;
 if(view.approveRetry({confirmed:true,reconciledEdit})){
  active={...active,record:latest};get('retry').hidden=true;get('reconcile').hidden=true;
  get('write').textContent='草稿已解鎖，尚未重送';
 }
};
