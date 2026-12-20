// Deliberately not imported by either deployed UI. Only a staged caller that
// proves the epoch, protected reads and full facet contract may use this.
const required=['protectedSummaries','collectionEpoch','protectedDetail','completeFacets'];
const textKeys=['id','model','machine','chamber','period','eventAt','created','type','shift','status','actor'];
const countKeys=['actionCount','partCount','handoffCount','revisionCount'];
const queryKeys=['model','machine','chamber','type','shift','status','q','dateFrom','dateTo'];
const staleCode='SUMMARY_RESTART_REQUIRED';
const asText=x=>typeof x==='string'?x.trim():'';
const groupId=(model,month)=>JSON.stringify([model,month]);
function narrowSummary(raw){
 if(!raw||!asText(raw.id)||!asText(raw.model)||!/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(raw.period??''))throw Error('invalid summary');
 const out={archived:raw.archived===true};
 for(const key of textKeys)if(typeof raw[key]==='string')out[key]=raw[key];
 for(const key of countKeys)if(Number.isInteger(raw[key])&&raw[key]>=0)out[key]=raw[key];
 return out;
}
function queryFor(criteria){
 const q={};
 for(const k of queryKeys){const v=asText(criteria?.[k]);if(v)q[k]=v;}
 return {...q,archive:criteria?.archive===true,pageSize:30};
}
export function createPagedLogbook({capabilities,api,facets,render=()=>{},role='viewer',openDetail,openEditor,openHandoff,acceptDetail,onLocked=()=>{}}={}){
 const enabled=required.every(x=>capabilities?.[x]===true)
  &&typeof api?.list==='function'&&typeof api?.detail==='function'&&Array.isArray(facets?.chambers);
 if(!enabled)return {enabled:false};
 const options=Object.freeze([...new Set(facets.chambers.filter(x=>typeof x==='string'&&x.trim()))]);
 const rows=new Map(),open=new Set();
 let filter=null,cursor=null,state='idle',generation=0,detailTicket=0,read;
 function emit(){
  const groups=new Map();
  for(const row of rows.values()){
   if(!groups.has(row.model))groups.set(row.model,new Map());
   const months=groups.get(row.model);
   if(!months.has(row.period))months.set(row.period,[]);
   months.get(row.period).push(row);
  }
  render({phase:state,loadedCount:rows.size,facets:{chambers:options},filters:filter?{...filter}:null,
   canLoadMore:state==='ready'&&cursor!==null,canRestart:['stale','retry'].includes(state),
   groups:[...groups].map(([model,months])=>({model,count:[...months.values()].reduce((n,v)=>n+v.length,0),
    open:open.has(groupId(model,null)),months:[...months].map(([period,values])=>({period,count:values.length,
     open:open.has(groupId(model,period)),rows:open.has(groupId(model,null))&&open.has(groupId(model,period))?values.map(row=>({...row})):[]}))}))});
 }
 function lockForAuthorization(){
  generation++;detailTicket++;read?.abort();cursor=null;rows.clear();open.clear();state='locked';emit();onLocked();
 }
 async function fetchPage(next,replace=false){
  const token=generation,criteria=filter,operation=new AbortController();read=operation;
  state=replace?'loading':'loading-more';emit();
  try{
   const page=await api.list(next===null?{...criteria}:{...criteria,cursor:next},{signal:operation.signal});
   if(token!==generation)return;
   if(!Array.isArray(page?.items)||!(page.nextCursor===null||typeof page.nextCursor==='string'&&page.nextCursor.length>0&&page.nextCursor!==next))throw Error('invalid continuation');
   const parsed=page.items.map(narrowSummary),ids=new Set(parsed.map(x=>x.id));
   if(ids.size!==parsed.length||!replace&&parsed.some(r=>rows.has(r.id))){state='stale';emit();return;}
   if(replace){rows.clear();open.clear();}
   for(const row of parsed)rows.set(row.id,row);
   cursor=page.nextCursor;state='ready';emit();
  }catch(e){
   if(token!==generation)return;
   if(e?.status===401||e?.status===403){lockForAuthorization();return;}
   state=e?.status===409&&e?.code===staleCode?'stale':'retry';emit();
  }finally{if(read===operation)read=null;}
 }
 function setFilters(criteria){
  if(state==='locked')return;
  generation++;detailTicket++;read?.abort();filter=queryFor(criteria);rows.clear();open.clear();cursor=null;
  if(filter.dateFrom&&filter.dateTo&&filter.dateFrom>filter.dateTo){state='invalid-date';emit();return;}
  return fetchPage(null,true);
 }
 function toggleGroup(model,period=null){
  const key=groupId(model,period);if(open.has(key))open.delete(key);else{
   open.add(key);if(period!==null)open.add(groupId(model,null));
  }
  emit();
 }
 async function openRecord(id,action='read'){
  const summary=rows.get(id),token=generation;
  const actionFn=action==='read'?openDetail:action==='edit'?openEditor:action==='handoff'?openHandoff:null;
  if(typeof actionFn!=='function'||!summary||state!=='ready'||action!=='read'&&(!['owner','editor'].includes(role)||summary.archived))return false;
  const ticket=++detailTicket;
  try{
   const record=await api.detail(id,summary);
   const valid=acceptDetail?acceptDetail(record,summary):Array.isArray(record?.revisions)&&Array.isArray(record?.updates);
   if(token!==generation||ticket!==detailTicket||state!=='ready'||record?.id!==id||!valid)return false;
   await actionFn(record);return true;
  }catch(e){
   if(token===generation&&ticket===detailTicket){
    if(e?.status===401||e?.status===403)lockForAuthorization();
    else if(e?.status===409&&e?.code===staleCode){detailTicket++;state='stale';emit();}
   }
   return false;
  }
 }
 function markStale(){
  if(state==='locked')return;
  generation++;detailTicket++;read?.abort();state='stale';emit();
 }
 return {enabled:true,setFilters,toggleGroup,openRecord,markStale,lockForAuthorization,
  loadMore:()=>state==='ready'&&cursor!==null?fetchPage(cursor):undefined,
  restart:()=>filter&&['stale','retry'].includes(state)?setFilters(filter):undefined};
}
