import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {readFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {createLogbookApi} from '../api/logbook.mjs';
import {createStore,migrate,migrateRecordEpochPilot} from '../shared/store.mjs';

const driverOrigin='http://127.0.0.1:4467';
const dir=process.env.LOGBOOK_CI_IOS_FIXTURE, udid=process.env.LOGBOOK_CI_IOS_UDID;
assert.equal(process.env.GITHUB_ACTIONS,'true','Native Safari must run only in hosted CI');
assert.equal(process.env.RUNNER_OS,'macOS');
assert.match(udid??'',/^[0-9A-F-]{36}$/);
assert.ok(dir?.startsWith(process.env.RUNNER_TEMP+'/logbook-ios.'),'Expected isolated runner fixture');
const db=new URL(process.env.LOGBOOK_TEST_DATABASE_URL??'');
assert.equal(db.origin,'null');
assert.equal(db.hostname,'127.0.0.1');
assert.equal(db.port,'55173');
assert.equal(db.pathname,'/logbook_ci');
assert.equal(db.username,'logbook_ci');
assert.equal(db.search,'');
const hostAddress='127.0.0.1', inviteLabel='CI iOS editor only';
const schema='test_'+randomUUID().replaceAll('-','');
const pool=new pg.Pool({connectionString:db.href,options:'-c search_path='+schema,max:3});
const admin=new pg.Pool({connectionString:db.href,max:1});
const secrets=new Set();
const sanitize=s=>{let v=String(s);for(const secret of secrets)v=v.replaceAll(secret,'[fixture redacted]');return v;};
let server,portalServer,session,origin,phase='prepare isolated HTTPS origin';
const listen=async(server,host)=>{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,host,resolve);});
 return server.address().port;
};
const closeServer=server=>server?.listening?new Promise(r=>{server.closeAllConnections();server.close(r);}):Promise.resolve();
async function webdriver(method,path,data){
 const target=driverOrigin+(session?'/session/'+session:'')+path;
 const r=await fetch(target,{method,signal:AbortSignal.timeout(45000),...(data!==undefined?{
  headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
 }:{})});
 const body=await r.json();
 if(!r.ok||body.value?.error)throw Error('Safari WebDriver '+method+' '+path+' returned '+r.status+' '+String(body.value?.error??'')+' '+sanitize(body.value?.message??''));
 return body.value;
}
async function until(check,expected,ms=9000){
 const start=Date.now();
 do{
  const result=await check();if(result)return result;
  await delay(140);
 }while(Date.now()-start<ms);
 throw Error('Expected '+expected+' before timeout; actual: condition not met');
}
const page=(script,...args)=>webdriver('POST','/execute/sync',{script,args});
const visible=(selector,text)=>page('const e=document.querySelector(arguments[0]);return !!e&&!e.hidden&&e.getClientRects().length>0&&(arguments[1]===undefined||e.textContent.includes(arguments[1]));',selector,...(text===undefined?[]:[text]));
const on=selector=>until(()=>visible(selector),'visible browser control '+selector);
const element=async selector=>(await webdriver('POST','/element',{using:'css selector',value:selector}))['element-6066-11e4-a52e-4f735466cecf'];
// Browser-owned hit testing only: never invoke element.click() or submit the form from JS.
const inspectTarget=(selector,scroll=false)=>page(`const e=document.querySelector(arguments[0]);if(!e)return null;
 if(arguments[1])e.scrollIntoView({block:'center',inline:'nearest'});
 const r=e.getBoundingClientRect(),v=window.visualViewport;
 const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
 const d=e.closest('details');
 const out={rect:[r.left,r.top,r.right,r.bottom].map(Math.round),
  viewport:[innerWidth,innerHeight,w,h,v?.offsetLeft,v?.offsetTop,v?.width,v?.height].map(x=>x==null?null:Math.round(x)),
  disabled:!!e.disabled,open:d?d.open:null,cover:''};
 if(e.disabled||d&&!d.open&&!d.querySelector(':scope > summary')?.contains(e))return out;
 // Safari may report layout and visual viewport dimensions during a toolbar
 // transition. Let elementFromPoint decide which coordinates are actionable.
 const maxW=Math.max(w,innerWidth),maxH=Math.max(h,innerHeight);
 const l=Math.max(r.left,0),t=Math.max(r.top,0),right=Math.min(r.right,maxW),bot=Math.min(r.bottom,maxH);
 if(right-l<2||bot-t<2)return out;
 for(const yf of [.5,.25,.75])for(const xf of [.5,.25,.75]){
  const x=Math.floor(l+(right-l)*xf),y=Math.floor(t+(bot-t)*yf);
  const hit=document.elementFromPoint(x,y);
  if(hit&&(hit===e||e.contains(hit)))return {...out,hit:{x,y}};
  if(!out.cover&&hit)out.cover=hit.tagName;
 }return out;`,selector,scroll);
const touchAt=hit=>webdriver('POST','/actions',{actions:[{
 type:'pointer',id:'ios-ci-finger',parameters:{pointerType:'touch'},actions:[
  {type:'pointerMove',duration:0,origin:'viewport',...hit},{type:'pointerDown',button:0},
  {type:'pause',duration:90},{type:'pointerUp',button:0}
 ]
}]});
const click=async selector=>{
 await on(selector);
 const id=await element(selector);
 // Native element click owns scrolling as well as event dispatch. The fallback
 // applies a real iOS touch at a browser-verified point, not a scripted click.
 const before=await inspectTarget(selector,true);
 try{return await webdriver('POST','/element/'+id+'/click',{});}
 catch(error){
  if(!/element not interactable|element click intercepted/u.test(error.message))throw error;
  let last=before;
  let hit;
  try{
   hit=await until(async()=>{last=await inspectTarget(selector,true);return last?.hit;},'hit-testable mobile control '+selector,3000);
  }catch{throw Error('Native click failed for '+selector+'; before='+JSON.stringify(before)+'; after='+JSON.stringify(last));}
  console.log('Safari element-click refused '+selector+'; using a W3C touch at the verified target');
  return touchAt(hit);
 }
};
const openDisclosure=async(container)=>{
 const selector=container+' summary';
 const opened=()=>page('return document.querySelector(arguments[0])?.open===true;',container);
 await on(selector);
 let last,touchError='not attempted';
 try{
  const hit=await until(async()=>{last=await inspectTarget(selector,true);return last?.hit;},'hit-testable invitation summary',3000);
  await touchAt(hit);
  await until(opened,'native iOS touch opens the invitation panel',2000);
  return;
 }catch(error){touchError=error.message;}
 if(await opened())return;
 // Safari also supports opening a focused disclosure with the Enter key.
 // Focus alone does not activate it; dispatch the actual WebDriver key.
 const id=await element(selector);
 await page('document.querySelector(arguments[0]).focus();',selector);
 try{
  await webdriver('POST','/element/'+id+'/value',{text:''});
  await until(opened,'native keyboard opens the invitation panel',3000);
  console.log('Native keyboard opened the owner panel after touch did not: '+touchError);
 }catch(error){throw Error('Owner disclosure did not open; touch='+touchError+'; keyboard='+error.message+'; geometry='+JSON.stringify(last));}
};
const go=u=>{
 assert.ok(u.startsWith(origin+'/')||u.startsWith('https://localhost:'),'Never navigate to a production service');
 return webdriver('POST','/url',{url:u});
};
async function withCookie(path,{cookie='',method='GET',body}={}){
 return fetch(origin+'/api/shared/'+path,{
  method,
  headers:{...(cookie?{Cookie:cookie}:{}),...(method==='POST'?{Origin:origin,'Content-Type':'application/json'}:{})},
  ...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)
 });
}
const tokenLink=token=>{secrets.add(token);return origin+'/#invite='+token;};
const cookieValue=r=>{const v=r.headers.get('set-cookie')?.split(';')[0];assert.match(v??'',/^__Host-logbook=[^;]+$/);secrets.add(v.slice(v.indexOf('=')+1));return v;};
try{
 const tls={key:await readFile(join(dir,'server.key')),cert:await readFile(join(dir,'server.pem'))};
 const launcher=await readFile(join(dir,'portal.html'),'utf8');
 const anchors=[...launcher.matchAll(/<a\b[^>]*\bhref="https:\/\/machine-logbook-beta\.vercel\.app\/"[^>]*>\s*開啟機台日誌\s*<\/a>/gu)];
 assert.equal(anchors.length,1,'Expected the exact current portal card linking to the clean Vercel root');
 const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
 assert.equal(config.buildCommand,'npm run build:shared');
 assert.equal(config.outputDirectory,'dist/shared');
 assert.deepEqual(config.rewrites,[{source:'/api/shared/:path*',destination:'/api/logbook?route=:path*'}]);
 const htmlMeta=Object.fromEntries(config.headers[0].headers.map(x=>[x.key,x.value]));
 const assets=new Set(['index.html','app.mjs','core.mjs','style.css','paged-viewer.mjs','bounded-record-lifecycle.mjs',
   'bound-editor.mjs','summary-ui.mjs','summary-view.mjs','summary-contract.mjs']);

 await migrate(pool,schema);
 await migrateRecordEpochPilot(pool,schema);
 const store=createStore(pool,schema);
 const owner=await store.addInvite({label:'Synthetic CI owner',role:'owner',days:1},true);
 const other=await store.addInvite({label:'Synthetic independent invite',role:'viewer',days:1});
 let handler,fullListCalls=0;
 server=createServer(tls,async(req,res)=>{
  try{
   const path=new URL(req.url,origin).pathname;
   if(path.startsWith('/api/shared/')){
    const params=new URL(req.url,origin).searchParams;
    params.set('route',path.slice('/api/shared/'.length));
    req.url='/api/logbook?'+params.toString();
    await handler(req,res);return;
   }
   const key=path==='/'?'index.html':basename(path);
   if(req.method!=='GET'||!assets.has(key)||path!=='/'&&path!=='/'+key){res.writeHead(404).end();return;}
   const data=await readFile(join(config.outputDirectory,key));
   const type=key.endsWith('.html')?'text/html':key.endsWith('.css')?'text/css':'text/javascript';
   res.writeHead(200,{...htmlMeta,'Content-Type':type+'; charset=utf-8','Cache-Control':'private, no-store'}).end(data);
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
 });
 origin='https://'+hostAddress+':'+await listen(server,hostAddress);
 handler=createLogbookApi({store:{...store,list(){fullListCalls++;throw Error('Unexpected legacy full-list access');}},
  origin,pagedViewers:true,pagedEditors:true});
 // Only the exact public anchor is reused, rewritten to our synthetic host.
 // No other public portal HTML, analytics, files, or secrets are loaded in Safari.
 portalServer=createServer(tls,(req,res)=>{
  if(req.method!=='GET'||!['/LYWU/','/input-probe'].includes(req.url)){res.writeHead(404).end();return;}
  res.writeHead(200,{
   'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'no-referrer',
   'Content-Security-Policy':"default-src 'none'; base-uri 'none'; object-src 'none'",
   'Cache-Control':'no-store'
  }).end('<!doctype html><html lang="zh-Hant-TW"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    (req.url==='/input-probe'?
     '<title>iOS disclosure control</title><details id="probe"><summary>Fixture disclosure</summary><p id="revealed">Native iOS input succeeded</p></details>':
     '<title>機台日誌入口測試</title>'+anchors[0][0].replace('https://machine-logbook-beta.vercel.app/',origin+'/'))+'</html>');
 });
 const portalOrigin='https://localhost:'+await listen(portalServer,hostAddress);
 const portal=portalOrigin+'/LYWU/';

 phase='open real Safari on the pinned iPhone simulator';
 const started=await webdriver('POST','/session',{capabilities:{alwaysMatch:{
  browserName:'safari',platformName:'iOS','safari:useSimulator':true,'safari:deviceUDID':udid,
  unhandledPromptBehavior:'ignore'
 }}});
 session=started.sessionId;
 assert.ok(session,'SafariDriver did not return a session ID');
 assert.equal(started.capabilities?.platformName?.toLowerCase(),'ios','Expected iOS WebDriver session, not desktop host');
 await go(portal);
 assert.match(await page('return navigator.userAgent;'),/iPhone.*Mobile.*Safari/iu);
 phase='native input control on a minimal disclosure independent of the app';
 await go(portalOrigin+'/input-probe');
 await openDisclosure('#probe');
 await on('#revealed');
 console.log('Native control: minimal disclosure opened');


 const ownerLink=tokenLink(owner.token);
 const otherResponse=await withCookie('redeem',{method:'POST',body:{token:other.token}});
 secrets.add(other.token);assert.equal(otherResponse.status,204);
 const otherCookie=cookieValue(otherResponse);
 assert.equal((await withCookie('record-view',{cookie:otherCookie})).status,200);
 phase='create one unrestricted synthetic editor invitation from the actual owner UI';
 await go(ownerLink);await on('.invite-manager summary');
 phase='open the actual owner invitation panel';
 await openDisclosure('.invite-manager');await on('.invite-manager form');
 await page(`const f=document.querySelector('.invite-manager form');
  f.elements.label.value=arguments[0];f.elements.role.value='editor';f.elements.days.value='unlimited';`,inviteLabel);
 phase='submit the unrestricted editor invitation in the packaged owner UI';
 await click('.invite-manager form button.primary');
 const memberLink=await until(()=>page("return document.querySelector('.invite-manager input[name=invite-result]')?.value||null;"),'a generated synthetic invite');
 const memberURL=new URL(memberLink);
 assert.equal(memberURL.origin,origin);assert.equal(memberURL.pathname,'/');assert.equal(memberURL.search,'');
 const memberToken=new URLSearchParams(memberURL.hash.slice(1)).get('invite');assert.ok(memberToken);secrets.add(memberToken);
 await webdriver('DELETE','/cookie');
 const pureEntry=async()=>{
  await go(portal);
  const expectedHref=await page("return document.querySelector('a.btn')?.href;");
  assert.equal(expectedHref,origin+'/','Expected the mirrored public portal link to target the exact unadorned root');
  await click('a.btn');
  await until(async()=>await page('return location.origin===arguments[0]&&location.pathname==="/";',origin),'entry at isolated logbook root');
 };
 const gate=async()=>until(()=>visible('#gate-message','請從管理者給你的邀請連結進入'),'anonymous invite gate');
 const list=async()=>until(()=>visible('#history h2','查紀錄'),'protected logbook UI');
 phase='first invite and second entry through the public portal card in the same Safari session';
 await pureEntry();await gate();
 await go(memberLink);await list();
 assert.equal(await page('return location.hash;'),'');
 const memberCookies=await webdriver('GET','/cookie/__Host-logbook');
 const originalSecret=memberCookies.value;assert.ok(originalSecret);secrets.add(originalSecret);
 await pureEntry();await list();
 assert.equal((await webdriver('GET','/cookie/__Host-logbook')).value,originalSecret);
 assert.equal(await page("return !!document.querySelector('.invite-manager');"),false);
 phase='protected editor creates a synthetic record via the packaged product';
 await click('a.quick-add[data-start]');
 await on('#entry');
 await page(`const f=document.querySelector('#entry');
  f.elements.model.value='CI-IOS';f.elements.machine.value='CI-SAFARI';f.querySelector('#actions input').value='Synthetic iOS action';`);
 await click('#save-entry');
 await until(async()=>(await pool.query("SELECT count(*)::int AS n FROM logbook_records WHERE doc->>'machine' = 'CI-SAFARI'")).rows[0]?.n===1,'one persisted synthetic record');
 phase='session expiry and renewal using the original unlimited invite on the same sim browser';
 const expiry=await pool.query("UPDATE logbook_sessions s SET expires_at=now()-interval '1 second' FROM logbook_invites i WHERE s.invite_id=i.id AND i.label=$1 AND i.expires_at IS NULL",[inviteLabel]);
 assert.equal(expiry.rowCount,1,'Only the targeted synthetic unlimited invite may expire');
 await pureEntry();await gate();
 await go(memberLink);await list();
 const renewed=(await webdriver('GET','/cookie/__Host-logbook')).value;
 assert.ok(renewed&&renewed!==originalSecret,'Renewal must issue a new session');
 secrets.add(renewed);
 await pureEntry();await list();
 const active=await withCookie('record-view',{cookie:'__Host-logbook='+renewed});
 assert.equal(active.status,200);
 assert.deepEqual(await active.json(),{contract:1,mode:'paged'});

 phase='owner uses the actual admin revocation control for only the editor invitation';
 await go(ownerLink);await openDisclosure('.invite-manager');
 await until(async()=>await page("return [...document.querySelectorAll('.invite-manager li')].some(x=>x.textContent.includes(arguments[0])&&x.querySelector('button'));",inviteLabel),'the intended owner revoke row');
 await page("for(const x of document.querySelectorAll('.invite-manager li'))if(x.textContent.includes(arguments[0]))x.querySelector('button').setAttribute('data-ci-target','true');",inviteLabel);
 try{await click('.invite-manager [data-ci-target]');}catch(error){if(!/unexpected alert open/u.test(error.message))throw error;}
 const question=await webdriver('GET','/alert/text');
 assert.match(question,/停用後.*失去權限/u);
 await webdriver('POST','/alert/accept',{});
 await until(async()=>await page("return [...document.querySelectorAll('.invite-manager li')].some(x=>x.textContent.includes(arguments[0])&&x.textContent.includes('已停用'));",inviteLabel),'completed owner revocation');

 phase='old iOS session denies reads and writes; the other existing session still works';
 assert.equal((await withCookie('record-view',{cookie:'__Host-logbook='+renewed})).status,401);
 assert.equal((await withCookie('records',{cookie:'__Host-logbook='+renewed,method:'POST',body:{bad:'denied-before-payload'}})).status,401);
 assert.equal((await withCookie('record-view',{cookie:otherCookie})).status,200,'The independent pre-existing session must survive');
 await webdriver('DELETE','/cookie');
 await pureEntry();
 // The exact prior iOS session was checked for read/write against the real
 // API above; the physical page now checks the original invitation is denied.
 await gate();await go(memberLink);
 await until(()=>visible('#gate-message','邀請連結已過期或停用'),'revoked invitation denied');
 assert.equal(await visible('#history h2','查紀錄'),false);
 assert.equal(fullListCalls,0,'No escape to the legacy full-list route');
 console.log('PASS: native iPhone Simulator Safari (Apple WebDriver, qualified PG17 and packaged Vercel route); exact portal anchor, same Safari session, renewal, scoped owner revocation, old-session read/write denied and other session intact. Synthetic data only.');
}catch(error){
 const detail=sanitize(error?.message??error).replace(/#invite=[^\s&"']+/gu,'#invite=[redacted]');
 console.error('First failing phase: '+phase+'; '+detail);
 process.exitCode=1;
}finally{
 if(session)await webdriver('DELETE','').catch(()=>{});
 await Promise.all([closeServer(server),closeServer(portalServer)]);
 await pool.end();
 await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').catch(()=>{});
 await admin.end();
}
