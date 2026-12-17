import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {createStore,migrate} from '../shared/store.mjs';
test('database role can serve the app but cannot hard-delete history or use other schemas',async()=>{
 const uri=new URL(process.env.LOGBOOK_TEST_DATABASE_URL??'');
 if(uri.hostname!=='127.0.0.1'||uri.pathname!=='/logbook_ci'||uri.search)throw Error('access test must use disposable local logbook_ci');
 const root=new pg.Pool({connectionString:uri.href,max:1});
 const c=await root.connect();
 const password='fake-isolated-role-ci';
 let runtime;
 try{
   await migrate({connect:async()=>({query:(...a)=>c.query(...a),release(){}})});
   await c.query("CREATE ROLE machine_logbook_runtime LOGIN PASSWORD 'fake-isolated-role-ci'");
   await c.query('CREATE SCHEMA other_tenant_test; CREATE TABLE other_tenant_test.external_records(id integer);');
   await c.query(readFileSync(new URL('../shared/runtime-role.sql',import.meta.url),'utf8'));
   const url=new URL(uri);url.username='machine_logbook_runtime';url.password=password;
   runtime=new pg.Pool({connectionString:url.href,max:1});
   const store=createStore(runtime);
   const v=await store.addInvite({label:'示範員',role:'editor',days:2});
   const token=(await store.redeem(v.token)).session;
   const identity=await store.identity(token);
   const row=await store.addRecord({model:'DEMO',machine:'UNIT',chamber:'A',type:'保養',actions:['test'],parts:[]},identity);
   assert.equal((await store.list())[0].id,row.id);
   await assert.rejects(runtime.query('DELETE FROM machine_logbook.logbook_records'),e=>e.code==='42501');
   await assert.rejects(runtime.query('SELECT * FROM other_tenant_test.external_records'),e=>e.code==='42501');
   await store.logout(token);
   assert.equal(await store.identity(token),null);
 }finally{if(runtime)await runtime.end();await c.query('DROP SCHEMA IF EXISTS machine_logbook CASCADE; DROP SCHEMA IF EXISTS other_tenant_test CASCADE; DROP ROLE IF EXISTS machine_logbook_runtime;');c.release();await root.end();}
});
