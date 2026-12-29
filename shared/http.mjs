import {publicError,validToken} from './store.mjs';
import {ownerPasswordVerifier} from './owner-password.mjs';
const cookieName='__Host-logbook';
const idRx='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const detailRx=new RegExp('^records/('+idRx+')$');
const historyRx=new RegExp('^records/('+idRx+')/history$');
const recRx=new RegExp('^records/('+idRx+')/(updates|edit|archive|restore|purge)$');
const inviteRx=new RegExp('^invites/('+idRx+')/revoke$');
const response=(res,code,doc)=>{
 res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});
 res.end(JSON.stringify(doc));
};
function setCookie(res,value,max){
 res.setHeader('Set-Cookie',cookieName+'='+value+'; Max-Age='+String(max)+'; Path=/; Secure; HttpOnly; SameSite=Strict');
}
function cookie(header=''){return header.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);}
async function parse(req){
 if(!req.headers['content-type']?.toLowerCase().startsWith('application/json'))throw publicError(415,'請從機台日誌表單送出');
 let body=req.body;
 if(body===undefined){
   const chunks=[];let size=0;for await(const buf of req){size+=buf.length;if(size>65536)throw publicError(413,'內容太長');chunks.push(buf);}
   body=Buffer.concat(chunks).toString('utf8');
 }
 if(typeof body==='string'||Buffer.isBuffer(body)){
   if(Buffer.byteLength(body)>65536)throw publicError(413,'內容太長');
   try{body=JSON.parse(String(body));}catch{throw publicError(400,'格式不正確');}
 }
 if(!body||typeof body!=='object'||Array.isArray(body)||Buffer.byteLength(JSON.stringify(body))>65536)throw publicError(400,'表單格式或長度不正確');
 return body;
}
export function buildHandler({store,origin,recordReadPilot=false,recordEpochPilot=false,recordHistoryPilot=false,recordFacetPagingPilot=false,recordPresentationPilot=false,recordPresentationRole,ownerPasswordHash}){
 const verifyOwnerPassword=ownerPasswordVerifier(ownerPasswordHash);
 if(!origin)throw Error('未設定 LOGBOOK_ORIGIN');
 const allowed=new URL(origin).origin;
 const boundedReads=recordReadPilot===true;
 const lazyHistory=boundedReads&&recordEpochPilot===true&&recordHistoryPilot===true;
 const pagedFacets=boundedReads&&recordEpochPilot===true&&recordFacetPagingPilot===true;
 const presentation=recordPresentationPilot===true;
 const recordViewsReady=lazyHistory&&pagedFacets;
 const showPaged=actor=>presentation&&(recordPresentationRole===undefined||recordPresentationRole===actor.role);
 if(recordPresentationRole!==undefined&&recordPresentationRole!=='viewer')throw Error('無法辨識分頁適用權限');
 if(allowed!==origin||(!origin.startsWith('https://')&&!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)))throw Error('LOGBOOK_ORIGIN 必須是 HTTPS 正式網址');
 return async(req,res)=>{
   try{
     const target=new URL(req.url,origin), route=target.searchParams.get('route')||target.pathname.replace(/^\/api\/shared\//,'');
     if(!['POST','GET'].includes(req.method)){response(res,405,{error:'不支援的操作'});return;}
     if(req.method==='POST'&&req.headers.origin!==allowed)throw publicError(403,'請從機台日誌網址操作');
     if(req.method==='GET'&&route==='owner-login'){response(res,200,{enabled:verifyOwnerPassword!==null});return;}
     if(req.method==='POST'&&route==='owner-login'){
       if(!verifyOwnerPassword)throw publicError(404,'尚未啟用管理者密碼，請使用原管理連結');
       const {password}=await parse(req);
       const data=verifyOwnerPassword(password)?await store.redeemOwner():null;
       if(!data)throw publicError(401,'管理者密碼不正確或管理權限已到期');
       setCookie(res,data.session,Math.max(0,Math.floor((new Date(data.expiresAt)-Date.now())/1000)));
       response(res,204,null);return;
     }
     if(req.method==='POST'&&route==='redeem'){
       const {token}=await parse(req);
       const data=validToken(token)?await store.redeem(token):null;
       if(!data)throw publicError(401,'邀請連結不存在、已停用或過期');
       setCookie(res,data.session,Math.max(0,Math.floor((new Date(data.expiresAt)-Date.now())/1000)));
       response(res,204,null);return;
     }
     const session=cookie(req.headers.cookie);
     const detail=boundedReads&&req.method==='GET'?route.match(detailRx):null;
     const history=lazyHistory&&req.method==='GET'?route.match(historyRx):null;
     if(lazyHistory&&req.method==='GET'&&(detail||history)){
       const allowedParams=history?['route','archive','kind','cursor']:['route','archive'];
       const result=await store.protectedHistory(session,{id:(detail??history)[1],kind:history?'history':'detail',
        archive:target.searchParams.getAll('archive'),stream:target.searchParams.getAll('kind'),cursor:target.searchParams.getAll('cursor'),
        extraParameters:[...target.searchParams.keys()].some(k=>!allowedParams.includes(k))});
       response(res,200,result);return;
     }
     if(boundedReads&&req.method==='GET'&&(detail||route==='record-facets')){
       const result=await store.protectedRead(session,{kind:detail?'detail':'facets',id:detail?.[1],archive:target.searchParams.getAll('archive')});
       response(res,200,result);return;
     }
     const actor=await store.identity(session);
     if(!actor)throw publicError(401,'請用有效的邀請連結開啟');
     if(req.method==='GET'&&route==='record-view'){
       if(showPaged(actor)&&!recordViewsReady)throw publicError(503,'分頁清單尚未準備好');
       response(res,200,{contract:1,mode:showPaged(actor)?'paged':'legacy'});return;
     }
     if(req.method==='GET'&&route==='session'){response(res,200,{role:actor.role,label:actor.label});return;}
     if(pagedFacets&&req.method==='POST'&&route==='record-facets'){response(res,200,await store.pagedFacets(session,await parse(req)));return;}
     if(req.method==='POST'&&route==='logout'){await store.logout(session);setCookie(res,'',0);response(res,204,null);return;}
     if(recordEpochPilot===true&&req.method==='POST'&&route==='record-summaries'){
       response(res,200,await store.epochSummaries(session,await parse(req)));return;
     }
     if(req.method==='GET'&&route==='records'){
       if(showPaged(actor))throw publicError(recordViewsReady?409:503,'請使用分頁清單');
       response(res,200,await store.list());return;
     }
     const rec=route.match(recRx), inv=route.match(inviteRx);
     if(req.method==='POST'&&(route==='records'||rec)){
       if(!['owner','editor'].includes(actor.role)||['restore','purge'].includes(rec?.[2])&&actor.role!=='owner')throw publicError(403,'這條連結沒有此操作權限');
       const data=await parse(req);
       response(res,201,rec?await store.modify(rec[1],rec[2],data,actor):await store.addRecord(data,actor));return;
     }
     if(route==='invites'||inv){
       if(actor.role!=='owner')throw publicError(403,'只有管理者可管理邀請');
       if(req.method==='GET'&&route==='invites'){response(res,200,await store.invites());return;}
       if(req.method==='POST'&&route==='invites'){
         const {token,...meta}=await store.addInvite(await parse(req));
         response(res,201,{...meta,link:origin+'/#invite='+token});return;
       }
       if(req.method==='POST'&&inv){
         if(!await store.revoke(inv[1]))throw publicError(404,'找不到可停用的邀請');
         response(res,204,null);return;
       }
     }
     response(res,404,{error:'找不到項目'});
   }catch(e){response(res,e.status||503,{error:e.status?e.message:'共用服務暫時無法使用',...(e.status===409&&e.code==='SUMMARY_RESTART_REQUIRED'?{code:e.code}:{})});}
 };
}
