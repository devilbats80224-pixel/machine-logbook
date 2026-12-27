import {observeReleaseScope} from './sop-release-observe.mjs';
const q=await observeReleaseScope({cwd:process.cwd(),project:process.env.SOP_PROJECT,base:process.env.SOP_BASE,head:process.env.SOP_HEAD});
console.log('lane='+q.lane);
if(q.lane==='docs-candidate'){
 console.log('runtime='+q.live);
 console.log('runtime_pin='+JSON.stringify(q.runtimePin));
}
