import test from 'node:test';import assert from 'node:assert/strict';
import {startNativeSafariSession,recoverNativeSafariProcess} from './native-safari-session-recovery.mjs';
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

const fixture='AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE';
test('native startup failure recovery separates terminate and launch on the same pinned simulator',async()=>{
 const calls=[];const run=async(args,timeout)=>{calls.push([args,timeout]);};
 await recoverNativeSafariProcess({udid:fixture,run,delay:async()=>{},log:()=>{}});
 assert.deepEqual(calls.map(x=>x[0]),[['simctl','terminate',fixture,'com.apple.mobilesafari'],['simctl','launch',fixture,'com.apple.mobilesafari']]);
});
test('only a bounded simctl timeout allows one alternate warm reboot of the identical disposable simulator',async()=>{
 const calls=[];let timedOut=false;const run=async(args,timeout)=>{calls.push([args,timeout]);if(args[1]==='terminate'&&!timedOut){timedOut=true;throw Object.assign(Error('timeout'),{code:'ETIMEDOUT'});}};
 await recoverNativeSafariProcess({udid:fixture,run,delay:async()=>{},log:()=>{}});
 assert.deepEqual(calls.map(x=>x[0]),[['simctl','terminate',fixture,'com.apple.mobilesafari'],['simctl','shutdown',fixture],['simctl','bootstatus',fixture,'-b'],['simctl','launch',fixture,'com.apple.mobilesafari']]);
 assert.ok(calls.every(x=>x[1]>0&&x[1]<=120000));
});
test('unknown failures and second warm reboot failure remain terminal; only known absent process is accepted',async()=>{
 const calls=[];const run=async(args)=>{calls.push(args);if(args[1]==='terminate')throw Object.assign(Error('failed'),{stderr:'No such process: application is not running.'});};
 await recoverNativeSafariProcess({udid:fixture,run,delay:async()=>{},log:()=>{}});assert.equal(calls.length,2);
 let n=0;await assert.rejects(recoverNativeSafariProcess({udid:fixture,run:async()=>{n++;throw Error('unknown failure');},delay:async()=>{},log:()=>{}}),/terminate.*unknown failure/);assert.equal(n,1);
 await assert.rejects(recoverNativeSafariProcess({udid:fixture,run:async()=>{throw Object.assign(Error('timeout'),{code:'ETIMEDOUT'});},delay:async()=>{},log:()=>{}}),/warm reboot shutdown.*timeout/);
});

test('first confirmed driver startup error is reported before any recovery command',async()=>{
 const seen=[];let attempts=0;const first=startup();
 const result=await startNativeSafariSession({start:async()=>{if(++attempts===1)throw first;return {sessionId:'fixture'};},status:async()=>({ready:true}),onRecovery:e=>seen.push(e),relaunch:async()=>{assert.deepEqual(seen,[first]);}});
 assert.deepEqual(result,{sessionId:'fixture'});assert.equal(attempts,2);
});
