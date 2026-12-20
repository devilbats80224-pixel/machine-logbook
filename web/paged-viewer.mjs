import {mountContractSummaryView} from './summary-contract.mjs';

const capabilities={protectedSummaries:true,collectionEpoch:true,protectedDetail:true,
 protectedHistory:true,pagedFacets:true,sameOriginRecordWrites:true,draftReconciliation:true};
export function viewerRequest(req,path,{method='GET',body,signal}={}){
 const boundedPost=method==='POST'&&/^\/api\/shared\/record-(?:summaries|facets)$/u.test(path);
 const boundedGet=method==='GET'&&/^\/api\/shared\/records\/[a-f0-9-]{36}(?:\/history)?(?:\?[^#]*)?$/u.test(path);
 if(!boundedPost&&!boundedGet)throw Error('分頁只允許已核准的讀取路徑');
 return req(path.replace(/^\/api\/shared\//u,'/api/'),boundedPost?body:undefined,{signal});
}
export function mountPagedViewer({get,req,readFilters,modelChoices,setModel,mount=mountContractSummaryView}){
 const root=get('list'),doc=root.ownerDocument,make=(tag,text)=>{
  const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;
 };
 const tabs=get('model-tabs'),count=get('count'),detail=make('section'),info=make('p'),trail=make('div');
 const historyButtons=['handoff','revision'].map(lane=>{
  const b=make('button',lane==='handoff'?'讀取下一段交接':'讀取下一段修訂');b.type='button';b.hidden=true;
  b.onclick=()=>view.readHistory(lane);return b;
 });
 detail.append(info,...historyButtons,trail);root.before(detail);
 let change,view,archive=readFilters().archive===true;
 const facetState=new Map();
 const modelNames=new Set(modelChoices),active=()=>readFilters().model;
 const drawTabs=()=>tabs.replaceChildren(...['',...modelNames].map(model=>{
  const b=make('button',model||'全部機型');b.type='button';b.className='chip';
  b.setAttribute('aria-pressed',String(active()===model));b.onclick=()=>setModel(model);return b;
 }));
 drawTabs(); count.textContent='分頁唯讀試用';
 view=mount({root,controls:{read:readFilters,onChange:fn=>{change=fn;}},
  capabilities,role:'viewer',request:(path,options)=>viewerRequest(req,path,options),
  showRecord:value=>{
   info.textContent=value?[value.record.machine,...value.record.actions,...value.record.parts].join(' · '):'';
   historyButtons.forEach((b,i)=>{b.hidden=!value?.record.historyLinks?.[i===0?'handoff':'revision'];});
  },
  showHistory:data=>{
   trail.replaceChildren(...data.items.map(({entry})=>make('p',entry.note??entry.previous?.actions?.join('、')??entry.kind??'')));
   if(data.phase==='locked'){tabs.replaceChildren();modelNames.clear();count.textContent='這個連結已沒有權限';}
   if(data.phase==='stale')trail.append(make('p','歷史已更新，請重新開啟這筆紀錄。'));
   if(data.lane&&!data.more)historyButtons[data.lane==='handoff'?0:1].hidden=true;
  },
  showFacets:data=>{
   if(!data.facet)return;
   facetState.set(data.facet,{more:data.more===true,archive:data.criteria?.archive===true});
   if(data.phase!=='ready')return;
   if(data.facet==='model'){data.items.forEach(x=>modelNames.add(x));drawTabs();}
   if(data.facet==='chamber'){
    const chamber=get('filters').querySelector('select[name="chamber"]');
    const current=chamber.value;chamber.replaceChildren(...['',...data.items].map(x=>{
      const o=make('option',x||'全部');o.value=x;return o;
    }));chamber.value=current;
   }
  }});
 const facets=[
  {scope:'filter',facet:'model'},
  {scope:'filter',facet:'chamber'},
 ];
 const facetControls=facets.map(f=>{
  const b=make('button',f.facet==='model'?'讀取更多機型':'讀取更多 Chamber');
  b.type='button';b.onclick=()=>{
   const current=readFilters().archive===true,state=facetState.get(f.facet);
   return view.readFacet({...f,archive:current,more:state?.archive===current&&state.more===true});
  };return b;
 });
 tabs.after(...facetControls);
 return {ready:view.ready,refreshFilters:()=>{
  const next=readFilters().archive===true;
  if(next!==archive){archive=next;facetState.clear();}
  drawTabs();return change?.();
 }, restart:()=>change?.()};
}
