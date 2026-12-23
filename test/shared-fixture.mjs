import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createStore,migrate,migrateRecordEpochPilot} from '../shared/store.mjs';
import {buildHandler} from '../shared/http.mjs';

export async function setupShared({legacy=false,recordReadPilot=false,recordEpochPilot=false,recordHistoryPilot=false,recordFacetPagingPilot=false,migrateEpoch=recordEpochPilot,forbidFullList=false,beforeEpochRead,beforeFacetRead,ownerPasswordHash}={}){
 const uri=new URL(process.env.LOGBOOK_TEST_DATABASE_URL??'');
 if(uri.hostname!=='127.0.0.1'||uri.pathname!=='/logbook_ci'||uri.search)throw Error('integration tests need a disposable local logbook_ci PostgreSQL');
 const schema='test_'+randomUUID().replaceAll('-','');
 const control=new pg.Pool({connectionString:uri.href,max:1});
 await control.query('CREATE SCHEMA '+schema);
 const pool=new pg.Pool({connectionString:uri.href,options:'-c search_path='+schema,max:4});
 if(legacy)await pool.query(readFileSync(new URL("./fixtures/logbook-old-invite-schema.sql",import.meta.url),"utf8"));
 else await migrate(pool,schema);
 const store=createStore(pool,schema);
 const owner=await store.addInvite({label:'示範管理',role:'owner',days:7},true);
 const editor=await store.addInvite({label:'示範夜班',role:'editor',days:7});
 const viewer=await store.addInvite({label:'示範訪客',role:'viewer',days:7});
 if(legacy)await migrate(pool,schema);
 if(migrateEpoch)await migrateRecordEpochPilot(pool,schema);
 const assets={'/':'index.html','/app.mjs':'app.mjs','/core.mjs':'core.mjs','/style.css':'style.css'};
 let handler;
 const server=createServer((req,res)=>{
   const path=new URL(req.url,'http://127.0.0.1').pathname;
   if(path.startsWith('/api/shared/')){handler(req,res);return;}
   if(!assets[path]){res.writeHead(404).end();return;}
   const name=assets[path];
   res.setHeader('Content-Type',(name.endsWith('html')?'text/html':name.endsWith('css')?'text/css':'text/javascript')+'; charset=utf-8');
   res.end(readFileSync('dist/shared/'+name));
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+server.address().port;
 const guardedStore={...store};
 if(forbidFullList)guardedStore.list=()=>{throw Error('Full-list route forbidden in bounded fixtures');};
 if(beforeEpochRead)guardedStore.epochSummaries=async (...args)=>{await beforeEpochRead(store);return store.epochSummaries(...args);};
 if(beforeFacetRead)guardedStore.pagedFacets=async (...args)=>{await beforeFacetRead(store);return store.pagedFacets(...args);};
 handler=buildHandler({store:guardedStore,origin,recordReadPilot,recordEpochPilot,recordHistoryPilot,recordFacetPagingPilot,ownerPasswordHash});
 return {pool,schema,owner,editor,viewer,origin,async close(){
   await new Promise(resolve=>server.close(resolve));
   await pool.end();await control.query('DROP SCHEMA '+schema+' CASCADE');await control.end();
 }};
}
