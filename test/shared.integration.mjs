import test from 'node:test';
import assert from 'node:assert/strict';
import {setupShared} from './shared-fixture.mjs';
const entry={model:'DEMO FAMILY',machine:'TOOL-1',chamber:'PM-7',type:'換件',shift:'夜班',actions:['更換'],parts:['P-7'],eventAt:'2026-12-17T20:31'};
test('on PostgreSQL: shared invitation authorization, durable history, stale edits and immediate revocation',async()=>{
 const fixture=await setupShared();
 const {origin,pool,owner,editor,viewer}=fixture;
 const api=(path,{token,body,requestOrigin=origin}={})=>fetch(origin+'/api/shared/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json',Origin:requestOrigin}),...(token?{Cookie:token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const enter=async token=>{
   const response=await api('redeem',{body:{token}});
   assert.equal(response.status,204);
   const cookie=response.headers.get('set-cookie');
   assert.match(cookie,/^__Host-logbook=/);
   assert.match(cookie,/Secure; HttpOnly; SameSite=Strict/);
   assert.equal(cookie.includes(token),false);
   return cookie.split(';')[0];
 };
 try{
   assert.equal((await api('records')).status,401);
   assert.equal((await api('records',{body:entry})).status,401);
   assert.equal((await api('redeem',{body:{token:owner.token},requestOrigin:'https://outside.invalid'})).status,403);
   assert.equal((await api('redeem',{body:{token:'bad'}})).status,401);
   const own=await enter(owner.token), staff=await enter(editor.token), read=await enter(viewer.token);
   assert.equal((await api('invites',{token:staff})).status,403);
   const open=await api('invites',{token:own,body:{role:'editor',days:'unlimited',label:'示範不限期編輯'}});
   assert.equal(open.status,201);
   const openData=await open.json(), openToken=new URLSearchParams(new URL(openData.link).hash.slice(1)).get('invite');
   assert.equal(openData.expiresAt,null);
   assert.equal((await (await api('session',{token:await enter(openToken)})).json()).role,'editor');
   const managed=await (await api('invites',{token:own})).text();
   assert.equal(managed.includes(openToken),false);
   assert.equal((await api('invites',{token:own,body:{role:'owner',days:'unlimited',label:'不允許'}})).status,400);
   assert.equal((await api('invites',{token:own,body:{role:'viewer',days:null,label:'不允許'}})).status,400);

   assert.equal((await api('records',{token:read,body:entry})).status,403);
   assert.equal((await api('records',{token:staff,body:entry,requestOrigin:'https://outside.invalid'})).status,403);
   const saved=await api('records',{token:staff,body:{...entry,actor:'not the server actor'}});
   assert.equal(saved.status,201);
   const record=await saved.json();
   assert.equal(record.actor,'示範夜班');
   assert.equal((await (await api('records',{token:read})).json())[0].id,record.id);
   assert.equal((await api('records/'+record.id,{token:read})).status,404,'default route remains disabled');
   assert.equal((await api('record-facets',{token:read})).status,404,'default facet route remains disabled');
   const disabledSummary=await api('record-summaries',{token:read,body:{q:'合成'}});
   assert.equal(disabledSummary.status,404,'an authorized default handler must not expose legacy summary fallback');
   assert.equal(disabledSummary.headers.get('cache-control'),'private, no-store');
   assert.equal((await api('record-facets',{token:read,body:{scope:'entry',facet:'chamber'}})).status,404,'default POST facet route remains disabled');
   const url='records/'+record.id+'/';
   const changes=await Promise.all([api(url+'edit',{token:staff,body:{...entry,expectedRevision:0,actions:['修正 1']}}),api(url+'edit',{token:own,body:{...entry,expectedRevision:0,actions:['修正 2']}})]);
   assert.deepEqual(changes.map(v=>v.status).sort(),[201,409]);
   const patched=await (await api('records',{token:own})).json();
   assert.deepEqual(patched[0].revisions[0].previous.actions,['更換']);
   assert.equal((await api(url+'updates',{token:staff,body:{status:'已復機',note:'完成驗證'}})).status,201);
   assert.equal((await api(url+'archive',{token:staff,body:{expectedRevision:1}})).status,201);
   assert.equal((await api(url+'restore',{token:staff,body:{expectedRevision:2}})).status,403);
   assert.equal((await api(url+'restore',{token:own,body:{expectedRevision:2}})).status,201);
   const invite=await api('invites',{token:own,body:{label:'新讀者',role:'viewer',days:7}});
   assert.equal(invite.status,201);
   const issued=await invite.json();const u=new URL(issued.link);
   assert.equal(u.origin,origin);assert.equal(u.search,'');
   const issuedSecret=new URLSearchParams(u.hash.slice(1)).get('invite');
   const meta=await (await api('invites',{token:own})).text();
   assert.equal(meta.includes(issuedSecret),false);
   assert.equal((await api('invites/'+editor.id+'/revoke',{token:own,body:{}})).status,204);
   assert.equal((await api('records',{token:staff})).status,401);
   assert.equal((await api('redeem',{body:{token:editor.token}})).status,401);
   const all=await (await api('records',{token:own})).json();
   assert.equal(all[0].updates[0].note,'完成驗證');
   const hashes=await pool.query('SELECT token_hash FROM logbook_invites');
   assert.equal(hashes.rows.some(h=>h.token_hash===issuedSecret),false);
   assert.ok(hashes.rows.every(h=>/^[0-9a-f]{64}$/.test(h.token_hash)));
 }finally{await fixture.close();}
});

test('bounded record summaries keep global matching, Taipei date edges, stable ties and access controls',async()=>{
 const fixture=await setupShared({recordEpochPilot:true});
 const {origin,pool,viewer}=fixture;
 const endpoint=origin+'/api/shared/record-summaries';
 const posted=(data,cookie,requestOrigin=origin)=>fetch(endpoint,{method:'POST',
   headers:{Origin:requestOrigin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});
 try{
   const denied=await posted({});assert.equal(denied.status,401);assert.match(denied.headers.get('cache-control'),/private, no-store/);
   const redemption=await fetch(origin+'/api/shared/redeem',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({token:viewer.token})});
   assert.equal(redemption.status,204);
   const cookie=redemption.headers.get('set-cookie').split(';')[0];
   assert.equal((await posted({},cookie,'https://elsewhere.invalid')).status,403);
   const row=(n,eventAt,fields={})=>({
      id:'a1000000-0000-4000-8000-'+String(n).padStart(12,'0'),
      eventAt,created:'2027-01-01T00:00:00.000Z',actor:'示範夜班',model:'SYN-A',machine:'T-01',
      chamber:'SYN-新 Chamber',type:'保養',shift:'夜班',status:'待驗證',archived:false,
      actions:['例行確認'],parts:['FAKE-A-01'],updates:[],revisions:[],...fields
   });
   const localDec='2026-12-31T15:59:00.000Z',localJan='2026-12-31T16:00:00.000Z';
   const rows=[
     ...Array.from({length:210},(_,i)=>row(i+20,localDec)),
     row(7,localDec,{updates:[{note:'記錄 base pressure 狀況'}],revisions:[{previous:{notes:'不應隨清單送出'}}]}),
     row(6,localDec,{actions:['確認抽氣速度偏慢']}),row(5,localDec,{chamber:'另一欄',actions:['有真空紀錄']}),
     row(4,localJan,{model:'SYN-B',actions:['真空正常']}),
     row(3,localDec,{archived:true,actions:['有真空紀錄']})
   ];
   await pool.query('INSERT INTO logbook_records(id,created_at,doc) SELECT (x->>\'id\')::uuid,(x->>\'created\')::timestamptz,x FROM jsonb_array_elements($1::jsonb) x',[JSON.stringify(rows)]);
   const read=async data=>{
     const result=await posted(data,cookie);assert.equal(result.status,200);assert.match(result.headers.get('cache-control'),/private, no-store/);
     return result.json();
   };
   const december={q:'真空',archive:false,model:'SYN-A',chamber:'SYN-新 Chamber',dateFrom:'2026-12-31',dateTo:'2026-12-31',pageSize:1};
   const first=await read(december);
   assert.deepEqual(first.items,[],'all scanned recent candidates are unrelated; empty continuation is not exhaustion');
   assert.ok(first.nextCursor);
   const second=await read({...december,cursor:first.nextCursor});
   assert.deepEqual(second.items.map(r=>r.id),[rows.at(-5).id]);
   assert.equal(second.items[0].period,'2026-12');
   assert.equal(second.items[0].revisionCount,1);
   assert.equal(second.items[0].handoffCount,1);
   for(const name of ['actions','parts','revisions','updates','doc'])assert.equal(name in second.items[0],false);
   assert.ok(second.nextCursor);
   const third=await read({...december,cursor:second.nextCursor});
   assert.deepEqual(third.items.map(r=>r.id),[rows.at(-4).id]);
   assert.equal(third.nextCursor,null);
   assert.equal((await posted({...december,model:'SYN-B',cursor:second.nextCursor},cookie)).status,400);
   assert.equal((await posted({...december,cursor:'not-a-valid-cursor'},cookie)).status,400);
   assert.equal((await posted({dateFrom:'2026-02-30'},cookie)).status,400);
   assert.equal((await posted({pageSize:500},cookie)).status,400);
   const jan=await read({q:'fakea01',model:'SYN-B',dateFrom:'2027-01-01',dateTo:'2027-01-01'});
   assert.equal(jan.items[0].id,rows.at(-2).id);assert.equal(jan.items[0].period,'2027-01');
   const archived=await read({...december,archive:true});
   assert.equal(archived.items[0].id,rows.at(-1).id);assert.equal(archived.items[0].archived,true);
   await pool.query('UPDATE logbook_invites SET revoked_at=now() WHERE id=$1',[viewer.id]);
   const revoked=await posted(december,cookie);
   assert.equal(revoked.status,401);assert.match(revoked.headers.get('cache-control'),/private, no-store/);
 }finally{await fixture.close();}
});

test('on PostgreSQL: staged protected detail and facet reads are bounded, share auth and archived intent',async()=>{
 const fixture=await setupShared({recordReadPilot:true,recordEpochPilot:true,forbidFullList:true});
 const {origin,owner,editor,viewer}=fixture;
 const api=(path,token,body)=>fetch(origin+'/api/shared/'+path,{method:body===undefined?'GET':'POST',
  headers:{...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...(token?{Cookie:token}:{})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const enter=async t=>(await api('redeem',null,{token:t})).headers.get('set-cookie').split(';')[0];
 try{
  const own=await enter(owner.token),staff=await enter(editor.token),read=await enter(viewer.token);
  const add=async data=>{const res=await api('records',staff,data);assert.equal(res.status,201);return res.json();};
  const rec=await add({...entry,chamber:'PM-變體',eventAt:'2026-12-31T23:59',actions:['真空異常'],parts:['FIXTURE-1']});
  const other=await add({...entry,machine:'DEMO-2',chamber:'pm-變體',eventAt:'2027-01-01T00:00',parts:['FIXTURE-2']});
  const archived=await add({...entry,machine:'DEMO-3',chamber:'舊 Chamber',parts:['FIXTURE-3']});
  assert.equal((await api('records/'+rec.id+'/updates',staff,{status:'已復機',note:'合成交接'})).status,201);
  assert.equal((await api('records/'+archived.id+'/archive',staff,{expectedRevision:0})).status,201);
  const detailPath='records/'+rec.id;
  assert.equal((await api(detailPath)).status,401);
  const single=await api(detailPath,read);
  assert.equal(single.status,200);assert.equal(single.headers.get('cache-control'),'private, no-store');
  const record=await single.json();assert.equal(record.id,rec.id);assert.equal(record.eventAt,'2026-12-31T15:59:00.000Z');
  assert.deepEqual(record.parts,['FIXTURE-1']);assert.equal(record.updates[0].note,'合成交接');assert.equal(record.revisions.length,0);
  assert.equal((await api(detailPath+'/edit',read,{...entry,expectedRevision:0})).status,403);
  assert.equal((await api('records/'+archived.id,read)).status,404);
  assert.equal((await (await api('records/'+archived.id+'?archive=1',read)).json()).archived,true);
  assert.equal((await api(detailPath+'?archive=1',read)).status,404);
  assert.equal((await api('record-facets?archive=bad',read)).status,400);
  assert.equal((await api('record-facets?archive=1&archive=0',read)).status,400);
  assert.equal((await api('record-facets?archive=bad')).status,401);
  const act=await api('record-facets',read);assert.equal(act.status,200);
  assert.equal((await api('record-facets',read,{scope:'entry',facet:'chamber'})).status,404,'default paging must remain disabled');
  assert.equal(act.headers.get('cache-control'),'private, no-store');
  const active=await act.json();assert.deepEqual(Object.keys(active).sort(),['chambers','machines','models']);
  assert.deepEqual(new Set(active.chambers),new Set(['PM-變體','pm-變體']));
  assert.deepEqual((await (await api('record-facets?archive=1',read)).json()).chambers,['舊 Chamber']);
  assert.equal(JSON.stringify(active).includes('合成交接'),false);
  const list=await api('record-summaries',read,{dateFrom:'2026-12-31',dateTo:'2026-12-31',chamber:'PM-變體',q:'vacuum'});
  assert.deepEqual((await list.json()).items.map(r=>r.id),[rec.id]);
  assert.equal((await api('records',read)).status,503,'fixture must reject any full-list fallback');
  await fixture.pool.query(`INSERT INTO logbook_records (id,created_at,doc)
   SELECT md5('synthetic-facet-limit-'||g::text)::uuid,now(),
    jsonb_build_object('model','SYNTHETIC','machine','REF','chamber','g-'||g::text,'archived',false)
   FROM generate_series(1,1001) g`);
  const overflow=await api('record-facets',read);
  assert.equal(overflow.status,503,'oversized facet scope must not claim to be complete');
  const overflowBody=await overflow.json();assert.deepEqual(Object.keys(overflowBody),['error']);
  assert.equal(JSON.stringify(overflowBody).includes('g-'),false);
  assert.equal((await api('invites/'+viewer.id+'/revoke',own,{})).status,204);
  for(const path of [detailPath,'record-facets','records/'+archived.id+'?archive=1','record-facets?archive=bad']){
   const response=await api(path,read);assert.equal(response.status,401,path);assert.equal(response.headers.get('cache-control'),'private, no-store');
   assert.equal(Object.keys(await response.json()).join(','),'error');
  }
  assert.equal((await (await api('records/'+other.id,staff)).json()).id,other.id);
 }finally{await fixture.close();}
});

test('on PostgreSQL: opt-in collection epoch never skips, merges or duplicates records when a committed edit crosses a cursor',async()=>{
 const fixture=await setupShared({recordEpochPilot:true,forbidFullList:true});
 const {origin,owner,editor,viewer,pool}=fixture;
 const api=(path,token,body)=>fetch(origin+'/api/shared/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(token?{Cookie:token}:{})},body:JSON.stringify(body)});
 const enter=async t=>(await api('redeem',null,{token:t})).headers.get('set-cookie').split(';')[0];
 try{
  const own=await enter(owner.token),staff=await enter(editor.token),read=await enter(viewer.token);
  const make=async(m,day,chamber)=>{const res=await api('records',staff,{...entry,machine:m,eventAt:day,chamber,actions:['抽氣慢']});assert.equal(res.status,201);return res.json();};
  const out=await make('Z','2026-12-31T23:58','OTHER');
  const a=await make('A','2026-12-31T23:59','MATCH');
  const b=await make('B','2026-12-31T23:59','MATCH');
  const criteria={q:'vacuum',chamber:'MATCH',dateFrom:'2026-12-31',dateTo:'2027-01-01',pageSize:1};
  const summary=(extra={},who=read)=>api('record-summaries',who,{...criteria,...extra});
  const first=await (await summary()).json();assert.equal(first.items.length,1);assert.ok(first.nextCursor);
  const decode=Buffer.from(first.nextCursor,'base64url').toString('utf8');
  assert.match(decode,/[a-f0-9]{64}"\]$/u,'versioned cursor must contain an opaque snapshot fingerprint');
  assert.equal((await summary({chamber:'DIFFERENT',cursor:first.nextCursor})).status,400);
  const originalTail=await (await summary({cursor:first.nextCursor})).json();
  assert.deepEqual(new Set([...first.items,...originalTail.items].map(x=>x.id)),new Set([a.id,b.id]));
  assert.equal(originalTail.nextCursor,null);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows:[row]}=await client.query('SELECT doc FROM logbook_records WHERE id=$1 FOR UPDATE',[out.id]);
    await client.query('UPDATE logbook_records SET doc=$2 WHERE id=$1',[out.id,JSON.stringify({...row.doc,chamber:'MATCH',eventAt:'2026-12-31T16:00:00.000Z'})]);
    assert.deepEqual(await (await summary({cursor:first.nextCursor})).json(),originalTail,'uncommitted write remains invisible to both row scan and epoch');
    await client.query('ROLLBACK');
    assert.deepEqual(await (await summary({cursor:first.nextCursor})).json(),originalTail,'rollback must not advance the epoch');
  }finally{await client.query('ROLLBACK');client.release();}
  const edited=await api('records/'+out.id+'/edit',staff,{...entry,machine:'Z',chamber:'MATCH',eventAt:'2027-01-01T00:00',actions:['抽氣慢'],expectedRevision:0});
  assert.equal(edited.status,201);
  const old=await summary({cursor:first.nextCursor});
  assert.equal(old.status,409);assert.equal(old.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(await old.json(),{error:'清單已更新，請重新讀取',code:'SUMMARY_RESTART_REQUIRED'});
  const all=[];let after;
  do{const page=await summary(after?{cursor:after}:{});assert.equal(page.status,200);const j=await page.json();all.push(...j.items.map(x=>x.id));after=j.nextCursor;}while(after);
  assert.equal(all.length,3);assert.equal(all[0],out.id);
  assert.deepEqual(new Set(all),new Set([a.id,b.id,out.id]));
  assert.equal((await api('invites/'+viewer.id+'/revoke',own,{})).status,204);
  const denied=await summary({cursor:first.nextCursor});assert.equal(denied.status,401);assert.deepEqual(Object.keys(await denied.json()),['error']);
 }finally{await fixture.close();}
});

test('on PostgreSQL: epoch changes on all mutation classes and holds incomplete/unauthorized snapshots',async()=>{
 const before={run:null};
 const fixture=await setupShared({recordEpochPilot:true,forbidFullList:true,beforeEpochRead:store=>before.run?.(store)});
 const {origin,owner,editor,viewer,pool,schema}=fixture;
 const api=(path,token,body)=>fetch(origin+'/api/shared/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(token?{Cookie:token}:{})},body:JSON.stringify(body)});
 const enter=async t=>(await api('redeem',null,{token:t})).headers.get('set-cookie').split(';')[0];
 const readEpoch=async()=> +(await pool.query('SELECT epoch FROM logbook_record_epoch WHERE singleton')).rows[0].epoch;
 try{
  const own=await enter(owner.token),staff=await enter(editor.token),read=await enter(viewer.token);
  const {migrateRecordEpochPilot}=await import('../shared/store.mjs');
  await assert.rejects(migrateRecordEpochPilot({connect(){assert.fail('ordinary schema must not be contacted');}},'machine_logbook'));
  assert.equal(await readEpoch(),0);
  const put=await api('records',staff,{...entry,eventAt:'2026-12-17T01:00'});assert.equal(put.status,201);
  const r=await put.json();assert.equal(await readEpoch(),1);
  await migrateRecordEpochPilot(pool,schema);assert.equal(await readEpoch(),1,'idempotent migration cannot reset a live cursor');
  const update=async (kind,body,who=staff)=>api('records/'+r.id+'/'+kind,who,body);
  assert.equal((await update('edit',{...entry,expectedRevision:1})).status,409);assert.equal(await readEpoch(),1);
  assert.equal((await update('updates',{status:'已復機',note:'合成驗證'})).status,201);assert.equal(await readEpoch(),2);
  assert.equal((await update('archive',{expectedRevision:0})).status,201);assert.equal(await readEpoch(),3);
  assert.equal((await update('restore',{expectedRevision:1},own)).status,201);assert.equal(await readEpoch(),4);
  await pool.query(`INSERT INTO logbook_records (id,created_at,doc)
    SELECT md5('fixture-empty-page-'||g::text)::uuid,now(),
    jsonb_build_object('model','SYNTHETIC','machine','DEMO','chamber','Q','eventAt','2026-12-19T02:00:00.000Z',
      'actions',jsonb_build_array('other'))
    FROM generate_series(1,205) g`);
  assert.equal(await readEpoch(),5,'one SQL statement changes the epoch once');
  const q={q:'合成驗證',pageSize:1,archive:false};
  const readout=async extra=>api('record-summaries',read,{...q,...extra});
  const empty=await (await readout()).json();assert.deepEqual(empty.items,[]);assert.ok(empty.nextCursor);
  const tail=await (await readout({cursor:empty.nextCursor})).json();assert.deepEqual(tail.items.map(x=>x.id),[r.id]);
  assert.equal((await update('updates',{status:'已復機',note:'合成新追蹤'})).status,201);assert.equal(await readEpoch(),6);
  const staleEmpty=await readout({cursor:empty.nextCursor});assert.equal(staleEmpty.status,409);assert.equal((await staleEmpty.json()).code,'SUMMARY_RESTART_REQUIRED');
  before.run=async store=>{before.run=null;assert.equal(await store.revoke(viewer.id),true);};
  const racing=await readout();assert.equal(racing.status,401,'revocation between old preflight and candidate query must be rechecked in snapshot');
  assert.deepEqual(Object.keys(await racing.json()),['error']);
 }finally{await fixture.close();}
});

test('on PostgreSQL: pilot may not fall back to legacy paging when its schema is absent',async()=>{
 const fixture=await setupShared({recordEpochPilot:true,migrateEpoch:false});
 const {origin,viewer}=fixture;
 const api=(path,token,body)=>fetch(origin+'/api/shared/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(token?{Cookie:token}:{})},body:JSON.stringify(body)});
 try{
  const cookie=(await api('redeem',null,{token:viewer.token})).headers.get('set-cookie').split(';')[0];
  const result=await api('record-summaries',cookie,{q:'fixture'});
  assert.equal(result.status,503);
  assert.deepEqual(Object.keys(await result.json()),['error']);
 }finally{await fixture.close();}
});

test('on PostgreSQL: least-privilege runtime writes can advance epoch without raw stamp or trigger privileges',async()=>{
 const fixture=await setupShared();
 const {pool,schema,origin,editor}=fixture;
 const {default:pg}=await import('pg');
 const {createStore,migrateRecordEpochPilot}=await import('../shared/store.mjs');
 const role=schema+'_reader_writer', stranger=schema+'_untrusted';
 const writerOwner=schema+'_epoch_bump', readerOwner=schema+'_epoch_lookup', otherSchema=schema+'_other';
 const url=new URL(process.env.LOGBOOK_TEST_DATABASE_URL);
 let runtime,untrusted;
 const cachedOnly='fixture-password-not-a-user-secret';
 try{
  for(const name of [role,stranger])
   await pool.query(`CREATE ROLE ${name} LOGIN PASSWORD 'fixture-password-not-a-user-secret' NOCREATEDB NOCREATEROLE NOINHERIT`);
  await pool.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role},${stranger};
   GRANT SELECT ON ${schema}.logbook_invites,${schema}.logbook_sessions TO ${role};
   GRANT SELECT,INSERT,UPDATE ON ${schema}.logbook_records TO ${role};
   CREATE POLICY fixture_invite_read ON logbook_invites FOR SELECT TO ${role} USING (true);
   CREATE POLICY fixture_session_read ON logbook_sessions FOR SELECT TO ${role} USING (true);
   CREATE POLICY fixture_runtime_records ON logbook_records FOR ALL TO ${role} USING (true) WITH CHECK (true)`);
  const connect=name=>{const u=new URL(url);u.username=name;u.password=cachedOnly;return new pg.Pool({connectionString:u.href,max:1});};
  runtime=connect(role);untrusted=connect(stranger);
  const response=await fetch(origin+'/api/shared/redeem',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
   body:JSON.stringify({token:editor.token})});
  assert.equal(response.status,204);
  const session=response.headers.get('set-cookie').split(';')[0].split('=')[1];
  const store=createStore(runtime,schema),actor=await store.identity(session);
  assert.equal(actor.role,'editor');
  const old=await store.addRecord(entry,actor);assert.ok(old.id,'least-privilege legacy write must pass');
  await migrateRecordEpochPilot(pool,schema);
  // The fixed functions work without owner/superuser rights on any record,
  // invite or session. These test-only principals cannot log in.
  for(const principal of [writerOwner,readerOwner])
   await pool.query(`CREATE ROLE ${principal} NOLOGIN NOCREATEROLE NOCREATEDB NOINHERIT`);
  await pool.query(`GRANT USAGE ON SCHEMA ${schema} TO ${writerOwner},${readerOwner};
   GRANT SELECT (singleton,epoch) ON ${schema}.logbook_record_epoch TO ${writerOwner},${readerOwner};
   GRANT UPDATE (epoch) ON ${schema}.logbook_record_epoch TO ${writerOwner};
   ALTER FUNCTION ${schema}.bump_logbook_record_epoch() OWNER TO ${writerOwner};
   ALTER FUNCTION ${schema}.logbook_record_page_stamp(text) OWNER TO ${readerOwner}`);
  for(const principal of [writerOwner,readerOwner]){
   const {rows:[privilege]}=await pool.query("SELECT has_table_privilege($1,$2,'SELECT,UPDATE') AS read_records",[principal,schema+'.logbook_records']);
   assert.equal(privilege.read_records,false);
  }
  // This is the historically broken INVOKER write: no epoch-table rights.
  const newRecord=await store.addRecord({...entry,machine:'EPOCH-FIXTURE'},actor);
  assert.ok(newRecord.id);
  assert.equal((await pool.query('SELECT epoch FROM logbook_record_epoch')).rows[0].epoch,'1');
  await assert.rejects(runtime.query(`SELECT * FROM ${schema}.logbook_record_epoch`),{code:'42501'});
  await assert.rejects(runtime.query(`UPDATE ${schema}.logbook_record_epoch SET epoch=999`),{code:'42501'});
  await assert.rejects(runtime.query(`CREATE TABLE ${schema}.not_granted(i int)`),{code:'42501'});
  await assert.rejects(runtime.query(`SELECT ${schema}.bump_logbook_record_epoch()`),{code:'42501'});
  await assert.rejects(runtime.query(`SELECT ${schema}.logbook_record_page_stamp('q')`),{code:'42501'});
  await assert.rejects(untrusted.query(`SELECT ${schema}.logbook_record_page_stamp('q')`),{code:'42501'});
  // Synthetic analog of narrowly reviewed service permission, not applied by
  // the pilot migrator. The reader returns only an opaque fingerprint.
  await pool.query(`GRANT EXECUTE ON FUNCTION ${schema}.logbook_record_page_stamp(text) TO ${role}`);
  assert.equal((await runtime.query(`SELECT ${schema}.logbook_record_page_stamp('outside-this-collection') AS key`)).rows[0].key,null);
  await assert.rejects(runtime.query(`SELECT epoch FROM ${schema}.logbook_record_epoch`),{code:'42501'});
  await store.modify(newRecord.id,'updates',{status:'已復機',note:'合成驗證'},actor);
  assert.equal((await pool.query('SELECT epoch FROM logbook_record_epoch')).rows[0].epoch,'2');
  const {items,nextCursor}=await store.epochSummaries(session,{pageSize:1});
  assert.equal(items.length,1);assert.ok(nextCursor);
  const caller=await runtime.connect();
  try{
   await caller.query('BEGIN');
   // Caller-controlled temp table names must not change the function's target.
   await caller.query('CREATE TEMP TABLE logbook_record_epoch(singleton boolean,epoch bigint); CREATE TEMP TABLE changed_records(id integer)');
   await caller.query('INSERT INTO logbook_record_epoch VALUES (true,9000)');
   await caller.query('SET LOCAL search_path TO pg_temp,pg_catalog');
   await caller.query(`UPDATE ${schema}.logbook_records SET doc=doc WHERE id=$1`,[newRecord.id]);
   assert.equal((await caller.query('SELECT epoch FROM pg_temp.logbook_record_epoch')).rows[0].epoch,'9000');
   await caller.query('COMMIT');
  }finally{await caller.query('ROLLBACK');caller.release();}
  assert.equal((await pool.query('SELECT epoch FROM logbook_record_epoch')).rows[0].epoch,'3');
  // Even a privileged fixture binding to an unrelated table must not work.
  await pool.query('CREATE TABLE off_target_fixture (id integer)');
  await pool.query(`CREATE TRIGGER logbook_records_epoch_insert AFTER INSERT ON off_target_fixture
    REFERENCING NEW TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION ${schema}.bump_logbook_record_epoch()`);
  await assert.rejects(pool.query('INSERT INTO off_target_fixture VALUES (1)'),/unexpected logbook epoch trigger target/u);
  await pool.query(`CREATE SCHEMA ${otherSchema}; CREATE TABLE ${otherSchema}.logbook_records(id integer);
   CREATE TRIGGER logbook_records_epoch_insert AFTER INSERT ON ${otherSchema}.logbook_records
   REFERENCING NEW TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION ${schema}.bump_logbook_record_epoch()`);
  await assert.rejects(pool.query(`INSERT INTO ${otherSchema}.logbook_records VALUES (1)`),/unexpected logbook epoch trigger target/u);
  assert.equal((await pool.query('SELECT epoch FROM logbook_record_epoch')).rows[0].epoch,'3');
 }finally{
  if(runtime)await runtime.end();if(untrusted)await untrusted.end();
  await fixture.close();
  const admin=new pg.Pool({connectionString:url.href,max:1});
  try{await admin.query(`DROP SCHEMA IF EXISTS ${otherSchema} CASCADE; DROP ROLE IF EXISTS ${role}, ${stranger}, ${writerOwner}, ${readerOwner}`);}finally{await admin.end();}
 }
});

test('on PostgreSQL: opt-in lean detail, exact revision-linked lazy history and churn do not download the whole log',async()=>{
 const f=await setupShared({recordReadPilot:true,recordEpochPilot:true,recordHistoryPilot:true});
 const {origin,pool,owner,editor,viewer}=f;
 const api=(path,token,body)=>fetch(origin+'/api/shared/'+path,{method:body===undefined?'GET':'POST',
  headers:{...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...(token?{Cookie:token}:{})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const enter=async t=>(await api('redeem',null,{token:t})).headers.get('set-cookie').split(';')[0];
 try{
  const own=await enter(owner.token),staff=await enter(editor.token),read=await enter(viewer.token);
  const create=await api('records',staff,entry);assert.equal(create.status,201);
  const r=await create.json(),path='records/'+r.id;
  const updates=Array.from({length:220},(_,i)=>({at:'2026-12-17T10:00:00Z',status:'已復機',actor:'fixture',note:'筆 '+(i+1)+' '+('X'.repeat(480))}));
  const revisions=Array.from({length:145},(_,i)=>({at:'2026-12-17T10:00:00Z',kind:'edit',actor:'fixture',previous:{...entry,actions:['過去操作 '+(i+1)]}}));
  await pool.query('UPDATE logbook_records SET doc=$2 WHERE id=$1',[r.id,JSON.stringify({...r,updates,revisions})]);
  const old=await api('records',read);const heavy=await old.text();assert.ok(heavy.length>100000);
  const first=await api(path,read);assert.equal(first.status,200);
  assert.equal(first.headers.get('cache-control'),'private, no-store');
  const text=await first.text(),detail=JSON.parse(text);assert.ok(text.length<1400,'detail must not embed past edits and handoff bodies');
  assert.equal(detail.expectedRevision,145);assert.equal(detail.handoffCount,220);
  assert.deepEqual(detail.actions,r.actions);assert.deepEqual(detail.parts,r.parts);
  assert.equal(detail.updates,undefined);assert.equal(detail.revisions,undefined);
  assert.equal(typeof detail.historyLinks.revision,'string');assert.equal(typeof detail.historyLinks.handoff,'string');
  const page=(kind,cursor,extra='',who=read,target=path)=>api(target+'/history?kind='+kind+'&cursor='+encodeURIComponent(cursor)+extra,who);
  const history=await page('revision',detail.historyLinks.revision);
  assert.equal(history.status,200);const one=await history.json();assert.equal(one.items.length,20);
  assert.deepEqual(one.items.map(x=>x.ordinal),Array.from({length:20},(_,i)=>145-i));
  assert.equal(one.items[0].entry.previous.actions[0],'過去操作 145');
  const handoff=await (await page('handoff',detail.historyLinks.handoff)).json();
  assert.deepEqual(handoff.items.map(x=>x.ordinal),Array.from({length:20},(_,i)=>220-i));
  assert.equal(handoff.items[0].entry.note,updates.at(-1).note);
  assert.equal((await page('handoff',detail.historyLinks.revision)).status,400);
  assert.equal((await page('revision',detail.historyLinks.revision,'&archive=1')).status,400);
  assert.equal((await page('revision',detail.historyLinks.revision,'',read,'records/42966ea0-7ac7-4618-8b64-1fce16cb0cb0')).status,400);
  assert.equal((await page('revision',detail.historyLinks.revision,'&pageSize=25')).status,400);
  const seen=[];let after=detail.historyLinks.revision;
  while(after){const p=await page('revision',after);assert.equal(p.status,200);const v=await p.json();assert.ok(v.items.length<=20);seen.push(...v.items.map(x=>x.ordinal));after=v.nextCursor;}
  assert.deepEqual(seen,Array.from({length:145},(_,i)=>145-i));
  await api(path+'/updates',staff,{status:'已復機',note:'新交接'});
  const stale=await page('handoff',handoff.nextCursor);assert.equal(stale.status,409);
  assert.deepEqual(await stale.json(),{error:'清單已更新，請重新讀取',code:'SUMMARY_RESTART_REQUIRED'});
  const latest=await (await api(path,read)).json();assert.equal(latest.handoffCount,221);assert.equal(latest.expectedRevision,145);
  const newHandoff=await (await page('handoff',latest.historyLinks.handoff)).json();
  assert.equal(newHandoff.items[0].ordinal,221);
  assert.equal(newHandoff.items[0].entry.note,'新交接');
  const miniEdit={at:'2026-12-17T10:00:00Z',kind:'edit',actor:'fixture',
   previous:{...entry,actions:Array.from({length:23},()=>('H'.repeat(600)))}};
  const rich=Array.from({length:8},()=>miniEdit);
  await pool.query("UPDATE logbook_records SET doc=jsonb_set(doc,'{revisions}',$2::jsonb) WHERE id=$1",[r.id,JSON.stringify(rich)]);
  const richDetail=await (await api(path,read)).json();assert.equal(richDetail.expectedRevision,8);
  let upper=richDetail.historyLinks.revision;const richOrdinals=[];let pages=0;
  while(upper){
   const response=await page('revision',upper);assert.equal(response.status,200);
   const body=await response.text();assert.ok(Buffer.byteLength(body)<48*1024);
   const chunk=JSON.parse(body);assert.ok(chunk.items.length<8);pages++;
   for(const e of chunk.items){richOrdinals.push(e.ordinal);assert.deepEqual(e.entry,miniEdit);}
   upper=chunk.nextCursor;
  }
  assert.ok(pages>1);assert.deepEqual(richOrdinals,[8,7,6,5,4,3,2,1]);
  const archive=await api(path+'/archive',staff,{expectedRevision:richDetail.expectedRevision});assert.equal(archive.status,201);
  assert.equal((await api(path,read)).status,404);
  const obsoleteActive=await page('revision',richDetail.historyLinks.revision);assert.equal(obsoleteActive.status,409);
  const arch=await (await api(path+'?archive=1',read)).json();assert.equal(arch.archived,true);
  const newest=(await (await page('revision',arch.historyLinks.revision,'&archive=1')).json()).items[0];
  assert.equal(newest.entry.kind,'archive');assert.equal(newest.ordinal,9);
  const oversize={...miniEdit,previous:{...miniEdit.previous,actions:['Z'.repeat(50000)]}};
  await pool.query("UPDATE logbook_records SET doc=jsonb_set(doc,'{revisions}',$2::jsonb) WHERE id=$1",[r.id,JSON.stringify([oversize])]);
  const oversizedDetail=await (await api(path+'?archive=1',read)).json();
  const held=await page('revision',oversizedDetail.historyLinks.revision,'&archive=1');
  assert.equal(held.status,503);assert.deepEqual(Object.keys(await held.json()),['error']);
  console.log('History fixture: existing body '+Buffer.byteLength(heavy)+' bytes; opt-in detail '+Buffer.byteLength(text)+' bytes; bounded long-entry pages '+pages+'.');
  await api('invites/'+viewer.id+'/revoke',own,{});
  for(const denied of [await api(path,read),await page('handoff',latest.historyLinks.handoff)]){
   assert.equal(denied.status,401);assert.equal(denied.headers.get('cache-control'),'private, no-store');assert.deepEqual(Object.keys(await denied.json()),['error']);
  }
 }finally{await f.close();}
});

test('on PostgreSQL: opt-in paged facets preserve global Chamber options without narrowing to Taipei date filters',async()=>{
 const race={run:null};
 const f=await setupShared({recordReadPilot:true,recordEpochPilot:true,recordFacetPagingPilot:true,forbidFullList:true,beforeFacetRead:store=>race.run?.(store)});
 const {origin,owner,viewer,pool}=f;
 const api=(route,session,body)=>fetch(origin+'/api/shared/'+route,{method:body===undefined?'GET':'POST',
  headers:{...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...(session?{Cookie:session}:{})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})});
 const enter=async t=>(await api('redeem',null,{token:t})).headers.get('set-cookie').split(';')[0];
 try{
  const read=await enter(viewer.token),own=await enter(owner.token);
  await pool.query(`INSERT INTO logbook_records(id,created_at,doc)
     SELECT md5('facet-pilot:'||g)::uuid,now(),
      jsonb_build_object('model','DEMO', 'machine','TOOL-'||g,
        'chamber','CH-'||lpad(g::text,4,'0'),'archived',false,
        'eventAt','2026-12-31T15:59:00.000Z')
     FROM generate_series(1,1050) AS g`);
  const extra=async (key,chamber,archived,eventAt)=>pool.query(`INSERT INTO logbook_records(id,created_at,doc) VALUES
     (md5($1)::uuid,now(),jsonb_build_object('model','DEMO','machine',$1::text,'chamber',$2::text,
       'archived',$3::boolean,'eventAt',$4::text))`,[key,chamber,archived,eventAt]);
  await extra('UPPER','PM-Case',false,'2026-12-31T15:59:00.000Z');
  await extra('LOWER','pm-Case',false,'2026-12-31T16:00:00.000Z');
  await extra('DUPLICATE','PM-Case',false,'2026-12-31T16:00:00.000Z');
  await extra('ARCHIVE','ARCHIVE-ONLY',true,'2026-12-31T16:00:00.000Z');
  await extra('STATIC','A',true,'2026-12-31T16:00:00.000Z');
  assert.equal((await api('record-facets',read)).status,503,'unpaged protected facet list previously fails past 1000 values');
  const entryOpts={scope:'entry',facet:'chamber'};
  const options=(body,w=read)=>api('record-facets',w,body);
  const all=[];let cursor,firstCursor,requests=0;
  do{
   const reply=await options(cursor?{...entryOpts,cursor}:entryOpts);requests++;
   assert.equal(reply.status,200);assert.equal(reply.headers.get('cache-control'),'private, no-store');
   const page=await reply.json();assert.ok(page.items.length<=40);assert.ok(page.items.every(x=>typeof x==='string'));
   assert.deepEqual(Object.keys(page).sort(),['items','nextCursor']);
   all.push(...page.items);cursor=page.nextCursor;firstCursor??=cursor;
  }while(cursor);
  assert.equal(all.length,new Set(all).size);
  assert.equal(all.length,1057);assert.equal(requests,27);
  for(const v of ['ARCHIVE-ONLY','PM-Case','pm-Case','A','B','C','共用'])assert.ok(all.includes(v),v);
  const filter=(body={})=>({scope:'filter',facet:'chamber',...body});
  assert.deepEqual((await (await options(filter({prefix:'PM-'}))).json()).items,['PM-Case']);
  assert.deepEqual((await (await options(filter({prefix:'pm-'}))).json()).items,['pm-Case']);
  assert.deepEqual((await (await options(filter({archive:true,prefix:'ARCH'}))).json()).items,['ARCHIVE-ONLY']);
  assert.deepEqual((await (await options(filter({archive:false,prefix:'ARCH'}))).json()).items,[]);
  assert.deepEqual((await (await options(filter({prefix:'CH-%'}))).json()).items,[]);
  const records=await api('record-summaries',read,{dateFrom:'2026-12-31',dateTo:'2026-12-31',chamber:'pm-Case'});
  assert.deepEqual((await records.json()).items,[],'Taipei next-day record does not match the filtered day but remains a facet choice');
  for(const bad of [{...entryOpts,archive:false},{...entryOpts,prefix:'ARCH'},
   filter({dateFrom:'2026-12-31'}),filter({q:'vacuum'}),filter({prefix:null}),filter({cursor:firstCursor})])
   assert.equal((await options(bad)).status,400);
  await extra('CHURN','CH-0000',false,'2026-12-31T16:00:00.000Z');
  const stale=await options({...entryOpts,cursor:firstCursor});assert.equal(stale.status,409);
  assert.deepEqual(await stale.json(),{error:'清單已更新，請重新讀取',code:'SUMMARY_RESTART_REQUIRED'});
  assert.ok((await (await options(entryOpts)).json()).items.includes('CH-0000'));
  assert.ok((await (await options(filter({facet:'machine',prefix:'TOOL-104'}))).json()).items.includes('TOOL-1040'));
  race.run=async store=>{race.run=null;assert.equal(await store.revoke(viewer.id),true);};
  const racing=await options({bad:true});
  assert.equal(racing.status,401,'read must recheck authorization inside its version snapshot');
  assert.equal(racing.headers.get('cache-control'),'private, no-store');
  for(const body of [entryOpts,{...entryOpts,cursor:firstCursor},{bad:true}]){
   const denied=await options(body);assert.equal(denied.status,401);assert.deepEqual(Object.keys(await denied.json()),['error']);
  }
 }finally{await f.close();}
});

test('optional owner password uses existing owner session and never changes invite access or bypasses owner revocation',async()=>{
 const {createHash}=await import('node:crypto');
 const password='A'.repeat(43), ownerPasswordHash=createHash('sha256').update(password).digest('hex');
 const fixture=await setupShared({ownerPasswordHash});
 const disabled=await setupShared();
 const request=(f,route,body,token,origin=f.origin)=>fetch(f.origin+'/api/shared/'+route,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...(token?{Cookie:token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
   assert.deepEqual(await (await request(disabled,'owner-login')).json(),{enabled:false});
   assert.deepEqual(await (await request(fixture,'owner-login')).json(),{enabled:true});
   assert.equal((await request(disabled,'owner-login',{password})).status,404);
   assert.equal((await request(disabled,'redeem',{token:disabled.owner.token})).status,204);
   assert.equal((await request(fixture,'owner-login',{password:'B'.repeat(43)})).status,401);
   assert.equal((await request(fixture,'owner-login',{password:fixture.editor.token})).status,401);
   assert.equal((await request(fixture,'owner-login',{password},undefined,'https://outside.invalid')).status,403);
   assert.equal((await request(fixture,'records')).status,401);
   const response=await request(fixture,'owner-login',{password});
   assert.equal(response.status,204);const cookie=response.headers.get('set-cookie');
   assert.match(cookie,/Secure; HttpOnly; SameSite=Strict/);
   assert.equal(cookie.includes(password),false);
   const session=cookie.split(';')[0];
   assert.equal((await (await request(fixture,'session',undefined,session)).json()).role,'owner');
   const unlimited=await request(fixture,'invites',{label:'test unlimited',role:'viewer',days:'unlimited'},session);
   assert.equal(unlimited.status,201);const invite=new URLSearchParams(new URL((await unlimited.json()).link).hash.slice(1)).get('invite');
   const coworker=await request(fixture,'redeem',{token:invite});
   assert.equal(coworker.status,204);const member=coworker.headers.get('set-cookie').split(';')[0];
   assert.equal((await request(fixture,'invites',undefined,member)).status,403);
   const bounds=await fixture.pool.query("SELECT count(*)::int AS n FROM logbook_sessions s JOIN logbook_invites i ON s.invite_id=i.id WHERE i.role='owner' AND s.expires_at<=i.expires_at AND s.expires_at<=now()+interval '7 days'");
   assert.equal(bounds.rows[0].n,1);
   await fixture.pool.query('UPDATE logbook_invites SET revoked_at=now() WHERE id=$1',[fixture.owner.id]);
   assert.equal((await request(fixture,'owner-login',{password})).status,401);
   assert.equal((await request(fixture,'session',undefined,session)).status,401);
   assert.equal((await request(fixture,'session',undefined,member)).status,200);
   await fixture.pool.query("UPDATE logbook_invites SET revoked_at=NULL,expires_at=now()-interval '1 second' WHERE id=$1",[fixture.owner.id]);
   assert.equal((await request(fixture,'owner-login',{password})).status,401);
 }finally{await Promise.all([fixture.close(),disabled.close()]);}
});

test('bounded authenticated summaries and history preserve separate consumable names without exposing rows in list',async()=>{
 const f=await setupShared({recordReadPilot:true,recordEpochPilot:true,recordHistoryPilot:true,recordFacetPagingPilot:true,forbidFullList:true});
 try{
  const request=(cookie)=>(path,{method='GET',body}={})=>fetch(f.origin+'/api/shared/'+path,{method,
   headers:{...(body===undefined?{}:{Origin:f.origin,'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const redemption=await request()('redeem',{method:'POST',body:{token:f.editor.token}});
  assert.equal(redemption.status,204);
  const fetchEditor=request(redemption.headers.get('set-cookie').split(';')[0]);
  const partItems=[{number:'SYN-42',name:'合成密封件'},{number:'',name:'合成專屬無塵布'}];
  const create=await fetchEditor('records',{method:'POST',body:{model:'SYN-Parts',machine:'SYN-Name-42',chamber:'A',type:'換件',actions:['合成操作'],partItems}});
  assert.equal(create.status,201);const row=await create.json();assert.deepEqual(row.parts,['SYN-42']);
  const criteria={q:'合成專屬無塵布',archive:false,model:'SYN-Parts',pageSize:10};
  assert.equal((await request()('record-summaries',{method:'POST',body:criteria})).status,401);
  assert.equal((await request()('records/'+row.id)).status,401);
  const list=await fetchEditor('record-summaries',{method:'POST',body:criteria});
  assert.equal(list.status,200);assert.match(list.headers.get('cache-control'),/private, no-store/);
  const result=await list.json();assert.deepEqual(result.items.map(x=>x.id),[row.id]);
  assert.equal(result.items[0].partCount,2);assert.equal(result.items[0].actionCount,1);
  assert.equal(result.items[0].handoffCount,0);assert.equal(result.items[0].revisionCount,0);
  for(const x of ['partItems','parts','actions','updates','revisions','doc'])assert.equal(Object.hasOwn(result.items[0],x),false);
  const detail=await (await fetchEditor('records/'+row.id)).json();
  assert.deepEqual(detail.partItems,partItems);assert.deepEqual(detail.parts,['SYN-42']);
  assert.equal(detail.expectedRevision,0);assert.equal(detail.handoffCount,0);
  const edited=[{number:'SYN-42',name:'更正密封件'},{number:'',name:'合成專屬無塵布'}];
  const change=await fetchEditor('records/'+row.id+'/edit',{method:'POST',body:{...row,expectedRevision:0,partItems:edited}});
  assert.equal(change.status,201);
  const after=await (await fetchEditor('records/'+row.id)).json();
  assert.deepEqual(after.partItems,edited);assert.equal(after.expectedRevision,1);
  const cursor=after.historyLinks.revision;assert.ok(cursor);
  const history=await fetchEditor('records/'+row.id+'/history?kind=revision&cursor='+encodeURIComponent(cursor));
  assert.equal(history.status,200);const previous=(await history.json()).items[0].entry.previous;
  assert.deepEqual(previous.partItems,partItems);assert.deepEqual(previous.parts,['SYN-42']);
  // Independent read-only invite sees exact bounded detail, cannot mutate.
  const viewer=await request()('redeem',{method:'POST',body:{token:f.viewer.token}});
  assert.equal(viewer.status,204);const fetchViewer=request(viewer.headers.get('set-cookie').split(';')[0]);
  assert.deepEqual((await (await fetchViewer('records/'+row.id)).json()).partItems,edited);
  assert.equal((await fetchViewer('records/'+row.id+'/edit',{method:'POST',body:{...row,expectedRevision:1,partItems:edited}})).status,403);
 }finally{await f.close();}
});

test('owner-only permanent removal erases archived contents and excludes every read lane',async()=>{
 const f=await setupShared({recordReadPilot:true,recordEpochPilot:true,recordHistoryPilot:true,recordFacetPagingPilot:true});
 const api=(path,token,body)=>fetch(f.origin+'/api/shared/'+path,{method:body===undefined?'GET':'POST',
  headers:{...(token?{Cookie:token}:{}),...(body===undefined?{}:{Origin:f.origin,'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const enter=async invite=>(await api('redeem',null,{token:invite.token})).headers.get('set-cookie').split(';')[0];
 try{
  const owner=await enter(f.owner),editor=await enter(f.editor),viewer=await enter(f.viewer);
  const made=await api('records',owner,{...entry,model:'SYN-PURGE-UNIQUE',machine:'SYN-PURGE-MACHINE',actions:['SYN-PURGE-BODY']});
  assert.equal(made.status,201);const r=await made.json(),base='records/'+r.id;
  const purge={expectedRevision:1,confirmPermanent:true};
  assert.equal((await api(base+'/purge',owner,{...purge,expectedRevision:0})).status,409);
  assert.equal((await api(base+'/archive',editor,{expectedRevision:0})).status,201);
  for(const who of [editor,viewer])assert.equal((await api(base+'/purge',who,purge)).status,403);
  assert.equal((await api(base+'/purge',null,purge)).status,401);
  assert.equal((await api(base+'/purge',owner,{expectedRevision:1})).status,400);
  assert.equal((await api(base+'/purge',owner,{...purge,expectedRevision:0})).status,409);
  assert.equal((await api(base+'?archive=1',owner)).status,200);
  assert.equal((await api(base+'/purge',owner,purge)).status,201);
  const {rows}=await f.pool.query('SELECT doc FROM logbook_records WHERE id=$1',[r.id]);
  assert.deepEqual(Object.keys(rows[0].doc).sort(),['id','purged','purgedAt']);
  assert.equal(rows[0].doc.purged,true);
  assert.equal((await api(base+'/restore',owner,{expectedRevision:1})).status,404);
  assert.equal((await api(base+'/edit',owner,{...entry,expectedRevision:1})).status,404);
  assert.equal((await api(base+'/purge',owner,purge)).status,404);
  for(const archive of [false,true]){
   assert.equal((await api(base+'?archive='+(archive?1:0),owner)).status,404);
   const summaries=await api('record-summaries',owner,{archive,q:'SYN-PURGE',pageSize:10});
   assert.equal(summaries.status,200);assert.deepEqual((await summaries.json()).items,[]);
   const facets=await api('record-facets?archive='+(archive?1:0),owner);
   assert.equal(facets.status,200);assert.equal((await facets.text()).includes('SYN-PURGE'),false);
  }
  assert.deepEqual(await (await api('records',owner)).json(),[]);
  assert.equal((await api('invites/'+f.editor.id+'/revoke',owner,{})).status,204);
  assert.equal((await api(base+'/restore',editor,{expectedRevision:1})).status,401);
 }finally{await f.close();}
});
