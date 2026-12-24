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
export function mountPagedViewer({get,req,readFilters,modelChoices,setModel,role='viewer',
 onEdit=()=>{},notify=()=>{},confirm=message=>window.confirm(message),mount=mountContractSummaryView}){
 const writing=['owner','editor'].includes(role);
 const request=(path,options)=>{
  const {method,body,signal}=options??{};
  if(writing&&method==='POST'&&/^\/api\/shared\/records\/[a-f0-9-]{36}\/(archive|restore|edit|updates)$/u.test(path)){
   if(role!=='owner'&&path.endsWith('/restore'))throw Error('只有管理者可還原紀錄');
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
 detail.append(info,...historyButtons,trail,actions,notice);root.before(detail);
 let change,view,archive=readFilters().archive===true,current=null,pending=null,busy=false;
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
   const checked=before.lifecycle?await readRecordLifecycleState({witness:before.record,request}):await view.readBeforeRetry();
   if(!checked||pending!==before){notice.textContent='目前無法核對，仍未重送。';return;}
   const state=checked.archived?'已刪除':'一般紀錄',revision=checked.revision??checked.expectedRevision;
   notice.textContent='目前是'+state+'，修訂 '+revision+'。這不等於上次操作已完成。';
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
     pending=null;notify(kind==='edit'?'更正已儲存':'已補上交接');await change?.();await view.openRecord(record.id,'read');
    }
    return saved;
   }finally{busy=false;}
  };
 };
 const facetState=new Map();
 const modelNames=new Set(modelChoices),active=()=>readFilters().model;
 const drawTabs=()=>tabs.replaceChildren(...['',...modelNames].map(model=>{
  const b=make('button',model||'全部機型');b.type='button';b.className='chip';
  b.setAttribute('aria-pressed',String(active()===model));b.onclick=()=>setModel(model);return b;
 }));
 drawTabs(); count.textContent='唯讀紀錄';
 view=mount({root,controls:{read:readFilters,onChange:fn=>{change=fn;}},
  capabilities,role,request,
  showRecord:value=>{
   current=value;actions.replaceChildren();
   info.textContent=value?[value.record.machine,...value.record.actions,...partItemsOf(value.record).map(x=>[x.number,x.name].filter(Boolean).join(' · '))].join(' · '):'';
   historyButtons.forEach((b,i)=>{b.hidden=!value?.record.historyLinks?.[i===0?'handoff':'revision'];});
   if(value?.kind!=='edit'&&!pending)onEdit(null);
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
     if(outcome==='saved'){notify(record.archived?'已還原':'已移到「已刪除」');await change?.();return;}
     if(outcome==='unknown'||outcome==='conflict'){
      pending={lifecycle:true,record};notice.textContent=messages[outcome];appendRecovery();
     }else if(outcome==='locked'){staleSelection();actions.replaceChildren();onEdit(null);notice.textContent='這個連結已沒有編輯權限。';}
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
   if(data.phase==='locked'){tabs.replaceChildren();modelNames.clear();count.textContent='這個連結已沒有權限';pending=null;current=null;actions.replaceChildren();onEdit(null);}
   if(data.phase==='stale')trail.append(make('p','歷史已更新，請重新開啟這筆紀錄。'));
   if(data.lane&&!data.more)historyButtons[data.lane==='handoff'?0:1].hidden=true;
  },
  showFacets:data=>{
   if(!data.facet)return;
   facetState.set(data.facet,{more:data.more===true,archive:data.criteria?.archive===true});
   if(data.phase!=='ready')return;
   if(data.facet==='model'){data.items.forEach(x=>modelNames.add(x));drawTabs();}
   if(data.facet==='chamber'){
    const chamber=get('filters').querySelector('select[name="chamber"]');
    const current=chamber.value;chamber.replaceChildren(...['',...data.items].map(x=>{
      const o=make('option',x||'全部');o.value=x;return o;
    }));chamber.value=current;
   }
  }});
 const facets=[
  {scope:'filter',facet:'model'},
  {scope:'filter',facet:'chamber'},
 ];
 const facetControls=facets.map(f=>{
  const b=make('button',f.facet==='model'?'讀取更多機型':'讀取更多 Chamber');
  b.type='button';b.onclick=()=>{
   const current=readFilters().archive===true,state=facetState.get(f.facet);
   return view.readFacet({...f,archive:current,more:state?.archive===current&&state.more===true});
  };return b;
 });
 tabs.after(...facetControls);
 return {ready:view.ready,canMutate:mayWrite,refreshFilters:()=>{
  const next=readFilters().archive===true;
  if(next!==archive){archive=next;facetState.clear();}
  drawTabs();return change?.();
 }, restart:()=>change?.()};
}
