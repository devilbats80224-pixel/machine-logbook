import test from 'node:test';
import assert from 'node:assert/strict';
import {createPagedLogbook} from '../prototype/summary-ui.mjs';
const cap={protectedSummaries:true,collectionEpoch:true,protectedDetail:true,completeFacets:true};
const one={id:'one',model:'示範A',machine:'A1',chamber:'PM-1',eventAt:'2026-12-31T15:55:00Z',period:'2026-12',archived:false,actionCount:2};
const two={id:'two',model:'示範A',machine:'A2',chamber:'PM-2',eventAt:'2027-01-01T10:55:00Z',period:'2027-01',archived:false,actionCount:1};
const three={...two,id:'three',model:'示範B',chamber:'PM-1'};
const display={...one,actions:['合成操作'],updates:[{note:'合成交接'}],revisions:[{at:'2026-12-31T16:00:00Z'}],parts:['DEMO']};
const criteria={q:'合成交接',dateFrom:'2026-12-31',dateTo:'2027-01-01',chamber:'PM-1',archive:false};
const stale=()=>Object.assign(new Error('changed'),{status:409,code:'SUMMARY_RESTART_REQUIRED'});

test('unproved epoch, protected detail or complete facets cannot activate; fake transport never called',async()=>{
 for(const flag of Object.keys(cap)){
   const p=createPagedLogbook({capabilities:{...cap,[flag]:false},api:{list(){throw Error('not called');}}});
   assert.equal(p.enabled,false);
 }
});

test('grouped lazy UI sends real summary criteria, follows an empty keyword page, and loads detail only for edit/handoff',async()=>{
 const calls=[],views=[],actions=[];
 const lines=[{items:[one],nextCursor:'p2'},{items:[],nextCursor:'p3'},{items:[three],nextCursor:null}];
 const p=createPagedLogbook({capabilities:cap,facets:{chambers:['PM-1','PM-2','冷門 Chamber']},role:'editor',
  api:{list:async query=>{calls.push(query);return lines.shift();},detail:async id=>{calls.push(id);return display;}},
  render:view=>views.push(view),openEditor:r=>actions.push(['edit',r.revisions.length]),openHandoff:r=>actions.push(['handoff',r.updates.length])});
 assert.equal(p.enabled,true);
 await p.setFilters(criteria);
 assert.deepEqual(calls,[{...criteria,pageSize:30}]);
 let v=views.at(-1);assert.equal(v.loadedCount,1);assert.deepEqual(v.facets.chambers,['PM-1','PM-2','冷門 Chamber']);
 assert.deepEqual(v.groups[0].months[0].rows,[]);
 p.toggleGroup('示範A','2026-12');v=views.at(-1);assert.deepEqual(v.groups[0].months[0].rows,[one]);
 await p.loadMore();assert.equal(views.at(-1).loadedCount,1);assert.equal(views.at(-1).canLoadMore,true);
 await p.loadMore();assert.equal(views.at(-1).loadedCount,2);assert.equal(views.at(-1).canLoadMore,false);
 assert.deepEqual(calls.slice(1),[{...criteria,pageSize:30,cursor:'p2'},{...criteria,pageSize:30,cursor:'p3'}]);
 await p.openRecord('one','edit');await p.openRecord('one','handoff');
 assert.deepEqual(calls.slice(3),['one','one']);
 assert.deepEqual(actions,[['edit',1],['handoff',1]]);
});

test('stale continuation never appends a new snapshot: explicit restart replaces old groups and clears open detail',async()=>{
 const calls=[],views=[];let n=0;
 const p=createPagedLogbook({capabilities:cap,facets:{chambers:[]},api:{list:async q=>{
  calls.push(q);if(n++===0)return {items:[one],nextCursor:'then'};if(n===2)throw stale();
  return {items:[two],nextCursor:null};
 },detail:async()=>display},render:v=>views.push(v)});
 await p.setFilters(criteria);p.toggleGroup('示範A','2026-12');await p.loadMore();
 assert.equal(views.at(-1).phase,'stale');assert.equal(views.at(-1).canLoadMore,false);
 assert.equal(views.at(-1).loadedCount,1);assert.equal(calls.length,2);
 await p.loadMore();assert.equal(calls.length,2);
 await p.restart();assert.equal(views.at(-1).phase,'ready');
 assert.equal(calls[2].cursor,undefined);
 assert.equal(views.at(-1).groups[0].months[0].period,'2027-01');
 assert.equal(views.at(-1).loadedCount,1);
});

test('late results from changed filters are ignored and revocation purges protected state',async()=>{
 const views=[],pending=[];
 const p=createPagedLogbook({capabilities:cap,role:'viewer',facets:{chambers:[]},api:{
  list:(q,{signal})=>new Promise((resolve,reject)=>pending.push({q,signal,resolve,reject})),
  detail:async()=>{throw Object.assign(new Error('revoked'),{status:401});}},
 render:v=>views.push(v),openDetail:()=>assert.fail('revoked detail cannot be shown'),openEditor:()=>assert.fail('viewer cannot edit')});
 const initial=p.setFilters(criteria),fresh=p.setFilters({...criteria,chamber:'PM-2'});
 assert.equal(pending[0].signal.aborted,true);
 pending[1].resolve({items:[{...two,actions:['private accidental DTO field']}],nextCursor:null});await fresh;
 pending[0].resolve({items:[one],nextCursor:null});await initial;
 p.toggleGroup(two.model,two.period);
 assert.deepEqual(views.at(-1).groups[0].months[0].rows,[two]);
 assert.equal(await p.openRecord('two','edit'),false);
 assert.equal(await p.openRecord('two','read'),false);
 assert.equal(views.at(-1).phase,'locked');assert.equal(views.at(-1).loadedCount,0);
 await p.setFilters(criteria);assert.equal(pending.length,2);
});

test('prototype mount lazily builds detail controls and wires visible filters without browser or production transport',async()=>{
 const {mountSummaryView}=await import('../prototype/summary-view.mjs');
 const doc={createElement(tag){return {tag,ownerDocument:doc,children:[],attrs:{},append(...items){this.children.push(...items);},
  replaceChildren(...items){this.children=items;},setAttribute(k,v){this.attrs[k]=v;}};}};
 const root=doc.createElement('main');let change,filters=criteria;const calls=[];
 const u=mountSummaryView({root,capabilities:cap,facets:{chambers:['PM-1']},role:'editor',
  controls:{read:()=>filters,onChange:fn=>{change=fn;}},
  api:{list:async q=>{calls.push(q);return {items:[one],nextCursor:null};},detail:async id=>{calls.push(id);return display;}},
  openEditor:r=>calls.push(r.revisions.length)});
 await u.ready;
 const texts=(x)=>[x.textContent,...x.children.flatMap(texts)].filter(Boolean);
 const find=(x,t)=>x.textContent===t?x:x.children.map(y=>find(y,t)).find(Boolean);
 assert.equal(texts(root).includes('編輯'),false);
 find(root,'示範A · 已載入 1').onclick();
 find(root,'2026-12 · 已載入 1').onclick();
 assert.equal(texts(root).includes('合成操作'),false);
 await find(root,'編輯').onclick();
 assert.deepEqual(calls.slice(1),['one',1]);
 filters={...criteria,q:'新關鍵字'};
 await change();
 assert.equal(calls.at(-1).q,'新關鍵字');assert.equal(calls.at(-1).chamber,'PM-1');
});
