import test from 'node:test';import assert from 'node:assert/strict';
import {startNativeSafariSession} from './native-safari-session-recovery.mjs';
const startup=()=>Error('Safari WebDriver POST /session returned 500 session not created Could not create a session: The session timed out while connecting to a Safari instance.');
test('genuine startup failure allows one exact recovery only while driver reports ready',async()=>{
 let attempts=0,st=0,rel=0;const result=await startNativeSafariSession({start:async()=>{if(++attempts===1)throw startup();return {sessionId:'fixture'};},status:async()=>{st++;return{ready:true};},relaunch:async()=>{rel++;}});
 assert.deepEqual({attempts,st,rel,result},{attempts:2,st:2,rel:1,result:{sessionId:'fixture'}});
});
test('valid first session no recovery; unrelated or uncertain error cannot retry; second startup failure terminal',async()=>{
 let rel=0;const status=async()=>({ready:true}),relaunch=async()=>{rel++;};
 assert.equal(await startNativeSafariSession({start:async()=>1,status,relaunch}),1);assert.equal(rel,0);
 await assert.rejects(startNativeSafariSession({start:async()=>{throw Error('application assertion');},status,relaunch}),/application assertion/);assert.equal(rel,0);
 await assert.rejects(startNativeSafariSession({start:async()=>{throw startup();},status:async()=>({ready:false}),relaunch}),/session timed out/);assert.equal(rel,0);
 let n=0;await assert.rejects(startNativeSafariSession({start:async()=>{n++;throw startup();},status,relaunch}),/session timed out/);assert.equal(n,2);assert.equal(rel,1);
});
