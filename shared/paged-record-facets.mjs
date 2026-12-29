import {createHash} from 'node:crypto';
import {chambers} from '../web/core.mjs';
import {activeReadAuthorization} from './protected-record-read.mjs';

const values={
 chamber:"doc->>'chamber'",
 machine:"doc->>'machine'",
 model:"COALESCE(doc->>'model','未分類')"
};
const bounds={chamber:48,machine:60,model:60};
const pageSize=40;
const qKeys=new Set(['scope','facet','archive','prefix','cursor']);
const error=(status,message,code)=>Object.assign(new Error(message),{status,code});
const deny=()=>error(401,'請用有效的邀請連結開啟');
const invalid=()=>error(400,'請檢查篩選選項或接續位置');
const unavailable=()=>error(503,'分頁暫時無法使用');
function parse(input){
 if(Object.keys(input).some(k=>!qKeys.has(k)))throw invalid();
 const {scope,facet}=input;
 if(!Object.hasOwn(values,facet)||!['entry','filter'].includes(scope))throw invalid();
 if(scope==='entry'&&(facet!=='chamber'||Object.hasOwn(input,'prefix')||Object.hasOwn(input,'archive')))throw invalid();
 if(Object.hasOwn(input,'archive')&&typeof input.archive!=='boolean')throw invalid();
 const archive=scope==='entry'?null:(input.archive??false);
 const prefix=Object.hasOwn(input,'prefix')?input.prefix:'';
 if(typeof prefix!=='string'||prefix.length>bounds[facet]||prefix.includes('\0'))throw invalid();
 return {scope,facet,archive,prefix:prefix.trim()};
}
function cursorFrom(raw,signature){
 if(typeof raw!=='string'||raw.length>2000||!/^[\w-]+$/u.test(raw))throw invalid();
 try{
  const bytes=Buffer.from(raw,'base64url');
  if(bytes.toString('base64url')!==raw)throw invalid();
  const data=JSON.parse(bytes.toString('utf8'));
  if(!Array.isArray(data)||data.length!==3||data[0]!==signature||typeof data[1]!=='string'||!(/^[a-f0-9]{64}$/u.test(data[1]))||
    typeof data[2]!=='string'||data[2].length<1||data[2].length>256||data[2].includes('\0'))throw invalid();
  return {stamp:data[1],after:data[2]};
 }catch{throw invalid();}
}
export async function pagedRecordFacets(query,sessionHash,namespace,input){
 if(!sessionHash)throw deny();
 const sign=q=>createHash('sha256').update(JSON.stringify(['logbook-facet-v1',namespace,q])).digest('base64url');
 let q,signature,continuation=null,valid=true;
 try{
  q=parse(input);signature=sign(q);
  if(input.cursor!==undefined)continuation=cursorFrom(input.cursor,signature);
 }catch(e){
  if(e?.status!==400)throw e;
  // Even a malformed request is allowed to see a validation error only
  // after the in-statement role check. It cannot cause a records scan.
  valid=false;q={scope:'invalid',facet:'chamber',archive:false,prefix:''};signature=sign(q);
 }
 const prefix='logbook-page-v1:'+namespace+':'+signature+':';
 const builtins=q.scope==='entry'?chambers:[];
 // Exact facets remain independent of the record list's keyword and Taipei
 // date filters. Explicit prefix lookup is only for the filter controls.
 // We transfer only bounded distinct option strings, not a count of the
 // collection, record bodies, or database identifiers.
 const sql=`WITH ${activeReadAuthorization},
  stamp AS MATERIALIZED (SELECT logbook_record_page_stamp($2::text) AS key FROM authorized),
  permitted AS MATERIALIZED (SELECT key FROM stamp WHERE $8::boolean AND key IS NOT NULL AND ($3::text IS NULL OR key=$3::text)),
  selectable AS (
   SELECT (${values[q.facet]}) COLLATE "C" AS value
    FROM permitted CROSS JOIN logbook_records
    WHERE doc->>'purged' IS DISTINCT FROM 'true' AND ($4::boolean IS NULL OR COALESCE((doc->>'archived')::boolean,false)=$4::boolean)
   UNION ALL
   SELECT fixed COLLATE "C" AS value FROM permitted CROSS JOIN unnest($6::text[]) AS fixed
  ), page AS MATERIALIZED (
   SELECT DISTINCT value FROM selectable
    WHERE value<>'' AND ($5::text IS NULL OR value>$5::text COLLATE "C")
    AND ($7::text='' OR left(value,length($7::text))=$7::text COLLATE "C")
    ORDER BY value LIMIT ${pageSize+1}
  )
  SELECT EXISTS(SELECT 1 FROM authorized) AS allowed,
   (SELECT key FROM stamp) AS stamp,EXISTS(SELECT 1 FROM permitted) AS current,
   ARRAY(SELECT value FROM page ORDER BY value) AS entries`;
 const {rows:[res]}=await query(sql,[sessionHash,prefix,continuation?.stamp??null,q.archive,continuation?.after??null,builtins,q.prefix,valid]);
 if(!res.allowed)throw deny();
 if(!valid)throw invalid();
 if(!res.stamp)throw unavailable();
 if(!res.current)throw error(409,'清單已更新，請重新讀取','SUMMARY_RESTART_REQUIRED');
 if(!Array.isArray(res.entries)||res.entries.some(v=>typeof v!=='string'||v.length>256))throw unavailable();
 const items=res.entries.slice(0,pageSize);
 const nextCursor=res.entries.length>pageSize?
  Buffer.from(JSON.stringify([signature,res.stamp,items.at(-1)])).toString('base64url'):null;
 return {items,nextCursor};
}
