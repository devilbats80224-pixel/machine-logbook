import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {startNativeSafariSession} from './native-safari-session-recovery.mjs';
import {verifyNativeInitialPageReady} from './native-initial-page-ready.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_OS,'macOS');assert.equal(process.arch,'x64');
const dir=process.env.LOGBOOK_CI_IOS_FIXTURE,udid=process.env.LOGBOOK_CI_IOS_UDID;
assert.ok(dir?.startsWith(process.env.RUNNER_TEMP+'/logbook-ios.'));assert.match(udid??'',/^[0-9A-F-]{36}$/);
let session,server,startAt=null,stage='prepare exact native Intel loopback qualification';const receipt={nativeSession:false,ready:false,requests:[],readback:false};
const report=()=>({stage,x86_64:true,qualificationOnly:true,nativeSession:receipt.nativeSession,ready:receipt.ready,requestCount:receipt.requests.length,finished:receipt.requests.filter(q=>q.finishMs!==undefined).length,readback:receipt.readback,requests:receipt.requests});
async function webdriver(method,path,data){const r=await fetch('http://127.0.0.1:4467'+(session?'/session/'+session:'')+path,{method,signal:AbortSignal.timeout(method==='POST'&&path==='/url'?90000:45000),...(data!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});const b=await r.json();if(!r.ok||b.value?.error)throw Error('Safari WebDriver '+method+' '+path+' returned '+r.status+' '+String(b.value?.error??'')+' '+String(b.value?.message??''));return b.value;}
const page=(script)=>webdriver('POST','/execute/sync',{script,args:[]});
try{
 const tls={key:await readFile(join(dir,'server.key')),cert:await readFile(join(dir,'server.pem'))};
 server=createServer(tls,(req,res)=>{if(req.method!=='GET'||req.url!=='/qualification/'){res.writeHead(404).end();return;}const q={requestMs:Math.round(performance.now()-startAt),nativeIphone:/iPhone.*Mobile.*Safari/iu.test(req.headers['user-agent']??'')};receipt.requests.push(q);res.once('finish',()=>{q.finishMs=Math.round(performance.now()-startAt);q.status=res.statusCode;});res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; base-uri 'none'; object-src 'none'",'Cache-Control':'no-store'}).end('<!doctype html><html lang="zh-Hant-TW"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Native qualification</title><h1 id="fixture">Synthetic native iPhone qualification</h1></html>');});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const url='https://localhost:'+server.address().port+'/qualification/';
 stage='create same pinned actual native iPhone Safari session';
 const initial=await startNativeSafariSession({start:()=>webdriver('POST','/session',{capabilities:{alwaysMatch:{browserName:'safari',platformName:'iOS','safari:useSimulator':true,'safari:deviceUDID':udid,unhandledPromptBehavior:'ignore'}}}),status:()=>webdriver('GET','/status'),relaunch:async()=>{assert.equal(session,undefined);execFileSync('xcrun',['simctl','launch','--terminate-running-process',udid,'com.apple.mobilesafari'],{timeout:15000,stdio:'ignore'});await delay(1500);}});
 session=initial.sessionId;assert.ok(session);assert.equal(initial.capabilities?.platformName?.toLowerCase(),'ios');receipt.nativeSession=true;
 stage='one same-session native initial document readiness';await verifyNativeInitialPageReady(()=>page("return {readyState:document.readyState,nativeIphone:/iPhone.*Mobile.*Safari/i.test(navigator.userAgent)};"));receipt.ready=true;
 stage='native Safari loopback HTTPS navigation';startAt=performance.now();await webdriver('POST','/url',{url});assert.ok(receipt.requests.some(q=>q.nativeIphone&&q.finishMs!==undefined&&q.status===200));
 stage='same native Safari actual synthetic document readback';assert.equal(await page("return document.querySelector('#fixture')?.textContent==='Synthetic native iPhone qualification'&&/iPhone.*Mobile.*Safari/i.test(navigator.userAgent);"),true);receipt.readback=true;
 stage='qualified Intel native platform only';console.log(JSON.stringify(report()));
}catch(error){console.error(JSON.stringify(report()));console.error('First failing Intel qualification phase: '+stage+'; '+String(error?.message??error).slice(0,500));process.exitCode=1;}finally{if(session)await webdriver('DELETE','').catch(()=>{});if(server?.listening)await new Promise(r=>{server.closeAllConnections();server.close(r);});}
