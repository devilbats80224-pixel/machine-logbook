import test from 'node:test';
import assert from 'node:assert/strict';
import {record,change,canonical,applyChange,search,partItemsOf} from '../web/core.mjs';
const fields={machine:'TOOL-A',chamber:'A',type:'換件',actions:['換件']};
const created='2026-12-24T00:00:00.000Z';
test('separate consumable names and part numbers survive creation, search, edit, name-only and legacy',()=>{
 const r=record({...fields,partItems:[{number:'X-01',name:'密封件'},{number:'',name:'高纖無塵布'}]},'r',created,'demo');
 assert.deepEqual(r.parts,['X-01']);
 assert.deepEqual(partItemsOf(r),[{number:'X-01',name:'密封件'},{number:'',name:'高纖無塵布'}]);
 assert.deepEqual(search([r],{q:'高纖無塵布'}).map(x=>x.id),['r']);
 const old=canonical({parts:['OLD'],created});
 assert.deepEqual(partItemsOf(old),[{number:'OLD',name:''}]);
 const oldEdit=change('edit',{...fields,parts:['X-01']},r,created,'demo');
 assert.deepEqual(oldEdit.next.partItems,r.partItems);
 assert.throws(()=>change('edit',{...fields,parts:['CHANGED']},r,created,'demo'),/重新開啟/);
 const next=change('edit',{...fields,partItems:[{number:'X-02',name:'新密封件'}]},r,created,'demo');
 applyChange(r,next);assert.deepEqual(r.parts,['X-02']);assert.equal(r.partItems[0].name,'新密封件');
 assert.equal(next.previous.partItems[0].name,'密封件');
});
test('legacy editing remains possible when no names would be lost, and invalid structured rows refuse',()=>{
 const r=record({...fields,partItems:[{number:'X',name:''}]},'r',created,'demo');
 applyChange(r,change('edit',{...fields,parts:['Y']},r,created,'demo'));
 assert.deepEqual(partItemsOf(r),[{number:'Y',name:''}]);
 for(const bad of [[{number:'X',name:'Y',other:true}],[{number:'X',name:1}],Array.from({length:31},()=>({number:'X',name:'Y'}))]){
  assert.throws(()=>record({...fields,partItems:bad},'bad',created,'demo'));
 }
});
test('actual local journal round trip retains structured names on reopen',async()=>{
 const {spawn}=await import('node:child_process'),{once}=await import('node:events');
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'logbook-name-')),file=join(dir,'journal.jsonl');
 let proc;
 async function launch(){
  proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,LOGBOOK_DATA:file,PORT:'0'}});
  const [b]=await once(proc.stdout,'data');return 'http://127.0.0.1:'+String(b).trim();
 }
 async function stop(){if(proc){const exited=once(proc,'exit');proc.kill();await exited;proc=null;}}
 try{
  let root=await launch();
  const response=await fetch(root+'/api/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...fields,partItems:[{number:'A',name:'密封件'},{number:'',name:'無塵布'}]})});
  assert.equal(response.status,201);const saved=await response.json();assert.deepEqual(saved.parts,['A']);
  await stop();root=await launch();
  const listing=await (await fetch(root+'/api/records')).json();
  const loaded=listing.find(x=>x.id===saved.id);
  assert.deepEqual(partItemsOf(loaded),saved.partItems);
 }finally{await stop();await rm(dir,{recursive:true,force:true});}
});
