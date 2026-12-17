import {publicError,validToken} from './store.mjs';
const cookieName='__Host-logbook';
const idRx='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const recRx=new RegExp('^records/('+idRx+')/(updates|edit|archive|restore)$');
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
export function buildHandler({store,origin}){
 if(!origin)throw Error('未設定 LOGBOOK_ORIGIN');
 const allowed=new URL(origin).origin;
 if(allowed!==origin||(!origin.startsWith('https://')&&!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)))throw Error('LOGBOOK_ORIGIN 必須是 HTTPS 正式網址');
 return async(req,res)=>{
   try{
     const target=new URL(req.url,origin), route=target.searchParams.get('route')||target.pathname.replace(/^\/api\/shared\//,'');
     if(!['POST','GET'].includes(req.method)){response(res,405,{error:'不支援的操作'});return;}
     if(req.method==='POST'&&req.headers.origin!==allowed)throw publicError(403,'請從機台日誌網址操作');
     if(req.method==='POST'&&route==='redeem'){
       const {token}=await parse(req);
       const data=validToken(token)?await store.redeem(token):null;
       if(!data)throw publicError(401,'邀請連結不存在、已停用或過期');
       setCookie(res,data.session,Math.max(0,Math.floor((new Date(data.expiresAt)-Date.now())/1000)));
       response(res,204,null);return;
     }
     const session=cookie(req.headers.cookie), actor=await store.identity(session);
     if(!actor)throw publicError(401,'請用有效的邀請連結開啟');
     if(req.method==='GET'&&route==='session'){response(res,200,{role:actor.role,label:actor.label});return;}
     if(req.method==='POST'&&route==='logout'){await store.logout(session);setCookie(res,'',0);response(res,204,null);return;}
     if(req.method==='GET'&&route==='records'){response(res,200,await store.list());return;}
     const rec=route.match(recRx), inv=route.match(inviteRx);
     if(req.method==='POST'&&(route==='records'||rec)){
       if(!['owner','editor'].includes(actor.role)||rec?.[2]==='restore'&&actor.role!=='owner')throw publicError(403,'這條連結沒有此操作權限');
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
   }catch(e){response(res,e.status||503,{error:e.status?e.message:'共用服務暫時無法使用'});}
 };
}
