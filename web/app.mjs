import {machines,chambers,types,statuses,search,record,followup,seed} from './core.mjs';
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const get=id=>document.getElementById(id);
const facets={machine:['機台',machines],chamber:['Chamber',chambers],type:['事件類型',types],status:['狀態',statuses]};
const selection=(key,label,choices,any=false)=>{
  const wrapper=el('label',label), select=el('select');
  select.name=key;
  if(any)select.add(new Option('全部',''));
  choices.forEach(value=>select.add(new Option(value,value)));
  wrapper.append(select);
  return {wrapper,select};
};
const input=(name,label,max)=>{
  const wrapper=el('label',label), field=el('input');
  field.name=name;field.required=true;field.maxLength=max;
  wrapper.append(field);return wrapper;
};
const filters={};
for(const [key,[label,items]] of Object.entries(facets)){
  const field=selection(key,label,items,true); filters[key]=field.select;
  field.select.addEventListener('change',render); get('filters').append(field.wrapper);
  if(key!=='status')get('entry-fields').append(selection(key,label,items).wrapper);
}
const preselect=new URLSearchParams(location.search).get('machine');
if(machines.includes(preselect)){filters.machine.value=preselect;get('entry').elements.machine.value=preselect;}
const key='machine-logbook-demo-v1';
let rows=structuredClone(seed), online=false, timer;
try{const saved=localStorage.getItem(key);if(saved)rows=JSON.parse(saved);}catch{}
function toast(msg){get('feedback').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>get('feedback').textContent='',3500);}
function sync(){
 try{localStorage.setItem(key,JSON.stringify(rows));}
 catch{toast('這個瀏覽器無法保存；本頁關閉後會遺失。');}
}
async function req(path,body){
 const r=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(4500)}:{cache:'no-store',signal:AbortSignal.timeout(4500)});
 if(!r.headers.get('content-type')?.includes('application/json'))throw new Error('無共用服務');
 const j=await r.json(); if(!r.ok)throw new Error(j.error||'儲存失敗');return j;
}
async function reload(){rows=await req('/api/records');render();}
function format(v){return new Intl.DateTimeFormat('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Taipei'}).format(new Date(v));}
function render(){
 const f={q:get('keywords').value,...Object.fromEntries(Object.entries(filters).map(([k,n])=>[k,n.value]))};
 const out=search(rows,f);get('pending').setAttribute('aria-pressed',String(f.status==='待驗證'));
 get('count').textContent='找到 '+out.length+' 筆';get('list').replaceChildren();
 if(!out.length){get('list').append(el('p','找不到符合的紀錄。試著拿掉一個篩選條件。'));return;}
 for(const r of out){
   const art=el('article');art.className='event';
   const meta=el('div');meta.className='meta';
   const left=el('strong',r.machine+' · Chamber '+r.chamber+' · '+r.type);
   const right=el('span',r.status);right.className='badge state';right.dataset.state=r.status;meta.append(left,right);
   const time=el('time',format(r.created)+' · '+r.actor);time.dateTime=r.created;
   art.append(meta,el('h3',r.action),time);
   if(r.part)art.append(el('p','料號：'+r.part));
   const list=el('ol');list.className='updates';
   r.updates.forEach(v=>list.append(el('li',format(v.at)+' · '+v.actor+' · '+v.status+'：'+v.note)));
   if(r.updates.length)art.append(list);
   const details=el('details');details.append(el('summary','補驗證／交接'));
   const form=el('form');const status=selection('status','結果',statuses);status.select.value=r.status;
   const submit=el('button','加到紀錄');submit.className='primary';
   form.append(status.wrapper,input('note','補充內容',600),submit);
   form.addEventListener('submit',async e=>{
     e.preventDefault();submit.disabled=true;const data=Object.fromEntries(new FormData(form));
     try{
       if(online){await req('/api/records/'+encodeURIComponent(r.id)+'/updates',data);await reload();}
       else{const u=followup(data,new Date().toISOString(),'本機示範');r.updates.push(u);r.status=u.status;sync();render();}
       toast('已補上，原紀錄保留');
     }catch(err){toast(err.message);}finally{submit.disabled=false;}
   });
   details.append(form);art.append(details);get('list').append(art);
 }
}
get('keywords').addEventListener('input',render);
get('pending').onclick=()=>{filters.status.value=filters.status.value==='待驗證'?'':'待驗證';render();};
get('clear').onclick=()=>{Object.values(filters).forEach(field=>field.value='');get('keywords').value='';render();};
get('entry').addEventListener('submit',async e=>{
 e.preventDefault();const form=e.currentTarget, button=form.querySelector('button');button.disabled=true;
 const data=Object.fromEntries(new FormData(form));
 try{
   if(online){await req('/api/records',data);await reload();}
   else{rows.push(record(data,globalThis.crypto?.randomUUID?.()||String(Date.now())+'-'+Math.random(),new Date().toISOString(),'本機示範'));sync();}
   form.elements.part.value='';form.elements.action.value='';get('clear').click();filters.machine.value=data.machine;render();location.hash='history';toast('已儲存，列為待驗證');
 }catch(err){toast(err.message);}finally{button.disabled=false;}
});
render();
if(location.protocol!=='file:'&&!globalThis.STANDALONE_LOGBOOK){
 req('/api/records').then(data=>{
   online=true;rows=data;get('mode').textContent='共用示範';get('notice').textContent='連線至共用示範服務。僅限假資料，正式環境須設定登入和存取權限。';render();
 }).catch(()=>{});
}
