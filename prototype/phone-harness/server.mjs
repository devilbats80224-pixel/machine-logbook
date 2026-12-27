import {createServer} from 'node:http';
import {createServer as createHttpsServer} from 'node:https';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {createStore,migrate,migrateRecordEpochPilot} from '../../shared/store.mjs';
import {buildHandler} from '../../shared/http.mjs';
import {createLogbookApi} from '../../api/logbook.mjs';

const allowed=new Map([['/','harness.html'],['/harness.mjs','harness.mjs'],
 ...['summary-ui','summary-view','summary-contract','bound-editor'].map(x=>['/prototype/'+x+'.mjs','../'+x+'.mjs']),
 ...['summary-ui','summary-view','summary-contract','bound-editor'].map(x=>['/web/'+x+'.mjs','../../web/'+x+'.mjs'])]);
const sharedAssets=new Map([['/','index.html'],...['app.mjs','core.mjs','style.css','paged-viewer.mjs',
 'bound-editor.mjs','bounded-record-lifecycle.mjs','summary-contract.mjs','summary-ui.mjs','summary-view.mjs']
 .map(x=>['/'+x,x])].map(([route,asset])=>[route,'../../dist/shared/'+asset]));
export async function runFixture({editorReadbackFixture=false,normalPackage=false,tls=null}={}){
 const url=new URL(process.env.LOGBOOK_TEST_DATABASE_URL??'');
 if(url.hostname!=='127.0.0.1'||url.pathname!=='/logbook_ci'||url.search)
  throw Error('Use the disposable loopback logbook_ci database only');
 const schema='test_'+randomUUID().replaceAll('-','');
 const pool=new pg.Pool({connectionString:url.href,max:4,options:'-c search_path='+schema});
 const admin=new pg.Pool({connectionString:url.href,max:1});
 let server;
 try{
  await migrate(pool,schema);await migrateRecordEpochPilot(pool,schema);
  const store=createStore(pool,schema), roles={
   owner:await store.addInvite({role:'owner',days:1,label:'合成管理員'},true),
   editor:await store.addInvite({role:'editor',days:1,label:'合成編輯者'}),
   viewer:await store.addInvite({role:'viewer',days:1,label:'合成讀者'})
  };
  let handler,origin,fullListCalls=0;
  const handle=async(req,res)=>{
   const path=new URL(req.url,origin).pathname;
   if(path.startsWith('/api/shared/')){await handler(req,res);return;}
   const asset=(normalPackage?sharedAssets:allowed).get(path);
   if(req.method!=='GET'||!asset){res.writeHead(404).end();return;}
   const source=await readFile(new URL(asset,import.meta.url),'utf8');
   const body=editorReadbackFixture&&path==='/'?source.replace('<title>',
    '<meta name="logbook-paged-editor" content="fixture-only"><title>'):source;
   res.writeHead(200,{'Content-Type':asset.endsWith('.html')?'text/html; charset=utf-8':asset.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8',
    'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'"});
   res.end(body);
  };
  server=tls?createHttpsServer(tls,handle):createServer(handle);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  origin=(tls?'https':'http')+'://127.0.0.1:'+server.address().port;
  const guardedStore={...store,list(){fullListCalls++;throw Error('legacy route forbidden in pilot harness');}};
 handler=normalPackage?createLogbookApi({store:guardedStore,origin,pagedViewers:true,pagedEditors:true}):
  buildHandler({store:guardedStore,origin,recordReadPilot:true,recordEpochPilot:true,recordHistoryPilot:true,
   recordFacetPagingPilot:true,recordPresentationPilot:editorReadbackFixture===true});
  return {origin,roles,pool,get fullListCalls(){return fullListCalls;},
   async close(){await new Promise(r=>server.close(r));await pool.end();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end();}};
 }catch(e){server?.close();await pool.end();await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await admin.end();throw e;}
}
