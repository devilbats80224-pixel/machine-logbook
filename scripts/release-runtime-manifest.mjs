// This manifest contains only immutable public build identity, never records or credentials.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {sharedLaunchNames} from './shared-launch-icons.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const sharedRuntimeFiles=Object.freeze(['app.mjs','bound-editor.mjs','bounded-record-lifecycle.mjs','core.mjs','index.html','paged-viewer.mjs','style.css','summary-contract.mjs','summary-ui.mjs','summary-view.mjs',...sharedLaunchNames].sort());
export function computeRuntimeStaticDigest(read){
 const rows=sharedRuntimeFiles.map(name=>{const b=read(name);if(!Buffer.isBuffer(b)||b.length<1||b.length>16*1024*1024)throw Error('Invalid shared runtime asset: '+name);return [name,b.length,sha(b)];});
 return sha(JSON.stringify(rows));
}
export function writeRuntimeManifest({output,commit}){
 if(!/^[a-f0-9]{40}$/u.test(commit??''))throw Error('Expected exact Vercel Git-source SHA');
 const runtime_static_sha256=computeRuntimeStaticDigest(name=>{const file=join(output,name);if(!lstatSync(file).isFile())throw Error('Runtime asset not a regular file: '+name);return readFileSync(file);});
 const manifest={commit,runtime_static_sha256};
 writeFileSync(join(output,'runtime-build.json'),JSON.stringify(manifest)+'\n',{flag:'wx',mode:0o644});
 return Object.freeze(manifest);
}
