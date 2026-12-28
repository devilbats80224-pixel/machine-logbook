import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {sharedLaunchHead,sharedLaunchHtml,sharedLaunchBytes,sharedLaunchNames} from '../scripts/shared-launch-icons.mjs';
import {sharedRuntimeFiles} from '../scripts/release-runtime-manifest.mjs';
test('exact matching FabHub launch metadata; no invitation URL, new display mode or runtime bypass',()=>{
 const read=n=>readFileSync('web/'+n),bytes=sharedLaunchBytes(read),manifest=JSON.parse(bytes.get('manifest.webmanifest'));
 assert.deepEqual([manifest.id,manifest.start_url,manifest.scope,manifest.display],['./','./','./','browser']);
 assert.deepEqual(manifest.icons.map(i=>[i.src,i.sizes,i.purpose]),[['./icon-192.png','192x192','any'],['./icon-512.png','512x512','any maskable']]);
 for(const size of [180,192,512]){const raw=bytes.get('icon-'+size+'.png');assert.deepEqual([raw.readUInt32BE(16),raw.readUInt32BE(20),raw[25]],[size,size,2]);}
 const original=read('index.html').toString().replace('<head>','<head><meta name="logbook-mode" content="shared">'),next=sharedLaunchHtml(original);assert.equal(next.replace(sharedLaunchHead,''),original);
 assert.ok(sharedLaunchNames.every(n=>sharedRuntimeFiles.includes(n)));
 assert.throws(()=>sharedLaunchBytes(n=>n==='icon-192.png'?Buffer.from('changed'):read(n)),/hash mismatch/);
 assert.throws(()=>sharedLaunchHtml(next),/shared app head/);
});
