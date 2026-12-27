import test from 'node:test';import assert from 'node:assert/strict';import {verifyNativeInitialPageReady} from './native-initial-page-ready.mjs';
test('real initial native page readiness is one bounded inspection, not a recovery or navigation',async()=>{
 let calls=0;assert.equal(await verifyNativeInitialPageReady(async()=>{calls++;return{nativeIphone:true,readyState:'complete'};}),true);assert.equal(calls,1);
 for(const q of [{nativeIphone:false,readyState:'complete'},{nativeIphone:true,readyState:'loading'},null]){calls=0;await assert.rejects(verifyNativeInitialPageReady(async()=>{calls++;return q;}),/actual responsive native iPhone/);assert.equal(calls,1);}
 calls=0;const error=Error('actual transport timeout');await assert.rejects(verifyNativeInitialPageReady(async()=>{calls++;throw error;}),e=>e===error);assert.equal(calls,1);
});
