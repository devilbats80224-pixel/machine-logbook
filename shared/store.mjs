import {listRecordSummaries} from './record-summaries.mjs';
import {protectedRecordRead} from './protected-record-read.mjs';
import {protectedRecordHistory} from './protected-record-history.mjs';
import {pagedRecordFacets} from './paged-record-facets.mjs';
import {createHash,randomBytes,randomUUID,X509Certificate} from 'node:crypto';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {record,followup,canonical,change,applyChange} from '../web/core.mjs';
const week=7*86400000;
export const publicError=(status, message)=>Object.assign(new Error(message),{status});
export const secret=()=>randomBytes(32).toString('base64url');
const hash=s=>createHash('sha256').update(s).digest('hex');
export const validToken=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
export function poolFromEnv(env=process.env){
 if(!env.LOGBOOK_DATABASE_URL)throw Error('未設定專用 LOGBOOK_DATABASE_URL');
 const url=new URL(env.LOGBOOK_DATABASE_URL);
 const local=env.LOGBOOK_LOCAL_ONLY==='1' && ['127.0.0.1','localhost','::1','[::1]'].includes(url.hostname);
 if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname||(!local&&url.searchParams.get('sslmode')!=='verify-full'))throw Error('資料庫連線必須用 postgres 與可驗證 TLS');
 const {hostname}=url, pem=env.LOGBOOK_DATABASE_CA?.trim();
 let ssl;
 if(!local){
   if(!pem)throw Error('未設定公開 CA 驗證資料');
   new X509Certificate(pem);
   for(const key of ['sslmode','ssl','sslcert','sslkey','sslrootcert'])url.searchParams.delete(key);
   ssl={ca:pem,rejectUnauthorized:true,servername:hostname};
 }
 // Supply TLS options separately; pg URI ssl parameters otherwise replace them.
 return new pg.Pool({connectionString:url.href,...(ssl?{ssl}:{}),max:2,idleTimeoutMillis:2500,connectionTimeoutMillis:5000});
}
function schemaName(schema){
 if(!/^machine_logbook$|^test_[a-f0-9]{32}$/.test(schema))throw Error('schema 不符');
 return schema;
}
export async function migrate(pool,schema='machine_logbook'){
 const target=schemaName(schema), client=await pool.connect();
 try{
   await client.query('BEGIN');
   await client.query('CREATE SCHEMA IF NOT EXISTS '+target);
   await client.query('REVOKE ALL ON SCHEMA '+target+' FROM PUBLIC');
   await client.query('SET LOCAL search_path TO '+target+',pg_catalog');
   await client.query(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
   await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
// Deliberately restricted to disposable fixture schemas until the production
// runtime role grants and migration/rollback are separately reviewed.
export async function migrateRecordEpochPilot(pool,schema){
 if(!/^test_[a-f0-9]{32}$/.test(schema??''))throw Error('只能遷移暫存測試 schema');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query('SET LOCAL search_path TO '+schema+',pg_catalog');
  await c.query(readFileSync(new URL('./record-epoch.sql',import.meta.url),'utf8').replaceAll('@SCHEMA@',schema));
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
function label(v){
 if(typeof v!=='string'||!v.trim()||v.trim().length>80)throw publicError(400,'邀請名稱必填，最多 80 字');
 return v.trim();
}
const status=(e)=>{if(e.status)throw e;throw publicError(400,'請檢查紀錄欄位');};
export function createStore(pool,schema='machine_logbook'){
 const namespace=schemaName(schema);
 const sql=q=>q.replace(/\blogbook_(invites|sessions|records|record_epoch|record_page_stamp)\b/g,v=>namespace+'.'+v);
 const query=(q,args)=>pool.query(sql(q),args);
 async function addInvite({label:name,role,days},allowOwner=false){
   const unlimited=days==='unlimited'&&!allowOwner&&['viewer','editor'].includes(role);
   if(!['viewer','editor',...(allowOwner?['owner']:[])].includes(role)||(!unlimited&&(!Number.isInteger(days)||days<1||days>365)))throw publicError(400,'請選擇邀請權限與有效天數');
   const token=secret(), id=randomUUID();
   const expiresAt=unlimited?null:new Date(Date.now()+days*86400000).toISOString();
   const clean=label(name);
   await query('INSERT INTO logbook_invites (id,token_hash,label,role,expires_at) VALUES ($1,$2,$3,$4,$5)',[id,hash(token),clean,role,expiresAt]);
   return {id,token,label:clean,role,expiresAt};
 }
 return {
   addInvite,
   async redeem(token){
     if(!validToken(token))return null;
     const session=secret();
     const {rows}=await query(`INSERT INTO logbook_sessions(token_hash,invite_id,expires_at)
       SELECT $2,id,LEAST(COALESCE(expires_at,$3::timestamptz),$3::timestamptz) FROM logbook_invites
       WHERE token_hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now())
       RETURNING expires_at`,[hash(token),hash(session),new Date(Date.now()+week).toISOString()]);
     return rows.length?{session,expiresAt:rows[0].expires_at}:null;
   },
   async redeemOwner(){
     const session=secret();
     // No second owner, no new invite and no bypass of its existing expiry/revocation.
     const {rows}=await query(`INSERT INTO logbook_sessions(token_hash,invite_id,expires_at)
       SELECT $1,id,LEAST(expires_at,$2::timestamptz) FROM logbook_invites
       WHERE role='owner' AND revoked_at IS NULL AND expires_at>now()
       RETURNING expires_at`,[hash(session),new Date(Date.now()+week).toISOString()]);
     return rows.length===1?{session,expiresAt:rows[0].expires_at}:null;
   },
   async identity(session){
     if(!validToken(session))return null;
     const {rows}=await query(`SELECT i.id,i.label,i.role FROM logbook_invites i JOIN logbook_sessions s ON s.invite_id=i.id
       WHERE s.token_hash=$1 AND s.expires_at>now() AND (i.expires_at IS NULL OR i.expires_at>now()) AND i.revoked_at IS NULL`,[hash(session)]);
     return rows[0]??null;
   },
   async logout(session){if(validToken(session))await query('DELETE FROM logbook_sessions WHERE token_hash=$1',[hash(session)]);},
   async invites(){
     return (await query('SELECT id,label,role,expires_at,revoked_at FROM logbook_invites WHERE role<>$1 ORDER BY created_at DESC',['owner'])).rows;
   },
   async revoke(id){
     return (await query('UPDATE logbook_invites SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL AND role<>$2 RETURNING id',[id,'owner'])).rowCount===1;
   },
   async summaries(input){return listRecordSummaries(query,input);},
   async epochSummaries(session,input){
     if(!validToken(session))throw publicError(401,'請用有效的邀請連結開啟');
     return listRecordSummaries(query,input,{sessionHash:hash(session),collectionScope:namespace});
   },
   async protectedRead(session,input){return protectedRecordRead(query,validToken(session)?hash(session):null,input);},
   async protectedHistory(session,input){return protectedRecordHistory(query,validToken(session)?hash(session):null,namespace,input);},
   async pagedFacets(session,input){return pagedRecordFacets(query,validToken(session)?hash(session):null,namespace,input);},
   async list(){
     return (await query('SELECT doc FROM logbook_records WHERE doc->>\'purged\' IS DISTINCT FROM \'true\' ORDER BY created_at DESC')).rows.map(r=>r.doc);
   },
   async addRecord(data,actor){
     let doc;
     try{doc=record(data,randomUUID(),new Date().toISOString(),actor.label);}catch(e){status(e);}
     await query('INSERT INTO logbook_records(id,created_at,doc) VALUES ($1,$2,$3)',[doc.id,doc.created,JSON.stringify(doc)]);
     return doc;
   },
   async modify(id,kind,data,actor){
     const c=await pool.connect();
     try{
       await c.query('BEGIN');
       const {rows}=await c.query(sql('SELECT doc FROM logbook_records WHERE id=$1 FOR UPDATE'),[id]);
       if(!rows.length||rows[0].doc.purged===true)throw publicError(404,'找不到紀錄');
       const doc=canonical(rows[0].doc), now=new Date().toISOString();
       let event;
       if(kind==='purge'){
         if(actor.role!=='owner')throw publicError(403,'只有管理者可永久刪除紀錄');
         if(!doc.archived||data.expectedRevision!==doc.revisions.length)throw publicError(409,'紀錄已變更，請重新核對回收區');
         if(data.confirmPermanent!==true||Object.keys(data).sort().join(',')!=='confirmPermanent,expectedRevision')throw publicError(400,'請再次確認永久刪除');
         // No new database privilege is needed. Remove all record contents and
         // history atomically; keep only an opaque ID marker preventing reuse.
         const marker={id,purged:true,purgedAt:now};
         await c.query(sql('UPDATE logbook_records SET doc=$2 WHERE id=$1'),[id,JSON.stringify(marker)]);
         await c.query('COMMIT');return {kind:'purge',id};
       }
       if(kind==='updates'){
         if(doc.archived)throw publicError(409,'請先還原紀錄');
         try{event=followup(data,now,actor.label);}catch(e){status(e);}
         doc.updates.push(event);doc.status=event.status;
       }else{
         if(data.expectedRevision!==doc.revisions.length)throw publicError(409,'已有較新的更正，請更新紀錄後再編輯');
         try{event=change(kind,data,doc,now,actor.label);}catch(e){status(e);}
         applyChange(doc,event);
       }
       await c.query(sql('UPDATE logbook_records SET doc=$2 WHERE id=$1'),[id,JSON.stringify(doc)]);
       await c.query('COMMIT');return event;
     }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
   }
 };
}
