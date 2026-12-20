import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,cp,readFile,rm,readdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
test('default package has no fixture presenter; exact isolated package mounts a bounded viewer and preserves filters',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'logbook-viewer-package-'));
 try{
  for(const part of ['web','prototype','build-shared.mjs'])await cp(new URL('../'+part,import.meta.url),join(dir,part),{recursive:true});
  const build=args=>execFileSync(process.execPath,['build-shared.mjs',...args],{cwd:dir});
  build([]);
  assert.deepEqual((await readdir(join(dir,'dist/shared'))).sort(),['app.mjs','core.mjs','index.html','style.css']);
  assert.doesNotMatch(await readFile(join(dir,'dist/shared/index.html'),'utf8'),/logbook-viewer-presentation/u);
  build(['--viewer-presentation-fixture']);
  const stage=join(dir,'dist/viewer-presentation-fixture');
  assert.match(await readFile(join(stage,'index.html'),'utf8'),/logbook-viewer-presentation.+fixture-only/u);
  const {mountPagedViewer,viewerRequest}=await import(pathToFileURL(join(stage,'pilot/paged-viewer.mjs')));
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
