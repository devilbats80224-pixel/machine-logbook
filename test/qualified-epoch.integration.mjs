import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {migrate,createStore} from '../shared/store.mjs';
import {requireQualifiedEpoch} from '../shared/qualified-epoch.mjs';

test('qualified nonempty production-shaped epoch install, runtime attestation, downgrade and drift rejection',async()=>{
 const url=new URL(process.env.LOGBOOK_TEST_DATABASE_URL??'');
 assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/logbook_ci');assert.equal(url.search,'');
 // CI service administrator can create roles. The exact migration requires
 // PG current_user postgres; the service's synthetic admin switches to a
 // disposable superuser named postgres if bootstrap used a different name.
 const admin=new pg.Pool({connectionString:url.href});
 const preflight=(await admin.query("SELECT current_user AS role,to_regnamespace('machine_logbook') IS NULL AS empty")).rows[0];
 assert.equal(preflight.empty,true,'Only a new disposable DB may run the exact qualified migration');
 const owner=await admin.connect();
 let runtime;
 try{
  if(preflight.role!=='postgres'){
   await owner.query("CREATE ROLE postgres SUPERUSER");
   await owner.query("SET ROLE postgres");
  }
  await owner.query("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE machine_logbook_runtime LOGIN PASSWORD 'synthetic-logbook-runtime-only';");
  const asOwner={connect:async()=>({query:(...args)=>owner.query(...args),release(){}}),query:(...args)=>owner.query(...args)};
  await migrate(asOwner);
  await owner.query(`GRANT USAGE ON SCHEMA machine_logbook TO machine_logbook_runtime;
   GRANT SELECT,INSERT,UPDATE ON machine_logbook.logbook_records,machine_logbook.logbook_invites TO machine_logbook_runtime;
   GRANT SELECT,INSERT,DELETE ON machine_logbook.logbook_sessions TO machine_logbook_runtime;
   CREATE POLICY runtime_records ON machine_logbook.logbook_records FOR ALL TO machine_logbook_runtime USING(true) WITH CHECK(true);
   CREATE POLICY runtime_invites ON machine_logbook.logbook_invites FOR ALL TO machine_logbook_runtime USING(true) WITH CHECK(true);
   CREATE POLICY runtime_sessions ON machine_logbook.logbook_sessions FOR ALL TO machine_logbook_runtime USING(true) WITH CHECK(true);`);
  const sql=await readFile(new URL('../migrations/record-epoch.sql',import.meta.url),'utf8');
  assert.equal(createHash('sha256').update(sql).digest('hex'),'91a7c7ec7edd30517373894ece718132542014296192a7d48764bda7492c3241');
  const db=new URL(url);
  db.username='machine_logbook_runtime';db.password='synthetic-logbook-runtime-only';
  runtime=new pg.Pool({connectionString:db.href});
  const native=createStore(runtime), values={model:'SYN',machine:'BEFORE',chamber:'Test',type:'保養',shift:'夜班',actions:['existing'],parts:[],eventAt:'2026-12-31T23:55'};
  const old=await native.addRecord(values,{role:'editor',label:'synthetic edit'});
  const before=await native.list();
  await assert.rejects(requireQualifiedEpoch(runtime));
  await owner.query(sql);await owner.query(sql);
  await requireQualifiedEpoch(runtime);
  const api=(await import('../api/logbook.mjs')).default;
  const invite=await native.addInvite({label:'fixture viewer',role:'viewer',days:1});
  const {session}=await native.redeem(invite.token);
  const keys=['LOGBOOK_PAGED_READS','LOGBOOK_DATABASE_URL','LOGBOOK_ORIGIN','LOGBOOK_LOCAL_ONLY'];
  const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  Object.assign(process.env,{LOGBOOK_DATABASE_URL:db.href,LOGBOOK_ORIGIN:'https://synthetic.invalid',LOGBOOK_LOCAL_ONLY:'1'});
  async function capability(){
   const r={writeHead(code,headers){this.code=code;this.headers=headers;},end(body){this.data=JSON.parse(body);}};
   await api({method:'GET',url:'/api/logbook?route=record-view',headers:{cookie:'__Host-logbook='+session}},r);
   assert.equal(r.headers['Cache-Control'],'private, no-store');
   return [r.code,r.data];
  }
  try{
   delete process.env.LOGBOOK_PAGED_READS;
   assert.deepEqual(await capability(),[200,{contract:1,mode:'legacy'}]);
   process.env.LOGBOOK_PAGED_READS='qualified-epoch-v1';
   assert.deepEqual(await capability(),[200,{contract:1,mode:'paged'}]);
   process.env.LOGBOOK_PAGED_READS='unrecognized';
   assert.equal((await capability())[0],503);
   delete process.env.LOGBOOK_PAGED_READS;
   assert.deepEqual(await capability(),[200,{contract:1,mode:'legacy'}]);
  }finally{for(const k of keys)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
  assert.deepEqual(await native.list(),before);
  await native.modify(old.id,'updates',{note:'legacy writer still active',status:'待驗證'},{role:'editor',label:'synthetic edit'});
  const epoch=(await owner.query('SELECT epoch FROM machine_logbook.logbook_record_epoch')).rows[0].epoch;
  assert.equal(epoch,'1');
  await assert.rejects(requireQualifiedEpoch(asOwner),/NOT_QUALIFIED/u);
  await owner.query('ALTER TABLE machine_logbook.logbook_records DISABLE TRIGGER logbook_records_epoch_delete');
  await assert.rejects(requireQualifiedEpoch(runtime),/NOT_QUALIFIED/u);
  await assert.rejects(owner.query(sql),/SIGNATURE_OR_PERMISSION_MISMATCH/u);
  await owner.query('ROLLBACK');
  assert.equal((await native.list())[0].updates[0].note,'legacy writer still active');
 }finally{
  await runtime?.end();await owner.query('RESET ROLE').catch(()=>{});owner.release();await admin.end();
 }
});
