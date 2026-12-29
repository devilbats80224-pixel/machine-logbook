import {mountContractSummaryView} from './summary-contract.mjs';
import {bindRecordLifecycle,readRecordLifecycleState} from './bounded-record-lifecycle.mjs';
import {bindEditorSubmission} from './bound-editor.mjs';
import {statuses,partItemsOf} from './core.mjs';

const capabilities={protectedSummaries:true,collectionEpoch:true,protectedDetail:true,
 protectedHistory:true,pagedFacets:true,sameOriginRecordWrites:true,draftReconciliation:true};
export function viewerRequest(req,path,{method='GET',body,signal}={}){
 const boundedPost=method==='POST'&&/^\/api\/shared\/record-(?:summaries|facets)$/u.test(path);
 const boundedGet=method==='GET'&&/^\/api\/shared\/records\/[a-f0-9-]{36}(?:\/history)?(?:\?[^#]*)?$/u.test(path);
 if(!boundedPost&&!boundedGet)throw Error('分頁只允許已核准的讀取路徑');
 return req(path.replace(/^\/api\/shared\//u,'/api/'),boundedPost?body:undefined,{signal});
}
export function mountPagedViewer({get,req,readFilters,setModel,role='viewer',
 onEdit=()=>{},notify=()=>{},confirm=message=>window.confirm(message),mount=mountContractSummaryView}){
 const writing=['owner','editor'].includes(role);
 const request=(path,options)=>{
  const {method,body,signal}=options??{};
  if(writing&&method==='POST'&&/^\/api\/shared\/records\/[a-f0-9-]{36}\/(archive|restore|purge|edit|updates)$/u.test(path)){
   if(role!=='owner'&&/\/(restore|purge)$/u.test(path))throw Error('只有管理者可還原紀錄');
   return req(path.replace(/^\/api\/shared\//u,'/api/'),body,{signal});
  }
  return viewerRequest(req,path,options);
 };
 const root=get('list'),doc=root.ownerDocument,make=(tag,text)=>{
  const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;
 };
 const tabs=get('model-tabs'),count=get('count'),detail=make('section'),info=make('p'),trail=make('div'),
 actions=make('div'),notice=make('p');
 notice.setAttribute('role','status');
 const historyButtons=['handoff','revision'].map(lane=>{
  const b=make('button',lane==='handoff'?'讀取下一段交接':'讀取下一段修訂');b.type='button';b.hidden=true;
  b.onclick=()=>view.readHistory(lane);return b;
 });
 detail.className='panel paged-record-detail';detail.hidden=true;detail.tabIndex=-1;
 detail.append(info,...historyButtons,trail,actions,notice);root.before(detail);
 let change,view,archive=readFilters().archive===true,current=null,pending=null,busy=false,accessLocked=false;
 const button=(text,onClick)=>{
  const b=make('button',text);b.type='button';b.onclick=onClick;return b;
 };
 const staleSelection=()=>{current=null;};
 const mayWrite=()=>!busy&&!pending;
 const confirmReview=()=>confirm('你已核對這筆紀錄？捨棄草稿後不會重送。');
 const messages={unknown:'沒有收到儲存結果。請先核對，系統不會重送。',conflict:'這筆紀錄已變動。草稿保留，請先核對。'};
 const appendRecovery=()=>{
  if(!pending||!writing)return;
  const before=pending;
  actions.append(button('核對這筆紀錄',async()=>{
   if(pending!==before)return;
   const checked=before.lifecycle?await readRecordLifecycleState({witness:before.record,request,allowMissing:before.purge===true}):await view.readBeforeRetry();
   if(!checked||pending!==before){notice.textContent='目前無法核對，仍未重送。';return;}
   const state=checked.archived?'已刪除':'一般紀錄',revision=checked.revision??checked.expectedRevision;
   notice.textContent=checked.missing?'目前已找不到這筆紀錄；不會重新送出。':'目前是'+state+'，修訂 '+revision+'。這不等於上次操作已完成。';
   actions.append(button('已核對，捨棄本次草稿',()=>{
    if(pending!==before||!confirmReview())return;
    if(!before.lifecycle&&!view.discardAfterReview({confirmed:true}))return;
    pending=null;staleSelection();onEdit(null);actions.replaceChildren();notice.textContent='已解除鎖定，沒有重送。';change?.();
   }));
  }));
 };
 const forSelection=(selection,kind,submit)=>{
  const record=selection.record;
  return async values=>{
   if(!mayWrite()||current!==selection)return false;
   busy=true;
   try{
    const saved=await submit(values);
    if(saved){
     pending=null;notify(kind==='edit'?'更正已儲存':'已補上交接');await change?.();void refreshFacets();await view.openRecord(record.id,'read');
    }
    return saved;
   }finally{busy=false;}
  };
 };
 // Facet requests are separately bounded by the existing protected server
 // cursor protocol. Begin with server values only; no demo catalog in shared mode.
 const facetState=new Map(),modelNames=new Set(),active=()=>readFilters().model;
 const chambers=get('filters').querySelector('select[name="chamber"]');
 const filterControls=new Map();
 const drawTabs=()=>{
  if(accessLocked){tabs.replaceChildren();return;}
  const names=['',...modelNames];
  tabs.replaceChildren(...names.map(model=>{
   const b=make('button',model||'全部機型');b.type='button';b.className='chip';
   b.setAttribute('aria-pressed',String(active()===model));b.onclick=()=>setModel(model);return b;
  }));
  if(active()&&!modelNames.has(active()))tabs.append(make('small','目前篩選：'+active()));
  get('model-suggestions')?.replaceChildren(...[...modelNames].map(x=>{const o=make('option');o.value=x;return o;}));
 };
 function drawChambers(items){
  const selected=chambers.value;
  chambers.replaceChildren(...['',...items].map(x=>{const o=make('option',x||'全部');o.value=x;return o;}));
  // A current user filter remains visible even if its option is outside a
  // bounded prefix or the new archive facet; it is not presented as a new result.
  if(selected&&!items.includes(selected)){const o=make('option','已選：'+selected);o.value=selected;chambers.append(o);}
  chambers.value=selected;
 }
 function drawFacetControl(facet){
  const control=filterControls.get(facet),state=facetState.get(facet);
  if(!control||!state)return;
  control.box.hidden=!(state.more||state.prefix||state.phase==='retry'||state.phase==='stale');
  control.note.textContent=state.phase==='retry'||state.phase==='stale'?'選項暫時無法更新，可按重新讀取或輸入開頭。':state.more?'顯示部分選項，可輸入開頭縮小範圍。':'';
 }
 function createFacetControl(facet,caption){
  const box=make('label',caption),input=make('input'),note=make('small');
  box.hidden=true;input.type='search';input.maxLength=facet==='model'?60:48;input.placeholder='輸入開頭';
  box.append(input,note);filterControls.set(facet,{box,input,note,timer:null});
  // Replace the old prefix immediately, then debounce only the new request.
  input.oninput=()=>{
   const c=filterControls.get(facet);clearTimeout(c.timer);
   const state=newFacetState(facet,input.value.trim());
   c.timer=setTimeout(()=>{if(facetState.get(facet)===state)void loadFacet(facet,state);},250);
  };
  return box;
 }
 const modelLookup=createFacetControl('model','搜尋機型選項'),chamberLookup=createFacetControl('chamber','搜尋 Chamber 選項');
 tabs.after(modelLookup);get('filters').append(chamberLookup);
 function newFacetState(facet,prefix=''){
  view?.cancelFacet({scope:'filter',facet});
  const state={archive:readFilters().archive===true,prefix,phase:'loading',more:false,generation:{}};
  facetState.set(facet,state);
  if(facet==='model'){modelNames.clear();drawTabs();}else drawChambers([]);
  return state;
 }
 async function loadFacet(facet,state){
  // At most three existing 40-row pages per series. Larger lists remain
  // searchable through the same protected prefix endpoint, never a full scan.
  for(let page=0;page<3;page++){
   if(facetState.get(facet)!==state||(readFilters().archive===true)!==state.archive)return;
   const ok=await view.readFacet({scope:'filter',facet,archive:state.archive,prefix:state.prefix,more:page>0,generation:state.generation});
   if(!ok||facetState.get(facet)!==state||!state.more)return;
  }
 }
 function refreshFacets(){
  if(accessLocked)return Promise.resolve([]);
  const jobs=['model','chamber'].map(facet=>{
   const control=filterControls.get(facet);clearTimeout(control.timer);control.input.value='';
   const state=newFacetState(facet);return loadFacet(facet,state);
  });
  return Promise.all(jobs);
 }
 drawTabs();drawChambers([]);count.textContent=writing?'可編輯紀錄':'唯讀紀錄';
 view=mount({root,controls:{read:readFilters,onChange:fn=>{change=fn;}},
  capabilities,role,request,
  showRecord:value=>{
   current=value;detail.hidden=!value&&!pending;actions.replaceChildren();
   info.textContent=value?[value.record.machine,...value.record.actions,...partItemsOf(value.record).map(x=>[x.number,x.name].filter(Boolean).join(' · '))].join(' · '):'';
   historyButtons.forEach((b,i)=>{b.hidden=!value?.record.historyLinks?.[i===0?'handoff':'revision'];});
   if(value?.kind!=='edit'&&!pending)onEdit(null);
   if(value&&value.kind!=='edit')detail.scrollIntoView?.({block:'nearest'});
   if(pending){appendRecovery();return;}
   if(!value||!writing)return;
   const record=value.record;
   const lifecycle=bindRecordLifecycle({record,role,request,
    isCurrent:v=>mayWrite()&&current===value&&v.id===record.id&&v.revision===record.expectedRevision});
   if(lifecycle)actions.append(button(record.archived?'還原':'刪除',async()=>{
    if(!mayWrite()||current!==value||!confirm(record.archived?'確定還原這筆紀錄？':'將這筆移到「已刪除」？之後可以還原。'))return;
    const write=lifecycle({confirmed:true});busy=true;
    try{
     const outcome=await write;
     if(outcome==='saved'){notify(record.archived?'已還原':'已移到「已刪除」');await change?.();void refreshFacets();return;}
     if(outcome==='unknown'||outcome==='conflict'){
      pending={lifecycle:true,record};notice.textContent=messages[outcome];appendRecovery();
     }else if(outcome==='locked'){staleSelection();actions.replaceChildren();onEdit(null);notice.textContent='這個連結已沒有編輯權限。';}
     else if(outcome==='rejected')notice.textContent='本次未儲存。';
    }finally{busy=false;}
   }));
   const purge=bindRecordLifecycle({record,role,request,action:'purge',
    isCurrent:v=>mayWrite()&&current===value&&v.id===record.id&&v.revision===record.expectedRevision});
   if(purge)actions.append(button('永久刪除',async()=>{
    if(!mayWrite()||current!==value||!confirm('永久刪除這筆紀錄及所有交接與修訂內容？')||
     !confirm('確認永久刪除，這筆紀錄將無法還原？'))return;
    const write=purge({confirmed:true,permanentConfirmed:true});busy=true;
    try{
     const outcome=await write;
     if(outcome==='saved'){staleSelection();detail.hidden=true;actions.replaceChildren();info.textContent='';trail.replaceChildren();notify('已永久刪除，無法還原。');await change?.();void refreshFacets();return;}
     if(outcome==='unknown'||outcome==='conflict'){pending={lifecycle:true,record,purge:true};notice.textContent=messages[outcome];appendRecovery();}
     else if(outcome==='locked'){staleSelection();actions.replaceChildren();onEdit(null);notice.textContent='這個連結已沒有編輯權限。';}
     else if(outcome==='rejected')notice.textContent='本次未儲存。';
    }finally{busy=false;}
   }));
   const submit=bindEditorSubmission(view,value);
   if(value.kind==='edit'&&submit)onEdit(record,forSelection(value,'edit',submit),value.draft);
   if(value.kind==='handoff'&&submit){
    const form=make('form'),label=make('label','結果'),status=make('select'),noteLabel=make('label','補充內容'),note=make('input'),save=make('button','加到紀錄');
    for(const v of statuses){
     const o=make('option',v);o.value=v;status.append(o);
    }
    status.value=value.draft?.status??record.status;note.value=value.draft?.note??'';
    note.required=true;note.maxLength=600;label.append(status);noteLabel.append(note);form.append(label,noteLabel,save);actions.append(form);
    form.onsubmit=async e=>{e.preventDefault();await forSelection(value,'handoff',submit)({status:status.value,note:note.value});};
   }
  },
  showWrite:value=>{
   if(value.phase==='conflict'||value.phase==='unknown'){
    pending={lifecycle:false};notice.textContent=messages[value.phase];appendRecovery();
   }else if(value.phase==='rejected')notice.textContent='本次未儲存，草稿仍保留。';
  },
  showHistory:data=>{
   trail.replaceChildren(...data.items.map(({entry})=>make('p',entry.note??entry.previous?.actions?.join('、')??entry.kind??'')));
   if(data.phase==='locked'){accessLocked=true;tabs.replaceChildren();modelNames.clear();count.textContent='這個連結已沒有權限';pending=null;current=null;detail.hidden=true;actions.replaceChildren();onEdit(null);}
   if(data.phase==='stale')trail.append(make('p','歷史已更新，請重新開啟這筆紀錄。'));
   if(data.lane&&!data.more)historyButtons[data.lane==='handoff'?0:1].hidden=true;
  },
  showFacets:data=>{
   if(!data.facet){if(data.phase==='locked'){facetState.clear();modelNames.clear();chambers.value='';drawChambers([]);get('model-suggestions')?.replaceChildren();for(const c of filterControls.values()){clearTimeout(c.timer);c.box.hidden=true;c.input.value='';}}return;}
   const state=facetState.get(data.facet);
   if(!state||data.generation!==state.generation||data.criteria?.archive!==state.archive||data.criteria?.prefix!==state.prefix||state.archive!==(readFilters().archive===true))return;
   state.more=data.more===true;state.phase=data.phase;
   if(data.phase==='ready'){
    if(data.facet==='model'){modelNames.clear();data.items.forEach(x=>modelNames.add(x));drawTabs();}
    if(data.facet==='chamber')drawChambers(data.items);
   }
   drawFacetControl(data.facet);
  }});
 const facetsReady=refreshFacets();
 return {ready:view.ready,facetsReady,canMutate:()=>!accessLocked&&mayWrite(),clearFacetFilters:()=>{archive=readFilters().archive===true;return refreshFacets();},refreshFilters:()=>{
  if(accessLocked)return;
  const next=readFilters().archive===true;
  if(next!==archive){archive=next;void refreshFacets();}
  drawTabs();return change?.();
 }, restart:()=>{void refreshFacets();return change?.();}};

}
