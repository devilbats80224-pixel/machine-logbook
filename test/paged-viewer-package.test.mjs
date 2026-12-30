import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,cp,readFile,rm,readdir,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
test('normal shared package mounts the bounded viewer and preserves filters without fixture assets',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'logbook-viewer-package-'));
 try{
  for(const part of ['web','prototype','build-shared.mjs','illustrated-sop'])await cp(new URL('../'+part,import.meta.url),join(dir,part),{recursive:true});
  await mkdir(join(dir,'scripts'));for(const file of ['illustrated-sop.mjs','static-sop-policy.mjs','release-runtime-manifest.mjs','shared-launch-icons.mjs'])await cp(new URL('../scripts/'+file,import.meta.url),join(dir,'scripts',file));
  const build=args=>execFileSync(process.execPath,['build-shared.mjs',...args],{cwd:dir});
  build([]);
  const stage=join(dir,'dist/shared');
 // The independent guide ships only current screenshots; old receipts remain in history.
 // The normal packaged runtime must instead match the current source.
 for(const n of ['app.mjs','style.css','paged-viewer.mjs','summary-contract.mjs','summary-view.mjs'])assert.deepEqual(await readFile(join(stage,n)),await readFile(new URL('../web/'+n,import.meta.url)),'current packaged source '+n);
 const html=await readFile(join(stage,'index.html'),'utf8');
 assert.match(html,/logbook-mode" content="shared"/);assert.match(html,/id="mode">尚未登入/);assert.doesNotMatch(html,/DEMO-OR-042/);
  assert.deepEqual((await readdir(stage)).sort(),['app.mjs','bound-editor.mjs','bounded-record-lifecycle.mjs','core.mjs','icon-180.png','icon-192.png','icon-512.png','index.html','manifest.webmanifest','paged-viewer.mjs','sop','style.css','summary-contract.mjs','summary-ui.mjs','summary-view.mjs']);
  assert.deepEqual((await readdir(join(stage,'sop'))).sort(),['images','index.html','style.css']);
  const screenshots=["daily-01-start","daily-02-action","daily-03-save","daily-04-search","daily-04-facets","05-row-actions","05-save-edit","06-delete","06-restore","06-purge","07-viewer-role","new-fields","new-chamber","saved-result","handoff-form","handoff-save","invite-form","invite-create","invite-result"].flatMap(x=>["desktop","mobile"].map(m=>x+"-"+m+".png"));
  assert.deepEqual((await readdir(join(stage,"sop/images"))).sort(),[...screenshots].sort());
  for(const name of ["index.html", "style.css", ...screenshots.map(n=>"images/"+n)]){
   assert.deepEqual(await readFile(join(stage,'sop',name)),await readFile(new URL('../illustrated-sop/'+name,import.meta.url)));
  }
  assert.doesNotMatch(await readFile(join(stage,'index.html'),'utf8'),/logbook-viewer-presentation/u);
  const {mountPagedViewer,viewerRequest}=await import(pathToFileURL(join(stage,'paged-viewer.mjs')));
  const doc={createElement(tag){return {tag,ownerDocument:doc,children:[],attrs:{},append(...items){this.children.push(...items);},
    replaceChildren(...items){this.children=items;},setAttribute(k,v){this.attrs[k]=v;},before(...n){this.preceding=n;},after(...n){this.following=n;}};}};
  const nodes=Object.fromEntries(['list','model-tabs','count','filters','model-suggestions'].map(id=>[id,doc.createElement('div')]));
  const chamber=doc.createElement('select');chamber.value='SYN-CH';nodes.filters.querySelector=()=>chamber;
  const requests=[];let filters={q:'合成',model:'SYN',chamber:'SYN-CH',dateFrom:'2026-12-31',dateTo:'2027-01-01',archive:false};
  const req=async(path,body)=>{requests.push([path,body]);
   if(path==='/api/record-facets'){
    if(body.facet==='model'&&!body.archive&&!body.cursor)return {items:['SYN'],nextCursor:'next'};
    if(body.facet==='model')return {items:[body.archive?'ARCHIVE-REAL':'SECOND-REAL'],nextCursor:null};
    return {items:[body.archive?'ARCHIVE-CH':'SYN-CH'],nextCursor:null};
   }
   return {items:[],nextCursor:null};};
  const v=mountPagedViewer({get:id=>nodes[id],req,readFilters:()=>filters,modelChoices:['示範 5500'],setModel:()=>{}});
  await v.ready;await v.facetsReady;
  assert.equal(nodes['model-tabs'].children.some(x=>x.textContent==='示範 5500'),false,'Production shared viewer must not render demonstration model choices');
  assert.deepEqual(requests[0],['/api/record-summaries',{...filters,pageSize:30}]);
  assert.deepEqual(nodes['model-tabs'].children.map(v=>v.textContent),['全部機型','SYN','SECOND-REAL']);
  assert.equal(nodes.count.textContent,'唯讀紀錄');
  assert.equal(requests.filter(([p])=>p==='/api/record-facets').length,3);
  filters={...filters,q:'下一批',archive:true};await v.refreshFilters();
  assert.deepEqual(requests.filter(([p])=>p==='/api/record-summaries').at(-1),['/api/record-summaries',{...filters,pageSize:30}]);
  await v.restart();assert.equal(requests.filter(([p])=>p==='/api/record-summaries').length,3);
  // Current package auto-enumerates a bounded set and leaves larger lists
  // searchable by the exact server prefix rather than an unbounded loop.
  const limited=Object.fromEntries(['list','model-tabs','count','filters','model-suggestions'].map(id=>[id,doc.createElement('div')]));
  const limitedChamber=doc.createElement('select');limitedChamber.value='';limited.filters.querySelector=()=>limitedChamber;
  const facetRequests=[];
  const limitedViewer=mountPagedViewer({get:id=>limited[id],role:'owner',readFilters:()=>({archive:false,model:''}),setModel(){},async req(path,body){
   if(path!=='/api/record-facets')return {items:[],nextCursor:null};
   facetRequests.push(body);
   if(body.facet==='chamber')return {items:['REAL-CH'],nextCursor:null};
   if(body.prefix)return {items:['XYZ-REAL'],nextCursor:null};
   const page=body.cursor?Number(body.cursor):0;
   return {items:Array.from({length:40},(_,i)=>'MODEL-'+(page*40+i)),nextCursor:String(page+1)};
  }});
  await limitedViewer.ready;await limitedViewer.facetsReady;
  assert.equal(limited.count.textContent,'可編輯紀錄');
  assert.equal(facetRequests.filter(x=>x.facet==='model').length,3);
  assert.equal(limited['model-tabs'].children.length,121);
  const lookup=limited['model-tabs'].following[0];
  assert.equal(lookup.hidden,false);
  lookup.children[0].value='XYZ';lookup.children[0].oninput();
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.equal(facetRequests.at(-1).prefix,'XYZ');
  assert.deepEqual(limited['model-tabs'].children.map(n=>n.textContent),['全部機型','XYZ-REAL']);
  assert.throws(()=>viewerRequest(req,'/api/shared/records'),/只允許/u);
  assert.throws(()=>viewerRequest(req,'/api/shared/records/00000000-0000-4000-8000-000000000000/edit',{method:'POST',body:{}}),/只允許/u);
 }finally{await rm(dir,{recursive:true,force:true});}
});
