import {createServer} from 'node:http';
import {mkdirSync,appendFileSync,readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {record,followup,seed} from './web/core.mjs';
const dir=resolve(import.meta.dirname,'web');
const file=resolve(process.env.LOGBOOK_DATA||'data/demo.jsonl');
mkdirSync(dirname(file),{recursive:true,mode:0o700});
export function load(file) {
 const rows=structuredClone(seed);
 let raw;
 try{raw=readFileSync(file,'utf8');}catch(e){if(e.code==='ENOENT')return rows;throw e;}
 for(const line of raw.trim().split('\n').filter(Boolean)){
   const event=JSON.parse(line);
   if(event.kind==='record')rows.push(event.value);
   else if(event.kind==='update'){
     const r=rows.find(x=>x.id===event.id);if(!r)throw Error('invalid ledger');
     r.status=event.value.status;r.updates.push(event.value);
   }
 }
 return rows;
}
const assets={'/':['index.html','text/html'],'/index.html':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.mjs':['app.mjs','text/javascript'],'/core.mjs':['core.mjs','text/javascript']};
const respond=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));};
async function body(req){
 if(!req.headers['content-type']?.startsWith('application/json'))throw Error('請從機台日誌表單送出');
 const chunks=[];let size=0;for await(const buf of req){size+=buf.length;if(size>8192)throw Error('內容太長');chunks.push(buf);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const rows=load(file);
const save=e=>appendFileSync(file,JSON.stringify(e)+'\n',{mode:0o600});
const app=createServer(async(req,res)=>{
 try {
   const path=new URL(req.url,'http://localhost').pathname;
   if(req.method==='GET'&&assets[path]){
     const [name,type]=assets[path];res.writeHead(200,{'Content-Type':type+'; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});res.end(readFileSync(resolve(dir,name)));return;
   }
   if(req.method==='GET'&&path==='/api/records'){respond(res,200,rows);return;}
   if(req.method==='POST'&&(path==='/api/records'||/^\/api\/records\/[a-z0-9-]+\/updates$/.test(path))){
     const origin=req.headers.origin;if(origin&&new URL(origin).host!==req.headers.host){respond(res,403,{error:'不接受 Form 以外的跨站請求'});return;}
     const data=await body(req), now=new Date().toISOString(), actor='共用示範';
     if(path==='/api/records'){
       const value=record(data,randomUUID(),now,actor);save({kind:'record',value});rows.push(value);respond(res,201,value);return;
     }
     const id=path.split('/')[3];const r=rows.find(x=>x.id===id);
     if(!r){respond(res,404,{error:'找不到紀錄'});return;}
     const value=followup(data,now,actor);save({kind:'update',id,value});r.updates.push(value);r.status=value.status;respond(res,201,value);return;
   }
   respond(res,404,{error:'找不到項目'});
 }catch(e){respond(res,400,{error:(e instanceof SyntaxError||e.code)?'無法儲存，請再試一次':e.message});}
});
app.listen(Number(process.env.PORT||0),'127.0.0.1',()=>console.log(app.address().port));
