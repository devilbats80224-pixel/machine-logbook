import {createStore,poolFromEnv} from '../shared/store.mjs';
import {buildHandler} from '../shared/http.mjs';
import {pagedLogbookRequested,requireQualifiedEpoch} from '../shared/qualified-epoch.mjs';
// Separate deployment/migration review must supply a verified epoch before
// selecting this policy. The deployed entry below does not enable it.
export function createLogbookApi({store,origin,pagedViewers=false,pagedEditors=false,ownerPasswordHash}){
 const activated=pagedViewers===true;
 if(pagedEditors===true&&!activated)throw Error('分頁模式尚未驗證');
 return buildHandler({store,origin,recordReadPilot:activated,recordEpochPilot:activated,
  recordHistoryPilot:activated,recordFacetPagingPilot:activated,recordPresentationPilot:activated,
  recordPresentationRole:pagedEditors===true?undefined:'viewer',ownerPasswordHash});
}
let handler,pool,lastMode,lastPasswordHash;
export default async function(req,res){
 try{
   const origin=process.env.LOGBOOK_ORIGIN;
   if(!origin?.startsWith('https://'))throw Error('production origin missing');
   const enabled=pagedLogbookRequested(process.env.LOGBOOK_PAGED_READS);
   pool??=poolFromEnv();
   if(enabled)await requireQualifiedEpoch(pool);
   const ownerPasswordHash=process.env.LOGBOOK_OWNER_PASSWORD_SHA256;
   if(!handler||lastMode!==enabled||lastPasswordHash!==ownerPasswordHash){
     handler=createLogbookApi({store:createStore(pool),origin,pagedViewers:enabled,pagedEditors:enabled,ownerPasswordHash});
     lastMode=enabled;lastPasswordHash=ownerPasswordHash;
   }
   await handler(req,res);
 }catch{
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
   res.end(JSON.stringify({error:'共用服務暫未設定'}));
 }
}
