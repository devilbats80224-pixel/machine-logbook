import {createHash} from 'node:crypto';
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
  await mkdir(join(dir,'scripts'));await cp(new URL('../scripts/illustrated-sop.mjs',import.meta.url),join(dir,'scripts/illustrated-sop.mjs'));
  const build=args=>execFileSync(process.execPath,['build-shared.mjs',...args],{cwd:dir});
  build([]);
  const stage=join(dir,'dist/shared');
 const guideSource=JSON.parse(await readFile(new URL('../illustrated-sop/capture.json',import.meta.url),'utf8')).extra.source;
 for(const [k,n] of Object.entries({html:'index.html',app:'app.mjs',css:'style.css'}))assert.equal(createHash('sha256').update(await readFile(join(stage,n))).digest('hex'),guideSource[k],'actual captured shared source '+k);
  assert.deepEqual((await readdir(stage)).sort(),['app.mjs','bound-editor.mjs','bounded-record-lifecycle.mjs','core.mjs','index.html','paged-viewer.mjs','sop','style.css','summary-contract.mjs','summary-ui.mjs','summary-view.mjs']);
  assert.deepEqual((await readdir(join(stage,'sop'))).sort(),['images','index.html','style.css']);
  for(const name of ["index.html", "style.css", "images/01-new.png", "images/02-action.png", "images/03-save.png", "images/04-search.png", "images/01-new-mobile.png", "images/02-action-mobile.png", "images/02-part-mobile.png", "images/03-save-mobile.png", "images/04-search-mobile.png", "images/05-edit-desktop.png", "images/05-save-edit-desktop.png", "images/05-handoff-desktop.png", "images/05-handoff-save-desktop.png", "images/06-delete-desktop.png", "images/06-restore-desktop.png", "images/07-manage-desktop.png", "images/07-create-desktop.png", "images/07-copy-desktop.png", "images/07-revoke-desktop.png", "images/05-edit-mobile.png", "images/05-save-edit-mobile.png", "images/05-handoff-mobile.png", "images/05-handoff-save-mobile.png", "images/06-delete-mobile.png", "images/06-restore-mobile.png", "images/07-manage-mobile.png", "images/07-create-mobile.png", "images/07-copy-mobile.png", "images/07-revoke-mobile.png"]){
   assert.deepEqual(await readFile(join(stage,'sop',name)),await readFile(new URL('../illustrated-sop/'+name,import.meta.url)));
  }
  assert.doesNotMatch(await readFile(join(stage,'index.html'),'utf8'),/logbook-viewer-presentation/u);
  const {mountPagedViewer,viewerRequest}=await import(pathToFileURL(join(stage,'paged-viewer.mjs')));
  const doc={createElement(tag){return {tag,ownerDocument:doc,children:[],attrs:{},append(...items){this.children.push(...items);},
    replaceChildren(...items){this.children=items;},setAttribute(k,v){this.attrs[k]=v;},before(...n){this.preceding=n;},after(...n){this.following=n;}};}};
  const nodes=Object.fromEntries(['list','model-tabs','count','filters'].map(id=>[id,doc.createElement('div')]));
  const requests=[];let filters={q:'合成',model:'SYN',chamber:'SYN-CH',dateFrom:'2026-12-31',dateTo:'2027-01-01',archive:false};
  const req=async(path,body)=>{requests.push([path,body]);return {items:[],nextCursor:null};};
  const v=mountPagedViewer({get:id=>nodes[id],req,readFilters:()=>filters,modelChoices:['SYN'],setModel:()=>{}});
  await v.ready;
  assert.deepEqual(requests[0],['/api/record-summaries',{...filters,pageSize:30}]);
  filters={...filters,q:'下一批',archive:true};await v.refreshFilters();
  assert.deepEqual(requests[1],['/api/record-summaries',{...filters,pageSize:30}]);
  await v.restart();assert.equal(requests.length,3);
  assert.throws(()=>viewerRequest(req,'/api/shared/records'),/只允許/u);
  assert.throws(()=>viewerRequest(req,'/api/shared/records/00000000-0000-4000-8000-000000000000/edit',{method:'POST',body:{}}),/只允許/u);
 }finally{await rm(dir,{recursive:true,force:true});}
});
