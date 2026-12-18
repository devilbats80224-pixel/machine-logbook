import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../web/core.mjs';
const origin='https://logbook.example';
const token='a'.repeat(43);
test('pasted invite requires a complete same-site fragment and one valid token',()=>{
 const parse=core.inviteTokenFromPastedLink;
 assert.equal(typeof parse,'function');
 assert.equal(parse(' '+origin+'/#invite='+token+' ',origin),token);
 assert.equal(parse(origin,origin),null);
 assert.equal(parse(origin+'/?invite='+token,origin),null);
 assert.equal(parse(origin+'/#invite='+token+'&invite='+'b'.repeat(43),origin),null);
 assert.equal(parse(origin+'/#invite='+token+'&other=1',origin),null);
 assert.equal(parse('https://other.example/#invite='+token,origin),null);
 assert.equal(parse('https://member:secret@logbook.example/#invite='+token,origin),null);
 assert.equal(parse(origin+'/admin#invite='+token,origin),null);
 assert.equal(parse(origin+'/#invite=invalid',origin),null);
});
