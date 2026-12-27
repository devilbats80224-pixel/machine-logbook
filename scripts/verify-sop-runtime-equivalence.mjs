import {readFile} from 'node:fs/promises';import {join,resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {computeRuntimeStaticDigest,sharedRuntimeFiles} from './release-runtime-manifest.mjs';
import {validateLiveManifest} from './sop-release-observe.mjs';
const ROOT='https://machine-logbook-beta.vercel.app/';
async function get(fetcher,name,max){
 const url=ROOT+name,r=await fetcher(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
 if(!r.ok||r.url!==url||r.redirected||!r.body)throw Error('Official runtime read failed: '+name);
 const parts=[];let n=0;for await(const b of r.body){n+=b.length;if(n>max)throw Error('Unbounded official runtime asset: '+name);parts.push(b);}return Buffer.concat(parts);
}
export async function verifySopRuntimeEquivalence({output,expected,fetcher=fetch}){
 if(!validateLiveManifest('logbook',expected))throw Error('Exact Vercel runtime identity required');
 const pin=Object.freeze({commit:expected.commit,runtime_static_sha256:expected.runtime_static_sha256});
 const assertLive=async()=>{const m=JSON.parse((await get(fetcher,'runtime-build.json',8192)).toString());if(!validateLiveManifest('logbook',m)||m.commit!==pin.commit||m.runtime_static_sha256!==pin.runtime_static_sha256)throw Error('Vercel runtime identity changed');};
 await assertLive();const local=new Map(),served=new Map();
 for(const n of sharedRuntimeFiles){local.set(n,await readFile(join(output,n)));served.set(n,await get(fetcher,n,16*1024*1024));if(!local.get(n).equals(served.get(n)))throw Error('Vercel runtime bytes changed: '+n);}
 if(computeRuntimeStaticDigest(n=>local.get(n))!==pin.runtime_static_sha256||computeRuntimeStaticDigest(n=>served.get(n))!==pin.runtime_static_sha256)throw Error('Vercel runtime digest mismatch');
 // Anonymous inspection only; no private state is read or changed.
 const url=ROOT+'api/shared/state',response=await fetcher(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
 if(response.url!==url||response.status!==401||!/no-store/i.test(response.headers.get('cache-control')??''))throw Error('Vercel anonymous API protection changed');
 await response.body?.cancel();await assertLive();return Object.freeze({runtime:pin,assetCount:sharedRuntimeFiles.length,anonymous401:true,publicationAuthorized:false});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const expected=JSON.parse(process.env.SOP_RUNTIME_PIN??'null');console.log(await verifySopRuntimeEquivalence({output:resolve('dist/shared'),expected}));}
