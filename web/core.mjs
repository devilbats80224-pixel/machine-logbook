export const models = ['示範 5500','示範 2300'];
export const machines = ['DEMO-A01','DEMO-A02','DEMO-B01'];
export const chambers = ['A','B','C','共用'];
export const types = ['異常','保養','換件','交接'];
export const shifts = ['未填','白班','中班','夜班'];
export const statuses = ['待驗證','已復機','未排除'];
const concepts = [['真空','抽不上去','抽氣慢','抽氣速度偏慢','base pressure','vacuum'], ['漏水','滲水','積水'], ['換件','零件更換','更換零件']];
const norm = v => String(v ?? '').normalize('NFKC').toLowerCase().replace(/[\s_\-]+/gu,'');
export function search(records, filters = {}) {
  const tokens = (filters.q || '').normalize('NFKC').toLowerCase().match(/base\s+pressure|[^\s,，、]+/gu) || [];
  return records.filter(r => ['machine','chamber','type','status','shift'].every(k => !filters[k] || filters[k] === r[k])).filter(r => (filters.archived ? !!r.archived : !r.archived) && (!filters.model || r.model === filters.model)).filter(r => {
    if(!filters.dateFrom&&!filters.dateTo)return true;
    const day=taipeiInput(r.eventAt??r.created).slice(0,10);
    return (!filters.dateFrom||day>=filters.dateFrom)&&(!filters.dateTo||day<=filters.dateTo);
  }).filter(r => {
    const fields = [r.model,r.machine,r.chamber,r.type,r.status,r.shift,...(r.parts??[]),...partItemsOf(r).map(x=>x.name),...(r.actions??[]),...r.updates.map(v=>v.note)].map(norm);
    return tokens.every(t => (concepts.find(g => g.some(s => norm(t)===norm(s))) || [t]).some(word=>fields.some(v=>v.includes(norm(word)))));
  }).sort((a,b) => (b.eventAt??b.created).localeCompare(a.eventAt??a.created)||b.created.localeCompare(a.created));
}
const select = (arr,v) => {if (!arr.includes(v)) throw Error('請選擇有效項目');return v};
const line = (v,max,min=0) => {if(typeof v!=='string'||v.trim().length<min||v.trim().length>max) throw Error('請檢查必填欄位及文字長度');return v.trim();};
const rowList = (list,limit,min) => {
  if(!Array.isArray(list) || list.length>30)throw Error('一筆最多可填 30 格');
  const values=list.map(v=>line(v,limit)).filter(Boolean);
  if(values.length<min)throw Error('請至少填一項 Action');
  return values;
};
export function taipeiInput(iso) {
  return new Date(Date.parse(iso)+8*60*60*1000).toISOString().slice(0,16);
}
function actualEventTime(v,fallback){
  if(!v)return fallback;
  if(typeof v!=='string')throw Error('請輸入有效的事件時間');
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)){
    const ms=Date.parse(v+'+08:00');
    if(Number.isFinite(ms)&&taipeiInput(new Date(ms).toISOString())===v)return new Date(ms).toISOString();
  }
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v)return v;
  throw Error('請輸入有效的事件時間');
}
export function partItemsOf(r){
 return Array.isArray(r?.partItems)?r.partItems:(r?.parts??(r?.part?[r.part]:[])).map(number=>({number,name:''}));
}
function materialFields(input,existing){
 const old=rowList(input.parts ?? [input.part ?? ''],80,0);
 if(Object.hasOwn(input,'partItems')){
   if(!Array.isArray(input.partItems)||input.partItems.length>30)throw Error('一筆最多可填 30 格');
   const partItems=input.partItems.map(row=>{
      if(!row||typeof row!=='object'||Object.keys(row).sort().join(',')!=='name,number')throw Error('請檢查料號與耗材名稱');
      return {number:line(row.number,80),name:line(row.name,120)};
   }).filter(x=>x.number||x.name);
   return {parts:partItems.map(x=>x.number).filter(Boolean),partItems};
 }
 if(Array.isArray(existing?.partItems)){
   if(JSON.stringify(old)!==JSON.stringify(existing.parts)){
     if(existing.partItems.some(x=>x.name))throw Error('此紀錄有獨立耗材名稱，請重新開啟最新版編輯。');
     return {parts:old,partItems:old.map(number=>({number,name:''}))};
   }
   return {parts:old,partItems:partItemsOf(existing)};
 }
 return {parts:old};
}
function fields(input,existing) {
  return {eventAt:actualEventTime(input.eventAt,existing?.eventAt),shift:select(shifts,input.shift??existing?.shift??'未填'),model:line(input.model ?? existing?.model ?? '未分類',60,1),
    machine:line(input.machine,60,1),chamber:line(input.chamber,48,1),type:select(types,input.type),
    ...materialFields(input,existing),
    actions:rowList(input.actions ?? [input.action ?? ''],600,1)};
}
export function canonical(r) {
  return {...r,eventAt:r.eventAt??r.created,shift:r.shift??'未填',model:r.model ?? (r.id==='example-3'?'示範 2300':r.id?.startsWith('example-')?'示範 5500':'未分類'),
    actions:r.actions ?? (r.action?[r.action]:[]), parts:r.parts ?? (r.part?[r.part]:[]), revisions:r.revisions ?? [], archived:!!r.archived};
}
export function record(input,id,created,actor) {
  return {id,created,actor,...fields(input,{eventAt:created}), status:'待驗證',updates:[],revisions:[],archived:false};
}
export function change(kind,input,before,at,actor) {
  if(kind==='edit'){
    if(before.archived)throw Error('請先還原紀錄');
    return {kind,at,actor,previous:fields(before),next:fields(input,before)};
  }
  if(kind==='archive'&&!before.archived || kind==='restore'&&before.archived)return {kind,at,actor};
  throw Error('這筆紀錄的狀態已變更，請重新查詢');
}
export function applyChange(r,event) {
  if(event.kind==='edit')Object.assign(r,event.next);
  else r.archived=event.kind==='archive';
  r.revisions.push(event);
}
export function followup(input,at,actor) {
  return {at,actor,status:select(statuses,input.status),note:line(input.note,600,1)};
}
export const seed = [
  {...record({model:'示範 5500',machine:'DEMO-A02',chamber:'B',type:'換件',part:'DEMO-OR-042',action:'確認抽氣速度偏慢，更換示意用密封件。'},'example-1','2026-12-17T06:50:00.000Z','示範・白班')},
  {...record({model:'示範 5500',machine:'DEMO-A01',chamber:'A',type:'保養',part:'DEMO-FLT-01',action:'完成例行檢查並更換示意用濾芯。'},'example-2','2026-12-17T03:00:00.000Z','示範・白班'),status:'已復機',updates:[{at:'2026-12-17T04:15:00.000Z',actor:'示範・接班',status:'已復機',note:'驗證結果正常，已交還。'}]},
  {...record({model:'示範 2300',machine:'DEMO-B01',chamber:'共用',type:'異常',part:'',action:'發現外側積水，已記錄位置並通知接班。'},'example-3','2026-12-16T13:21:00.000Z','示範・晚班'),status:'未排除',updates:[{at:'2026-12-16T14:00:00.000Z',actor:'示範・晚班',status:'未排除',note:'等後續確認來源。'}]}
];

export function inviteTokenFromPastedLink(value, origin) {
  if(typeof value!=='string'||value.length>1024)return null;
  try{
    const url=new URL(value.trim());
    if(url.origin!==origin||url.pathname!=='/'||url.search||url.username||url.password)return null;
    const match=/^#invite=([A-Za-z0-9_-]{43})$/u.exec(url.hash);
    return match?.[1]??null;
  }catch{return null;}
}

// Negotiate before requesting protected records; unavailable is not disabled.
// The caller must supply an actual paged presenter before using this bridge.
export async function openSharedRecordView({request,openPaged}){
 const view=await request('/api/record-view');
 if(!view||Array.isArray(view)||view.contract!==1||
  !['legacy','paged'].includes(view.mode)||Object.keys(view).length!==2)
  throw Error('無法確認共用清單版本');
 if(view.mode==='legacy')return request('/api/records');
 if(typeof openPaged!=='function')throw Error('分頁清單尚未準備好');
 return openPaged();
}
