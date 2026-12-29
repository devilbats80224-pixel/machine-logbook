// Pilot-only queries: authority and selected data use the very same MVCC
// statement. No separate preflight identity decision may expose rows after a
// revocation committed before the read starts.
export const activeReadAuthorization=`authorized AS MATERIALIZED (
 SELECT 1 FROM logbook_sessions s JOIN logbook_invites i ON i.id=s.invite_id
 WHERE s.token_hash=$1 AND s.expires_at>statement_timestamp()
 AND i.revoked_at IS NULL AND (i.expires_at IS NULL OR i.expires_at>statement_timestamp())
 AND i.role IN ('owner','editor','viewer')
 LIMIT 1
)`;
const visible=`SELECT b.doc FROM authorized a CROSS JOIN logbook_records b
 WHERE b.doc->>'purged' IS DISTINCT FROM 'true' AND $2::boolean IS NOT NULL AND COALESCE((b.doc->>'archived')::boolean,false)=$2::boolean`;
const maxFacet=1000;
const facets=['models','machines','chambers'];
const error=(status,message)=>Object.assign(new Error(message),{status});
export async function protectedRecordRead(query,sessionHash,{archive,id,kind}){
 if(!sessionHash)throw error(401,'請用有效的邀請連結開啟');
 const scope=archive.length===0?false:archive.length===1&&archive[0]==='0'?false:archive.length===1&&archive[0]==='1'?true:null;
 const base=[sessionHash,scope];
 let queryText,args;
 if(kind==='detail'){
  queryText=`WITH ${activeReadAuthorization}, item AS MATERIALIZED (${visible} AND b.id=$3::uuid)
   SELECT EXISTS(SELECT 1 FROM authorized) AS allowed,(SELECT doc FROM item) AS detail`;
  args=[...base,id];
 }else if(kind==='facets'){
  // The scope distinguishes active/archived. Date, keyword and the currently
  // selected Chamber deliberately do not narrow these independent controls.
  // Only these three scalar fields enter aggregation, never full rows or notes.
  queryText=`WITH ${activeReadAuthorization}, filtered AS MATERIALIZED (
    SELECT COALESCE(doc->>'model','未分類') COLLATE "C" AS model, (doc->>'machine') COLLATE "C" AS machine, (doc->>'chamber') COLLATE "C" AS chamber
    FROM (${visible}) v
   )
   SELECT EXISTS(SELECT 1 FROM authorized) AS allowed,
   ARRAY(SELECT DISTINCT model FROM filtered ORDER BY model LIMIT ${maxFacet+1}) AS models,
   ARRAY(SELECT DISTINCT machine FROM filtered WHERE machine IS NOT NULL AND machine<>'' ORDER BY machine LIMIT ${maxFacet+1}) AS machines,
   ARRAY(SELECT DISTINCT chamber FROM filtered WHERE chamber IS NOT NULL AND chamber<>'' ORDER BY chamber LIMIT ${maxFacet+1}) AS chambers`;
  args=base;
 }else throw Error('invalid protected read type');
 const {rows:[result]}=await query(queryText,args);
 if(!result?.allowed)throw error(401,'請用有效的邀請連結開啟');
 if(scope===null)throw error(400,'請選擇一般或已刪除紀錄');
 if(kind==='detail'){
  if(!result.detail)throw error(404,'找不到紀錄');
  return result.detail;
 }
 // Never mark a truncated list complete or silently remove a case/spelling
 // variant: summaries deliberately use exact facet string matching.
 if(facets.some(k=>!Array.isArray(result[k])||result[k].length>maxFacet))throw error(503,'篩選選項過多，暫時無法使用分頁');
 return Object.fromEntries(facets.map(k=>[k,result[k]]));
}
