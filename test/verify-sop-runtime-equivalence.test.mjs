import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {join} from 'node:path';
import {sharedRuntimeFiles,computeRuntimeStaticDigest} from '../scripts/release-runtime-manifest.mjs';
import {verifySopRuntimeEquivalence} from '../scripts/verify-sop-runtime-equivalence.mjs';
const m={commit:'1'.repeat(40),runtime_static_sha256:computeRuntimeStaticDigest(n=>Buffer.from(n))};
function fixture({bad='',auth=401,stale=false}={}){return async url=>{const path=url.replace('https://machine-logbook-beta.vercel.app/','');let body=path,status=200,headers={};if(path==='runtime-build.json')body=JSON.stringify({...m,commit:stale?'2'.repeat(40):m.commit});if(path==='api/shared/state'){status=auth;headers={'cache-control':'no-store'};body='anonymous';}if(path===bad)body='changed';const r=new Response(body,{status,headers});Object.defineProperty(r,'url',{value:url});return r;};}
test('exact candidate and live public runtime agree, anonymous denied; guide-only publication still unauthorized',async()=>{
 const d=await mkdtemp(join(process.cwd(),'.sop-runtime-equivalence-'));try{
 for(const n of sharedRuntimeFiles)await writeFile(join(d,n),n);
 const q=await verifySopRuntimeEquivalence({output:d,expected:m,fetcher:fixture()});assert.equal(q.publicationAuthorized,false);assert.equal(q.anonymous401,true);assert.equal(q.assetCount,sharedRuntimeFiles.length);
 for(const [opts,re] of [[{bad:'app.mjs'},/bytes changed/],[{auth:200},/protection changed/],[{stale:true},/identity changed/]])await assert.rejects(verifySopRuntimeEquivalence({output:d,expected:m,fetcher:fixture(opts)}),re);
 }finally{await rm(d,{recursive:true,force:true});}
});
