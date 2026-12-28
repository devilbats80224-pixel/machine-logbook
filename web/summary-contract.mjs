import {createPagedLogbook} from './summary-ui.mjs';
import {mountSummaryView} from './summary-view.mjs';
const apiBase='/api/shared/';
const required=['protectedSummaries','collectionEpoch','protectedDetail','protectedHistory','pagedFacets','sameOriginRecordWrites','draftReconciliation'];
const stale=e=>e?.status===409&&e?.code==='SUMMARY_RESTART_REQUIRED';
const denied=e=>e?.status===401||e?.status===403;
const lanes=['handoff','revision'];
const roles=['owner','editor','viewer'];
const unknown=e=>!e?.status||e.status>=500;
const pageKey=kind=>kind==='handoff'?'updates':'edit';
const idOkay=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id);
const cursorOkay=x=>x===null||typeof x==='string'&&x.length>0;
const revisionOkay=x=>Number.isSafeInteger(x)&&x>=0;
const hasOwn=(o,k)=>Object.hasOwn(o,k);
const baseScope=v=>'archive='+(v?'1':'0');
function expectedHeader(value,summary){
 return value?.id===summary.id&&value.archived===summary.archived
   &&Array.isArray(value.actions)&&Array.isArray(value.parts)&&revisionOkay(value.expectedRevision)
   &&revisionOkay(value.handoffCount)&&lanes.every(l=>hasOwn(value.historyLinks??{},l)&&cursorOkay(value.historyLinks[l]))
   &&!hasOwn(value,'revisions')&&!hasOwn(value,'updates');
}
function validPage(page,next,valid){
 return Array.isArray(page?.items)&&page.items.every(valid)&&cursorOkay(page.nextCursor)
   &&(next===null||page.nextCursor!==next);
}
const cleanCopy=o=>structuredClone(o);

// Nonbundled opt-in contract. Caller supplies authenticated same-origin transport
// and the UI callbacks; this module never finds credentials or starts a network
// request merely by being imported.
export function createLogbookContract({
 capabilities,role,request,render,showRecord=()=>{},showHistory=()=>{},showFacets=()=>{},showWrite=()=>{}
}={}){
 if(!required.every(k=>capabilities?.[k]===true)||!roles.includes(role)||typeof request!=='function')return {enabled:false};
 const call=(path,method='GET',body,signal)=>request(apiBase+path,{method,...(body===undefined?{}:{body}),signal});
 const drafts=new Map(),facetState=new Map();
 let detail=null, detailKind=null, activeHistory=new Map(), locked=false, token=0, busy=false, pendingWrite=null;
 const writing=role==='owner'||role==='editor';
 function purge(){
  locked=true;token++;detail=null;detailKind=null;activeHistory.clear();for(const state of facetState.values())state.operation?.abort();facetState.clear();
  showRecord(null);showHistory({phase:'locked',items:[]});showFacets({phase:'locked',items:[]});
 }
 const detailPath=(id,archived)=>'records/'+id+'?'+baseScope(archived);
 const trigger=(record,kind)=>{
  token++;detail=record;detailKind=kind;activeHistory.clear();
  for(const lane of lanes)activeHistory.set(lane,{items:[],next:record.historyLinks[lane],phase:'ready'});
  showRecord({kind,record:cleanCopy(record),draft:getDraft(record.id,kind)});
 };
 const summaryUi=createPagedLogbook({
   capabilities:{protectedSummaries:true,collectionEpoch:true,protectedDetail:true,completeFacets:true},
   facets:{chambers:[]},role,render,onLocked:purge,
   api:{list:(q,{signal})=>call('record-summaries','POST',q,signal),
    detail:(id,summary)=>idOkay(id)?call(detailPath(id,summary.archived)):null},
   acceptDetail:expectedHeader,
   openDetail:r=>trigger(r,'read'),openEditor:r=>trigger(r,'edit'),openHandoff:r=>trigger(r,'handoff')
 });
 function clearDetail(){
  token++;detail=null;detailKind=null;activeHistory.clear();
  showRecord(null);showHistory({phase:'idle',items:[]});
 }
 const setFilters=q=>{
  if(locked)return;
  clearDetail();return summaryUi.setFilters(q);
 };
 const restart=()=>{
  if(locked)return;
  clearDetail();return summaryUi.restart();
 };
 function cancelFacet({scope,facet}={}){
  const key=scope+':'+facet,state=facetState.get(key);if(!state)return;
  facetState.delete(key);state.operation?.abort();
 }
 async function readFacet({scope,facet,archive=false,prefix='',more=false,generation}={}){
  if(locked||!['entry','filter'].includes(scope)||!['model','machine','chamber'].includes(facet)
     ||scope==='entry'&&facet!=='chamber')return false;
  // A new prefix replaces the same control series; late replies are discarded.
  const key=scope+':'+facet;
  const criteria=scope==='entry'?{scope,facet}:{scope,facet,archive:archive===true,prefix};
  const existing=facetState.get(key);
  const state=more?existing:{criteria,items:[],next:null,phase:'idle',generation};
  if(!state||more&&(state.phase!=='ready'||state.next===null||state.generation!==generation||JSON.stringify(state.criteria)!==JSON.stringify(criteria)))return false;
  const next=more?state.next:null;
  if(!more)existing?.operation?.abort();
  const operation=new AbortController();state.operation=operation;
  facetState.set(key,state);state.phase='loading';
  try{
   const page=await call('record-facets','POST',next===null?criteria:{...criteria,cursor:next},operation.signal);
   if(locked||facetState.get(key)!==state)return false;
   if(!validPage(page,next,v=>typeof v==='string'&&Boolean(v))||
      new Set(page.items).size!==page.items.length||page.items.some(v=>state.items.includes(v)))throw Error('invalid bounded facet page');
   state.items.push(...page.items);state.next=page.nextCursor;state.phase='ready';
  }catch(e){
   if(locked||facetState.get(key)!==state)return false;
   if(denied(e)){summaryUi.lockForAuthorization();return false;}
   state.phase=stale(e)?'stale':'retry';
  }
  showFacets({scope,facet,criteria:{...criteria},items:[...state.items],phase:state.phase,more:state.phase==='ready'&&state.next!==null,...(generation===undefined?{}:{generation})});
  return state.phase==='ready';
 }
 async function readHistory(lane){
  const state=activeHistory.get(lane), record=detail, current=token;
  if(locked||!state||state.next===null||state.phase!=='ready')return false;
  const next=state.next;state.phase='loading';
  const search=new URLSearchParams({archive:record.archived?'1':'0',kind:lane,cursor:next});
  try{
   const page=await call('records/'+record.id+'/history?'+search);
   if(locked||current!==token)return false;
   if(!validPage(page,next,row=>revisionOkay(row?.ordinal)&&row.ordinal>0&&row.entry&&typeof row.entry==='object')||
      page.items.some((v,i)=>i>0?page.items[i-1].ordinal<=v.ordinal:state.items.length>0&&state.items.at(-1).ordinal<=v.ordinal))
    throw Error('invalid bounded history page');
   state.items.push(...page.items);state.next=page.nextCursor;state.phase='ready';
  }catch(e){
   if(locked||current!==token)return false;
   if(denied(e)){summaryUi.lockForAuthorization();return false;}
   state.phase=stale(e)?'stale':'retry';
   if(state.phase==='stale')summaryUi.markStale();
  }
  showHistory({id:record.id,lane,items:cleanCopy(state.items),phase:state.phase,more:state.phase==='ready'&&state.next!==null});
  return state.phase==='ready';
 }
 const draftKey=(id,kind)=>id+':'+kind;
 function getDraft(id,kind){
  if(locked)return null;
  const d=drafts.get(draftKey(id,kind));return d?cleanCopy(d.body):null;
 }
 function setDraft(kind,value,binding){
  if(!writing||locked||busy||!detail||detail.archived||!['edit','handoff'].includes(kind)||!value||typeof value!=='object'||Array.isArray(value))return false;
  if(binding!==undefined&&(!binding||binding.id!==detail.id||binding.revision!==detail.expectedRevision||kind!==detailKind))return false;
  const key=draftKey(detail.id,kind),existing=drafts.get(key);
  const body=cleanCopy(value);
  // Never trust the summary or a form field's revision counter.
  if(kind==='edit')body.expectedRevision=existing?.body.expectedRevision??detail.expectedRevision;
  drafts.set(key,{body,archived:detail.archived,id:detail.id,kind,phase:existing?.phase??'draft'});
  return true;
 }
 async function saveDraft(id,kind){
  const key=draftKey(id,kind),d=drafts.get(key);
  if(!writing||locked||busy||pendingWrite||!d||d.phase!=='draft')return false;
  busy=true;
  try{
   await call('records/'+id+'/'+pageKey(kind),'POST',cleanCopy(d.body));
   drafts.delete(key);
   summaryUi.markStale();showWrite({id,kind,phase:'saved'});return true;
  }catch(e){
   if(denied(e)){summaryUi.lockForAuthorization();return false;}
   if(unknown(e)||e?.status===409){
    d.phase=unknown(e)?'unknown':'conflict';pendingWrite={key,refreshed:false};
    summaryUi.markStale();
    showWrite({id,kind,phase:d.phase,retained:true});
   }else showWrite({id,kind,phase:'rejected',retained:true});
   return false;
  }finally{busy=false;}
 }
 async function readBeforeRetry(){
  const pending=pendingWrite, current=pending&&drafts.get(pending.key);
  if(locked||busy||!current)return null;
  try{
   const record=await call(detailPath(current.id,current.archived));
   if(locked||pending!==pendingWrite||!expectedHeader(record,current))return null;
   pending.refreshed=true;pending.latest=record;
   // Reading can help a person reconcile; it never establishes that their
   // write committed (identical wording can pre-exist).
   showWrite({id:current.id,kind:current.kind,phase:current.phase,retained:true,checked:true});
   return cleanCopy(record);
  }catch(e){
   if(denied(e))summaryUi.lockForAuthorization();
   return null;
  }
 }
 function approveRetry({confirmed=false,reconciledEdit}={}){
  const pending=pendingWrite,current=pending&&drafts.get(pending.key);
  if(!writing||locked||busy||confirmed!==true||!pending?.refreshed||!current)return false;
  if(current.kind==='edit'&&current.body.expectedRevision!==pending.latest.expectedRevision){
   if(!reconciledEdit||typeof reconciledEdit!=='object'||Array.isArray(reconciledEdit))return false;
   current.body={...cleanCopy(reconciledEdit),expectedRevision:pending.latest.expectedRevision};
  }
  current.phase='draft';pendingWrite=null;return true;
 }
 function discardAfterReview({confirmed=false}={}){
  if(locked||busy||confirmed!==true||!pendingWrite?.refreshed)return false;
  drafts.delete(pendingWrite.key);pendingWrite=null;return true;
 }
 return {enabled:true,setFilters,restart,toggleGroup:summaryUi.toggleGroup,openRecord:summaryUi.openRecord,
  loadMore:summaryUi.loadMore,readFacet,cancelFacet,readHistory,setDraft,getDraft,saveDraft,readBeforeRetry,approveRetry,discardAfterReview};
}


export function mountContractSummaryView({root,controls,...options}){
 return mountSummaryView({root,controls,role:options.role,
  createController:({render})=>createLogbookContract({...options,render})});
}
