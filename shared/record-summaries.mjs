import {createHash} from 'node:crypto';
import {search,taipeiInput} from '../web/core.mjs';
import {activeReadAuthorization} from './protected-record-read.mjs';

const queryKeys=['model','machine','chamber','type','shift','status','q','dateFrom','dateTo','archive','pageSize','cursor'];
const predicates=['model','machine','chamber','type','shift','status'];
const bounds={model:60,machine:60,chamber:48,type:16,shift:16,status:16,q:1024};
const maxCandidates=200;
const format=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const invalid=()=>Object.assign(new Error('請檢查清單篩選或接續位置'),{status:400});
function validDay(day){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(day)||day.startsWith('0000'))return false;
 const t=Date.parse(day+'T00:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===day;
}
function exactCursorTime(value){
 if(typeof value!=='string'||!format.test(value)||!validDay(value.slice(0,10)))return false;
 const ms=value.slice(0,23)+'Z',t=Date.parse(ms);
 return Number.isFinite(t)&&new Date(t).toISOString()===ms;
}
function parse(input,versioned){
 if(Object.keys(input).some(k=>!queryKeys.includes(k)))throw invalid();
 const criteria={};
 for(const [k,max] of Object.entries(bounds)){
   const value=input[k]??'';
   if(typeof value!=='string'||value.length>max||value.includes('\0'))throw invalid();
   criteria[k]=value.trim();
 }
 for(const day of ['dateFrom','dateTo']){
   criteria[day]=input[day]??'';
   if(criteria[day]!==''&&!validDay(criteria[day]))throw invalid();
 }
 if(criteria.dateFrom&&criteria.dateTo&&criteria.dateFrom>criteria.dateTo)throw invalid();
 criteria.archive=input.archive??false;
 if(typeof criteria.archive!=='boolean')throw invalid();
 const pageSize=input.pageSize??30;
 if(!Number.isInteger(pageSize)||pageSize<1||pageSize>50)throw invalid();
 // Bind continuation to the normalized request, not to user identity. Every
 // request still requires existing authorization; a cursor is never a credential.
 const signature=createHash('sha256').update(JSON.stringify(criteria)).digest('base64url');
 let after,expectedStamp;
 if(input.cursor!==undefined&&input.cursor!==null){
   const c=input.cursor;
   if(typeof c!=='string'||c.length>(versioned?384:256)||!/^[\w-]+$/u.test(c))throw invalid();
   let decoded;
   try{
      const bytes=Buffer.from(c,'base64url');
      if(bytes.toString('base64url')!==c)throw invalid();
      decoded=JSON.parse(bytes.toString('utf8'));
   }catch{throw invalid();}
   if(!Array.isArray(decoded)||decoded.length!==(versioned?5:4)||decoded[0]!==signature||
      !exactCursorTime(decoded[1])||!exactCursorTime(decoded[2])||typeof decoded[3]!=='string'||!uuid.test(decoded[3])||versioned&&(typeof decoded[4]!=='string'||!(/^[a-f0-9]{64}$/u.test(decoded[4]))))throw invalid();
   after=decoded.slice(1,4);
   expectedStamp=decoded[4];
 }
 return {criteria,pageSize,signature,after,expectedStamp};
}
// Use the existing native ISO timestamps and a UUID tie-breaker. The cursor
// keeps SQL microsecond precision even when a displayed timestamp uses ms.
const eventKey="COALESCE((doc->>'eventAt')::timestamptz,created_at)";
const facets={model:"COALESCE(doc->>'model','未分類')",machine:"doc->>'machine'",chamber:"doc->>'chamber'",type:"doc->>'type'",shift:"COALESCE(doc->>'shift','未填')",status:"doc->>'status'"};
const archived="COALESCE((doc->>'archived')::boolean,false)";
const countExpr=(array,legacy)=>`CASE WHEN jsonb_typeof(doc->'${array}')='array' THEN jsonb_array_length(doc->'${array}') ${legacy?`WHEN NULLIF(doc->>'${legacy}','') IS NOT NULL THEN 1`:''} ELSE 0 END`;
const textFields=Object.entries(facets).map(([k,sql])=>`'${k}',${sql}`).join(',');
const summary=`jsonb_build_object(${textFields},'archived',${archived},'actor',doc->>'actor',
 'actionCount',${countExpr('actions','action')},'partCount',CASE WHEN jsonb_typeof(doc->'partItems')='array' THEN jsonb_array_length(doc->'partItems') ELSE ${countExpr('parts','part')} END,
 'handoffCount',${countExpr('updates')},'revisionCount',${countExpr('revisions')})`;
const legacyArray=(arr,name)=>`COALESCE(NULLIF(doc->'${arr}','null'::jsonb),CASE WHEN NULLIF(doc->>'${name}','') IS NOT NULL THEN jsonb_build_array(doc->>'${name}') ELSE '[]'::jsonb END)`;
const searchOnly=`jsonb_build_object('actions',${legacyArray('actions','action')},'parts',${legacyArray('parts','part')},'partItems',doc->'partItems',
 'updates',COALESCE((SELECT jsonb_agg(jsonb_build_object('note',value->>'note')) FROM jsonb_array_elements(COALESCE(NULLIF(doc->'updates','null'::jsonb),'[]'::jsonb))),'[]'::jsonb))`;

export async function listRecordSummaries(query,input,{sessionHash=null,collectionScope=''}={}){
 const versioned=sessionHash!==null;
 const {criteria,pageSize,signature,after,expectedStamp}=parse(input,versioned);
 // $1 is the session digest in the reusable authorization CTE.
 const vals=versioned?[sessionHash]:[],bind=v=>{vals.push(v);return '$'+vals.length;};
 const filters=["doc->>'purged' IS DISTINCT FROM 'true'",`${archived}=${bind(criteria.archive)}::boolean`];
 for(const k of predicates)if(criteria[k])filters.push(`(${facets[k]})=${bind(criteria[k])}::text`);
 if(criteria.dateFrom)filters.push(`${eventKey}>=${bind(criteria.dateFrom+'T00:00:00+08:00')}::timestamptz`);
 if(criteria.dateTo)filters.push(`${eventKey}<(${bind(criteria.dateTo+'T00:00:00+08:00')}::timestamptz+interval '24 hours')`);
 if(after){
   const [eventAt,created,id]=after;
   filters.push(`(${eventKey},created_at,id)<(${bind(eventAt)}::timestamptz,${bind(created)}::timestamptz,${bind(id)}::uuid)`);
 }
 const budget=criteria.q?maxCandidates:pageSize,limit=bind(budget+1);
 // Materialization keeps extraction of potentially long handoff notes limited
 // to one bounded candidate scan; the public DTO never contains that text.
 const candidate=`candidate AS MATERIALIZED (
   SELECT id,doc,created_at,${eventKey} AS event_at FROM logbook_records
   WHERE ${filters.join(' AND ')}${versioned?' AND EXISTS(SELECT 1 FROM permitted)':''}
   ORDER BY event_at DESC,created_at DESC,id DESC LIMIT ${limit}
 )`;
 const projection=`SELECT id,created_at,event_at,${summary} AS summary,
   to_char(event_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS event_key,
   to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_key
   ${criteria.q?`,${searchOnly} AS match`:''}
 FROM candidate`;
 let rows,stamp;
 if(versioned){
   // Opaque query-bound digest, not a credential or raw epoch disclosure.
   // Keep header even when the cursor is stale, no candidates match, or auth
   // disappears. Authority, epoch and scan evaluate in one MVCC statement.
   const catalog=bind('logbook-page-v1:'+collectionScope+':'+signature+':'), expected=bind(expectedStamp??null);
   const q=`WITH ${activeReadAuthorization},
     stamp AS MATERIALIZED (
       SELECT logbook_record_page_stamp(${catalog}::text) AS key FROM authorized
     ),
     permitted AS MATERIALIZED (
       SELECT key FROM stamp WHERE key IS NOT NULL AND (${expected}::text IS NULL OR key=${expected}::text)
     ), ${candidate}, projected AS (${projection})
     SELECT EXISTS(SELECT 1 FROM authorized) AS allowed,
       (SELECT key FROM stamp) AS stamp, EXISTS(SELECT 1 FROM permitted) AS current, projected.*
     FROM (SELECT 1) AS retain_header LEFT JOIN projected ON true
     ORDER BY event_at DESC,created_at DESC,id DESC`;
   const result=await query(q,vals),head=result.rows[0];
   if(!head?.allowed)throw Object.assign(new Error('請用有效的邀請連結開啟'),{status:401});
   if(!head.stamp)throw Object.assign(new Error('分頁暫時無法使用'),{status:503});
   if(!head.current)throw Object.assign(new Error('清單已更新，請重新讀取'),{status:409,code:'SUMMARY_RESTART_REQUIRED'});
   stamp=head.stamp;
   rows=result.rows.filter(r=>r.id!==null);
 }else ({rows}=await query(`WITH ${candidate} ${projection} ORDER BY event_at DESC,created_at DESC,id DESC`,vals));
 const items=[];
 let consumed=0;
 for(const row of rows.slice(0,budget)){
   consumed++;
   if(criteria.q&&!search([{...row.summary,...row.match}],{q:criteria.q,archived:criteria.archive}).length)continue;
   const eventAt=row.event_at.toISOString();
   items.push({id:row.id,eventAt,created:row.created_at.toISOString(),period:taipeiInput(eventAt).slice(0,7),...row.summary});
   if(items.length===pageSize)break;
 }
 const last=rows[consumed-1];
 // A bounded scan can return no hits while older records remain. A caller
 // must continue until a null cursor, even on an empty response page.
 const nextCursor=last&&consumed<rows.length?
   Buffer.from(JSON.stringify([signature,last.event_key,last.created_key,last.id,...(versioned?[stamp]:[])])).toString('base64url'):null;
 return {items,nextCursor};
}
