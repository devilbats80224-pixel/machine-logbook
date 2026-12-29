import test from 'node:test';
import assert from 'node:assert/strict';
import {bindRecordLifecycle} from '../web/bounded-record-lifecycle.mjs';
const id='a1000000-0000-4000-8000-000000000001';
const record={id,archived:false,expectedRevision:4};
test('scoped lifecycle protects role, record identity, and header optimistic version',async()=>{
 const requests=[];let current=false;
 const options={record,role:'editor',request:async (...args)=>requests.push(args),
  isCurrent:binding=>current&&binding.id===id&&binding.archived===false&&binding.revision===4};
 assert.equal(bindRecordLifecycle({...options,role:'viewer'}),null);
 assert.equal(bindRecordLifecycle({...options,record:{...record,archived:true}}),null);
 const archive=bindRecordLifecycle(options);
 assert.equal(await archive({confirmed:true}),'blocked');
 current=true;
 assert.equal(await archive(),'blocked');
 assert.equal(await archive({confirmed:true}),'saved');
 assert.deepEqual(requests,[['/api/shared/records/'+id+'/archive',{method:'POST',body:{expectedRevision:4}}]]);
 const restore=bindRecordLifecycle({...options,record:{...record,archived:true,expectedRevision:5},role:'owner',isCurrent:()=>true});
 assert.equal(await restore({confirmed:true}),'saved');
 assert.equal(requests[1][0],'/api/shared/records/'+id+'/restore');
 assert.equal(requests[1][1].body.expectedRevision,5);
});
test('lost response and optimistic conflict remain distinct and cannot be replayed on same witness',async()=>{
 for(const [status,expected] of [[undefined,'unknown'],[503,'unknown'],[409,'conflict'],[401,'locked']]){
  let calls=0;
  const archive=bindRecordLifecycle({record,role:'editor',isCurrent:()=>true,request:async()=>{
    calls++;throw Object.assign(Error('fixture'),{status});
  }});
  assert.equal(await archive({confirmed:true}),expected);
  assert.equal(await archive({confirmed:true}),'blocked');assert.equal(calls,1);
 }
});

test('manual readback probes only same ID scope after 404 and never causes a write',async()=>{
 const {readRecordLifecycleState}=await import('../web/bounded-record-lifecycle.mjs');
 const calls=[];
 const witness={id,archived:false};
 const request=async (path,opts)=>{
  calls.push([path,opts.method]);
  if(calls.length===1)throw Object.assign(Error('old scope absent'),{status:404});
  return {id,archived:true,expectedRevision:5};
 };
 assert.deepEqual(await readRecordLifecycleState({witness,request}),{id,archived:true,revision:5});
 assert.deepEqual(calls,[['/api/shared/records/'+id+'?archive=0','GET'],['/api/shared/records/'+id+'?archive=1','GET']]);
 for(const error of [401,403,503]){
  let count=0;
  assert.equal(await readRecordLifecycleState({witness,request:async()=>{
   count++;throw Object.assign(Error('closed'),{status:error});
  }}),null);
  assert.equal(count,1);
 }
});
test('permanent removal is archived owner-only, double-confirmed and revision-bound',async()=>{
 const requests=[];
 const opts={record:{...record,archived:true},role:'owner',action:'purge',request:async (...args)=>requests.push(args),isCurrent:()=>true};
 assert.equal(bindRecordLifecycle({...opts,role:'editor'}),null);
 assert.equal(bindRecordLifecycle({...opts,record}),null);
 const purge=bindRecordLifecycle(opts);
 assert.equal(await purge({confirmed:true}),'blocked');
 assert.equal(await purge({confirmed:true,permanentConfirmed:true}),'saved');
 assert.deepEqual(requests,[['/api/shared/records/'+id+'/purge',{method:'POST',body:{expectedRevision:4,confirmPermanent:true}}]]);
 assert.equal(await purge({confirmed:true,permanentConfirmed:true}),'blocked');
});
