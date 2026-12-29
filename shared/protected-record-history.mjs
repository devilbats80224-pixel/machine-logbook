import {createHash} from 'node:crypto';
import {activeReadAuthorization} from './protected-record-read.mjs';

const streams={revision:'revisions',handoff:'updates'};
const pageSize=20,maxResponseBytes=48*1024;
const error=(status,message,code)=>Object.assign(new Error(message),{status,code});
const invalid=()=>error(400,'請檢查紀錄或接續位置');
const unauthorized=()=>error(401,'請用有效的邀請連結開啟');
const changed=()=>error(409,'清單已更新，請重新讀取','SUMMARY_RESTART_REQUIRED');
const unavailable=()=>error(503,'分頁暫時無法使用');
function link(signature,stamp,upper){
 return Buffer.from(JSON.stringify([signature,stamp,upper])).toString('base64url');
}
function decode(value,signature){
 if(typeof value!=='string'||value.length>220||!/^[\w-]+$/u.test(value))return null;
 try{
  const bytes=Buffer.from(value,'base64url');
  if(bytes.toString('base64url')!==value)return null;
  const data=JSON.parse(bytes.toString('utf8'));
  if(!Array.isArray(data)||data.length!==3||data[0]!==signature||typeof data[1]!=='string'||
     !(/^[a-f0-9]{64}$/u.test(data[1]))||!Number.isSafeInteger(data[2])||data[2]<2||data[2]>2147483647)return null;
  return {key:data[1],upper:data[2]};
 }catch{return null;}
}
const listField=(name,legacy)=>`CASE WHEN jsonb_typeof(doc->'${name}')='array' THEN doc->'${name}'
 ${legacy?`WHEN NULLIF(doc->>'${legacy}','') IS NOT NULL THEN jsonb_build_array(doc->>'${legacy}')`:''}
 ELSE '[]'::jsonb END`;
const header=`jsonb_build_object('id',id,'created',COALESCE(doc->'created',to_jsonb(created_at)),
 'eventAt',COALESCE(doc->'eventAt',doc->'created',to_jsonb(created_at)),'actor',doc->'actor',
 'model',COALESCE(doc->>'model','未分類'),'machine',doc->'machine','chamber',doc->'chamber','type',doc->'type',
 'shift',COALESCE(doc->>'shift','未填'),'status',doc->'status','archived',$2::boolean,
 'actions',${listField('actions','action')},'parts',${listField('parts','part')},
 'expectedRevision',jsonb_array_length(${listField('revisions')}),
 'handoffCount',jsonb_array_length(${listField('updates')})) || CASE WHEN jsonb_typeof(doc->'partItems')='array' THEN jsonb_build_object('partItems',doc->'partItems') ELSE '{}'::jsonb END`;

export async function protectedRecordHistory(query,sessionHash,scope,input){
 if(!sessionHash)throw unauthorized();
 const {id,archive,extraParameters,stream,cursor}=input;
 const archival=archive.length===0?false:archive.length===1&&archive[0]==='0'?false:archive.length===1&&archive[0]==='1'?true:null;
 const forPage=input.kind==='history';
 const lane=stream.length===1&&Object.hasOwn(streams,stream[0])?stream[0]:null;
 const sig=kind=>createHash('sha256').update(JSON.stringify(['logbook-record-history-v1',scope,id,archival,kind])).digest('base64url');
 // All lanes use the same collection state as summaries, and the history
 // continuation is additionally scoped to record, archived state and lane.
 const prefix='logbook-page-v1:'+scope+':'+sig('collection')+':';
 const continuation=forPage&&lane&&cursor.length===1?decode(cursor[0],sig(lane)):null;
 const shape=archival!==null&&!extraParameters&&(!forPage||Boolean(continuation));
 const cte=`WITH ${activeReadAuthorization},
 stamp AS MATERIALIZED (SELECT logbook_record_page_stamp($4::text) AS key FROM authorized),
 picked AS MATERIALIZED (
   SELECT b.id,b.doc,b.created_at FROM authorized CROSS JOIN stamp CROSS JOIN logbook_records b
   WHERE $2::boolean IS NOT NULL AND stamp.key IS NOT NULL AND b.id=$3::uuid
   AND b.doc->>'purged' IS DISTINCT FROM 'true' AND COALESCE((b.doc->>'archived')::boolean,false)=$2::boolean${forPage?' AND stamp.key=$5::text':''}
 )`;
 const base=[sessionHash,shape?archival:null,id,prefix];
 const auth=`EXISTS(SELECT 1 FROM authorized) AS allowed,(SELECT key FROM stamp) AS stamp`;
 if(!forPage){
  const {rows:[result]}=await query(`${cte} SELECT ${auth},(SELECT ${header} FROM picked) AS detail`,base);
  if(!result.allowed)throw unauthorized();
  if(!shape)throw invalid();
  if(!result.stamp)throw unavailable();
  if(!result.detail)throw error(404,'找不到紀錄');
  const record=result.detail;
  return {...record,historyLinks:{
   revision:record.expectedRevision?link(sig('revision'),result.stamp,record.expectedRevision+1):null,
   handoff:record.handoffCount?link(sig('handoff'),result.stamp,record.handoffCount+1):null}};
 }
 const sql=`${cte}, stream AS MATERIALIZED (
    SELECT CASE WHEN jsonb_typeof(doc->$6::text)='array' THEN doc->$6::text ELSE '[]'::jsonb END AS entries FROM picked
   ), history_slice AS MATERIALIZED (
    SELECT idx AS ordinal,entries->(idx-1) AS entry FROM stream,
      LATERAL generate_series(GREATEST(1,$7::integer-${pageSize}),LEAST($7::integer-1,jsonb_array_length(entries))) AS idx
    WHERE $7::integer>=2 AND $7::integer-1<=jsonb_array_length(entries)
   ), within_budget AS (
    SELECT ordinal,entry,SUM(octet_length(entry::text)+64) OVER(ORDER BY ordinal DESC) AS cumulative_bytes
    FROM history_slice
   )
   SELECT ${auth},(SELECT jsonb_array_length(entries) FROM stream) AS count,
     COALESCE((SELECT jsonb_agg(jsonb_build_object('ordinal',ordinal,'entry',entry) ORDER BY ordinal DESC)
     FROM within_budget WHERE cumulative_bytes<=${maxResponseBytes-512}),'[]'::jsonb) AS items`;
 const {rows:[result]}=await query(sql,[...base,continuation?.key??null,streams[lane]??'updates',continuation?.upper??0]);
 if(!result.allowed)throw unauthorized();
 if(!shape)throw invalid();
 if(!result.stamp)throw unavailable();
 if(result.stamp!==continuation.key)throw changed();
 if(result.count===null)throw error(404,'找不到紀錄');
 if(continuation.upper-1>result.count)throw invalid();
 if(!result.items.length)throw unavailable();
 // Keep whole changes, including the full previous values needed for
 // verification; reduce a page if necessary but never truncate an entry.
 const items=[];let bytes=512;
 for(const item of result.items){
  const size=Buffer.byteLength(JSON.stringify(item))+1;
  if(bytes+size>maxResponseBytes)break;
  items.push(item);bytes+=size;
 }
 if(!items.length)throw unavailable();
 const last=items.at(-1).ordinal;
 return {items,nextCursor:last>1?link(sig(lane),result.stamp,last):null};
}
