import {createStore,poolFromEnv} from '../shared/store.mjs';
import {buildHandler} from '../shared/http.mjs';
let handler;
export default async function(req,res){
 try{
   const origin=process.env.LOGBOOK_ORIGIN;
   if(!origin?.startsWith('https://'))throw Error('production origin missing');
   handler??=buildHandler({store:createStore(poolFromEnv()),origin});
   await handler(req,res);
 }catch{
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
   res.end(JSON.stringify({error:'共用服務暫未設定'}));
 }
}
