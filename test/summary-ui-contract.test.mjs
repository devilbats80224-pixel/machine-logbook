import test from 'node:test';
import assert from 'node:assert/strict';
import {createLogbookContract,mountContractSummaryView} from '../prototype/summary-contract.mjs';

export const capabilities={protectedSummaries:true,collectionEpoch:true,protectedDetail:true,
 protectedHistory:true,pagedFacets:true,sameOriginRecordWrites:true,draftReconciliation:true};
const id='a1000000-0000-4000-8000-000000000001';
const row={id,model:'SYN',machine:'T-1',chamber:'獨立 Chamber',period:'2026-12',archived:false};
const header={id,archived:false,actions:['示範'],parts:['SYN-001'],expectedRevision:2,
 handoffCount:2,historyLinks:{revision:'revision-head',handoff:'handoff-head'}};
const error=(status,code)=>Object.assign(Error('fixture'),{status,code});

test('complete explicit capability only; deployed frontend is not a dependency',()=>{
 for(const flag of Object.keys(capabilities)){
  const controller=createLogbookContract({capabilities:{...capabilities,[flag]:false},
   role:'editor',request:()=>assert.fail('activation must be completely inert')});
  assert.equal(controller.enabled,false);
 }
});

test('archived detail opens with its explicit scope and paged history never expects full revision arrays',async()=>{
 const requests=[],details=[],history=[],facets=[],views=[];
 const archived={...row,archived:true};
 const controller=createLogbookContract({capabilities,role:'owner',render:v=>views.push(v),
   showRecord:v=>details.push(v),showHistory:v=>history.push(v),showFacets:v=>facets.push(v),
   async request(path,opts){
    requests.push([path,opts]);
    if(path.endsWith('record-summaries'))return {items:[archived],nextCursor:null};
    if(path.endsWith('record-facets'))return {items:opts.body.cursor?['Z OLD']:['A'],nextCursor:opts.body.cursor?null:'next'};
    if(path.includes('/history?')){
     const q=new URL(path,'https://synthetic.invalid/').searchParams;
     return q.get('cursor')==='handoff-head'?{items:[{ordinal:2,entry:{note:'合成交接'}}],nextCursor:'older'}:
      {items:[{ordinal:1,entry:{note:'更早交接'}}],nextCursor:null};
    }
    return {...header,archived:true};
   }});
 const filter={archive:true,model:'SYN',chamber:'獨立 Chamber',q:'交接',dateFrom:'2026-12-31',dateTo:'2026-12-31'};
 await controller.setFilters(filter);
 assert.deepEqual(requests[0][1].body,{...filter,pageSize:30});
 assert.equal(await controller.openRecord(id,'edit'),false);
 assert.equal(await controller.openRecord(id,'read'),true);
 assert.equal(requests[1][0],'/api/shared/records/'+id+'?archive=1');
 assert.equal(details.at(-1).record.expectedRevision,2);
 assert.equal(await controller.readHistory('handoff'),true);
 assert.equal(await controller.readHistory('handoff'),true);
 assert.deepEqual(history.at(-1).items.map(v=>v.ordinal),[2,1]);
 assert.equal(await controller.readHistory('handoff'),false);
 assert.match(requests[2][0],/history\?archive=1&kind=handoff&cursor=handoff-head$/u);
 await controller.readFacet({scope:'entry',facet:'chamber'});
 await controller.readFacet({scope:'entry',facet:'chamber',more:true});
 assert.deepEqual(facets.at(-1).items,['A','Z OLD']);
 assert.equal('archive' in requests.at(-1)[1].body,false);
 assert.equal(views.at(-1).loadedCount,1);
 assert.equal(requests.every(([path])=>path!=='/api/shared/records'),true);
});

test('unknown/409 keep drafts; explicit read and human reconciliation never silently retry',async()=>{
 const writes=[],transport=[],views=[],notifications=[];let rev=2,mode='unknown';
 const p=createLogbookContract({capabilities,role:'editor',render:v=>views.push(v),showWrite:v=>notifications.push(v),
   async request(path,opts){
    transport.push([path,opts.method]);
    if(path.endsWith('record-summaries'))return {items:[row],nextCursor:null};
    if(opts.method==='GET')return {...header,expectedRevision:rev};
    writes.push(opts.body);
    if(mode==='unknown')throw Error('response lost');
    if(mode==='stale')throw error(409);
    return {kind:'edit'};
   }});
 await p.setFilters({q:'初始'});
 await p.openRecord(id,'handoff');
 assert.equal(p.setDraft('handoff',{note:'保留交接',status:'待驗證'}),true);
 assert.equal(await p.saveDraft(id,'handoff'),false);
 assert.equal(notifications.at(-1).phase,'unknown');
 await p.setFilters({q:'可能隱藏這筆的篩選'});
 assert.deepEqual(p.getDraft(id,'handoff'),{note:'保留交接',status:'待驗證'});
 assert.equal(p.approveRetry({confirmed:true}),false);
 await p.readBeforeRetry();
 assert.equal(writes.length,1);
 assert.deepEqual(p.getDraft(id,'handoff'),{note:'保留交接',status:'待驗證'});
 assert.equal(await p.saveDraft(id,'handoff'),false);
 assert.equal(p.discardAfterReview({confirmed:true}),true);
 assert.equal(writes.length,1);
 await p.openRecord(id,'edit');mode='stale';
 assert.equal(p.setDraft('edit',{actions:['初稿'],expectedRevision:999}),true);
 assert.equal(await p.saveDraft(id,'edit'),false);
 assert.equal(writes.at(-1).expectedRevision,2);
 rev=3;assert.equal((await p.readBeforeRetry()).expectedRevision,3);
 assert.deepEqual(p.getDraft(id,'edit'),{actions:['初稿'],expectedRevision:2});
 assert.equal(p.approveRetry({confirmed:true}),false);
 assert.equal(p.approveRetry({confirmed:true,reconciledEdit:{actions:['已比對'],expectedRevision:999}}),true);
 assert.equal(writes.length,2);
 mode='pass';assert.equal(await p.saveDraft(id,'edit'),true);
 assert.deepEqual(writes.at(-1),{actions:['已比對'],expectedRevision:3});
 assert.equal(p.getDraft(id,'edit'),null);
 assert.equal(views.at(-1).phase,'stale');
 assert.equal(transport.some(([path,method])=>path.includes('/edit')&&method==='GET'),false);
});

test('stale history stops continuation and restarts list without mixing rows; revocation purges visible state',async()=>{
 let revoked=false, version=1;
 const d=[],l=[];
 const x=createLogbookContract({role:'editor',capabilities,render:v=>l.push(v),showRecord:v=>d.push(v),
  async request(path){
   if(revoked)throw error(401);
   if(path.endsWith('record-summaries'))return {items:[{...row,period:version===1?'2026-12':'2027-01'}],nextCursor:'stamp'};
   if(path.includes('/history?'))throw error(409,'SUMMARY_RESTART_REQUIRED');
   return header;
  }});
 await x.setFilters({});await x.openRecord(id,'handoff');x.setDraft('handoff',{note:'保留'});
 assert.equal(await x.readHistory('handoff'),false);assert.equal(l.at(-1).phase,'stale');
 version++;await x.restart();
 assert.equal(l.at(-1).groups[0].months[0].period,'2027-01');assert.equal(l.at(-1).loadedCount,1);
 assert.equal(x.getDraft(id,'handoff').note,'保留');
 revoked=true;await x.openRecord(id,'read');
 assert.equal(l.at(-1).phase,'locked');assert.equal(l.at(-1).loadedCount,0);assert.equal(d.at(-1),null);
 assert.equal(x.getDraft(id,'handoff'),null,'revoked view never exposes pending private draft');
});

test('exact contract mounts existing prototype view through explicit data injection only',async()=>{
 const doc={createElement(tag){return {tag,ownerDocument:doc,children:[],append(...x){this.children.push(...x);},
  replaceChildren(...x){this.children=x;},setAttribute(){}};}};
 const root=doc.createElement('main');let change,seen=[];
 const view=mountContractSummaryView({root,controls:{read:()=>({q:'人手輸入'}),onChange:f=>{change=f;}},
  capabilities,role:'viewer',request:async(path,opts)=>{seen.push([path,opts.body.q]);return {items:[],nextCursor:null};}});
 await view.ready;await change();
 assert.deepEqual(seen,[['/api/shared/record-summaries','人手輸入'],['/api/shared/record-summaries','人手輸入']]);
 assert.equal(root.children.length,1);
});

test('a detached edit form cannot change the currently open different record or newer revision',async()=>{
 const {bindEditorSubmission}=await import('../prototype/bound-editor.mjs');
 const other='a1000000-0000-4000-8000-000000000002';
 const writes=[];let form,rev=2;
 const p=createLogbookContract({capabilities,role:'editor',render:()=>{},showRecord:x=>{form=x;},
 async request(path,{method,body}){
  if(path.endsWith('record-summaries'))return {items:[row,{...row,id:other}],nextCursor:null};
  const selected=path.includes(other)?other:id;
  if(method==='GET')return {...header,id:selected,expectedRevision:rev};
  writes.push({selected,body});return {};
 }});
 await p.setFilters({});
 await p.openRecord(id,'edit');const old=bindEditorSubmission(p,form);
 await p.openRecord(other,'edit');const second=bindEditorSubmission(p,form);
 assert.equal(await old({actions:['cannot switch records']}),false);
 assert.equal(p.getDraft(other,'edit'),null);
 assert.equal(await second({actions:['edit second only'],expectedRevision:999}),true);
 assert.deepEqual(writes,[{selected:other,body:{actions:['edit second only'],expectedRevision:2}}]);
 await p.restart();rev=3;await p.openRecord(id,'edit');
 assert.equal(await old({actions:['cannot use stale form']}),false);
 assert.equal(p.getDraft(id,'edit'),null);assert.equal(writes.length,1);
});

test('bound edit readback never retries or navigates an ambiguous write or a detached form',async()=>{
 const {mountBoundEditReadback}=await import('../prototype/bound-editor.mjs');
 const calls=[];let success=false,current=true;
 const view={setDraft(k,_form,b){calls.push(['bind',k,b]);return true;},
  async saveDraft(k){calls.push(['save',k]);return success;},
  async openRecord(...a){calls.push(['open',...a]);return true;}};
 const make=refreshCurrent=>mountBoundEditReadback({view,selection:{kind:'edit',record:header},refreshCurrent,stillCurrent:()=>current});
 const submit=make(async()=>calls.push(['refresh']));
 assert.deepEqual(await submit({}),{saved:false,reopened:false});
 assert.deepEqual(calls.map(x=>x[0]),['bind','save']);
 calls.length=0;current=false;
 assert.deepEqual(await submit({}),{saved:false,reopened:false});assert.deepEqual(calls,[]);
 current=true;success=true;
 const cannotRefresh=make(async()=>{calls.push(['refresh']);throw Error('refresh unavailable');});
 assert.deepEqual(await cannotRefresh({}),{saved:true,reopened:false});
 assert.deepEqual(calls.map(x=>x[0]),['bind','save','refresh']);
 calls.length=0;
 assert.deepEqual(await submit({}),{saved:true,reopened:true});
 assert.deepEqual(calls.map(x=>x[0]),['bind','save','refresh','open']);
 assert.deepEqual(calls.at(-1),['open',id,'read']);
});

test('actual shared facet cancellation and opaque generation reject late same-prefix and foreign archive replies',async()=>{
 const {createLogbookContract}=await import('../web/summary-contract.mjs');
 const replies=[],requests=[];
 let firstResolve;
 const first=new Promise(resolve=>firstResolve=resolve);
 const ui=createLogbookContract({capabilities,role:'viewer',render(){},showFacets:v=>replies.push(v),async request(path,opts){
  requests.push([path,opts]);
  if(requests.length===1)return first;
  return {items:['CURRENT'],nextCursor:'next'};
 }});
 const old={},fresh={};
 const pending=ui.readFacet({scope:'filter',facet:'model',prefix:'A',archive:false,generation:old});
 ui.cancelFacet({scope:'filter',facet:'model'});
 assert.equal(requests[0][1].signal.aborted,true);
 assert.equal(await ui.readFacet({scope:'filter',facet:'model',prefix:'A',archive:false,generation:fresh}),true);
 firstResolve({items:['LATE'],nextCursor:null});
 assert.equal(await pending,false);
 assert.deepEqual(replies.map(r=>r.items),[['CURRENT']]);assert.equal(replies[0].generation,fresh);
 assert.equal(await ui.readFacet({scope:'filter',facet:'model',prefix:'A',archive:false,more:true,generation:old}),false);
 assert.equal(await ui.readFacet({scope:'filter',facet:'model',prefix:'A',archive:true,more:true,generation:fresh}),false);
 assert.equal(requests.length,2);
 assert.equal('generation' in requests[1][1].body,false,'generation never crosses API boundary');
});
