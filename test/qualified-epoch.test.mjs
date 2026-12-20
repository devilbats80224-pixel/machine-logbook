import test from 'node:test';
import assert from 'node:assert/strict';
import {pagedLogbookRequested,requireQualifiedEpoch} from '../shared/qualified-epoch.mjs';
test('one exact activation value; unused is off and invalid does not silently fall back',()=>{
 assert.equal(pagedLogbookRequested(undefined),false);assert.equal(pagedLogbookRequested(''),false);
 assert.equal(pagedLogbookRequested('qualified-epoch-v1'),true);
 for(const x of [true,'true','0','legacy'])assert.throws(()=>pagedLogbookRequested(x),/UNRECOGNIZED/u);
});
test('qualified epoch requires exact positive metadata without URL disclosure',async()=>{
 for(const rows of [[],[{ready:false}],[{ready:'true'}],[{ready:true},{ready:true}]])
  await assert.rejects(requireQualifiedEpoch({query:async()=>({rows})}),/NOT_QUALIFIED/u);
 await requireQualifiedEpoch({query:async input=>{
  assert.equal(input.values.length,1);assert.match(input.values[0],/^logbook-page-v1:machine_logbook:[a-z]{43}:$/u);
  return {rows:[{ready:true}]};
 }});
});
