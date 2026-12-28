import {createPagedLogbook} from './summary-ui.mjs';

// Optional protected test mount. Existing filter controls and full-record forms
// are supplied by the caller, not reimplemented on incomplete summary data.
export function mountSummaryView({root,controls,api,capabilities,facets,role,openDetail,openEditor,openHandoff,createController=createPagedLogbook}){
 const dom=root.ownerDocument;
 const node=(tag,text)=>{const x=dom.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
 const button=(text,action)=>{const b=node('button',text);b.type='button';b.onclick=action;return b;};
 const host=node('section'),status=node('p'),list=node('div'),more=button('載入更多紀錄',()=>ui.loadMore());
 const restart=button('重新讀取分頁',()=>ui.restart());
 status.setAttribute('aria-live','polite');
 host.append(status,list,more,restart);
 const show=v=>{
  status.textContent={stale:'紀錄清單有變動。請重新讀取，舊結果不會混進新的清單。',
   locked:'沒有讀取紀錄的權限。',retry:'清單暫時無法讀取，請重新讀取。',
   'invalid-date':'開始日期不可晚於結束日期。',loading:'正在讀取……','loading-more':'正在載入更多紀錄……'}[v.phase]
   ??'已載入 '+v.loadedCount+' 筆'+(v.canLoadMore?'，還可繼續載入。':'');
  const groups=[];
  for(const g of v.groups){
   const model=node('section'),modelButton=button(g.model+' · 已載入 '+g.count,()=>ui.toggleGroup(g.model));
   modelButton.setAttribute('aria-expanded',String(g.open));model.append(modelButton);
   if(g.open)for(const m of g.months){
    const month=node('section'),mb=button(m.period+' · 已載入 '+m.count,()=>ui.toggleGroup(g.model,m.period));
    mb.setAttribute('aria-expanded',String(m.open));month.append(mb);
    for(const r of m.rows){
     const row=node('article'),meta=node('p',r.machine+' · Chamber '+r.chamber);row.className='paged-record-row';
     const action=(text,kind)=>{const b=button(text,()=>ui.openRecord(r.id,kind));b.className='quiet';b.disabled=v.phase!=='ready';return b;};
     row.append(meta,action('查看完整紀錄','read'));
     if(!r.archived&&['owner','editor'].includes(role))
      row.append(action('編輯','edit'),action('刪除紀錄…','read'),action('補驗證／交接','handoff'));
     month.append(row);
    }
    model.append(month);
   }
   groups.push(model);
  }
  list.replaceChildren(...groups);
  more.hidden=!v.canLoadMore;restart.hidden=!v.canRestart;
 };
 const ui=createController({api,capabilities,facets,role,openDetail,openEditor,openHandoff,render:show});
 if(!ui.enabled)return ui;
 const current=controls.read;
 const refresh=()=>ui.setFilters(current());
 controls.onChange(refresh);
 root.append(host);const ready=refresh();
 return {...ui,ready};
}
