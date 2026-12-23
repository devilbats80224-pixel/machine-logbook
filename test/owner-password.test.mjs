import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ownerPasswordVerifier} from '../shared/owner-password.mjs';
test('owner password verifier only accepts exact high-entropy-shaped code and configured digest',()=>{
 const code='A'.repeat(43), hash=createHash('sha256').update(code).digest('hex');
 const verify=ownerPasswordVerifier(hash);
 assert.equal(verify(code),true);
 for(const invalid of ['B'.repeat(43),code+' ',code.slice(1),'',null,{},'台積'])assert.equal(verify(invalid),false);
 for(const invalid of [null,undefined,'','raw-password','a'.repeat(63)])assert.equal(ownerPasswordVerifier(invalid),null);
});
