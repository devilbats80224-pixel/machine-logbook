import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync,unlinkSync} from 'node:fs';import {join} from 'node:path';
import {sharedRuntimeFiles,computeRuntimeStaticDigest,writeRuntimeManifest} from '../scripts/release-runtime-manifest.mjs';
test('exact public runtime asset/candidate digest, guide content cannot change it',()=>{
 const dir=mkdtempSync(join(process.cwd(),'.runtime-manifest-test-'));try{
  for(const name of sharedRuntimeFiles)writeFileSync(join(dir,name),name);
  const pin=computeRuntimeStaticDigest(n=>readFileSync(join(dir,n)));
  writeFileSync(join(dir,'unrelated-sop.json'),'ignored guide content');
  const m=writeRuntimeManifest({output:dir,commit:'1'.repeat(40)});
  assert.deepEqual(m,{commit:'1'.repeat(40),runtime_static_sha256:pin});
  assert.deepEqual(JSON.parse(readFileSync(join(dir,'runtime-build.json'),'utf8')),m);
  assert.throws(()=>writeRuntimeManifest({output:dir,commit:'main'}),/Git-source SHA/);
  assert.throws(()=>writeRuntimeManifest({output:dir,commit:'1'.repeat(40)}),/EEXIST/);
  writeFileSync(join(dir,'app.mjs'),'changed runtime');assert.notEqual(computeRuntimeStaticDigest(n=>readFileSync(join(dir,n))),pin);
  unlinkSync(join(dir,'core.mjs'));symlinkSync('app.mjs',join(dir,'core.mjs'));unlinkSync(join(dir,'runtime-build.json'));
  assert.throws(()=>writeRuntimeManifest({output:dir,commit:'1'.repeat(40)}),/not a regular file/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
