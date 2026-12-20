const version='qualified-epoch-v1';
export function pagedLogbookRequested(value){
 if(value===undefined||value==='')return false;
 if(value===version)return true;
 throw Error('LOGBOOK_PAGED_SETTING_UNRECOGNIZED');
}

// Validate only catalog metadata and one internal opaque stamp. No records,
// invites, session rows or database connection details leave this guard.
const SQL=`
 WITH f AS MATERIALIZED (
  SELECT p.*,n.nspname FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='machine_logbook' AND ((proname='bump_logbook_record_epoch' AND pronargs=0) OR (proname='logbook_record_page_stamp' AND pronargs=1))
 ),
 runtime AS MATERIALIZED (
  SELECT oid FROM pg_catalog.pg_roles WHERE rolname='machine_logbook_runtime' AND rolname=current_user AND rolname=session_user
   AND NOT rolsuper AND NOT rolbypassrls
 ),
 proof AS MATERIALIZED (
  SELECT EXISTS(SELECT FROM runtime)
   AND NOT pg_catalog.has_schema_privilege(current_user,'machine_logbook','CREATE')
   AND NOT pg_catalog.has_table_privilege(current_user,'machine_logbook.logbook_record_epoch','SELECT, INSERT, UPDATE, DELETE')
   AND (SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='machine_logbook' AND c.relname IN ('logbook_records','logbook_sessions','logbook_invites','logbook_record_epoch')
       AND c.relkind='r' AND c.relrowsecurity AND c.relowner='postgres'::regrole AND n.nspowner='postgres'::regrole)=4
   AND (SELECT count(*) FROM f WHERE prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=pg_catalog, pg_temp']
      AND ((proname='bump_logbook_record_epoch' AND provolatile='v' AND NOT pg_catalog.has_function_privilege(current_user,oid,'EXECUTE')
       AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(prosrc,'UTF8')),'hex')='92079bd1da6cf9315e51c1ba89dbb725019c69146524558cb57ac39ae51acfa3')
       OR (proname='logbook_record_page_stamp' AND provolatile='s' AND pg_catalog.has_function_privilege(current_user,oid,'EXECUTE')
       AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(prosrc,'UTF8')),'hex')='e08d570829e74b3a1f9cfa1fe77b8dc217c70b1cb8c51b18a35919b695af5ae2')))=2
   AND NOT EXISTS (
    SELECT 1 FROM f CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(proacl,pg_catalog.acldefault('f',proowner))) a
     WHERE a.grantee<>proowner AND NOT(proname='logbook_record_page_stamp' AND a.grantee=(SELECT oid FROM runtime) AND a.privilege_type='EXECUTE' AND NOT a.is_grantable))
   AND (SELECT count(*) FROM pg_catalog.pg_trigger WHERE tgrelid='machine_logbook.logbook_records'::regclass AND NOT tgisinternal)=3
   AND (SELECT count(*) FROM pg_catalog.pg_trigger t JOIN f ON t.tgfoid=f.oid WHERE proname='bump_logbook_record_epoch'
     AND t.tgrelid='machine_logbook.logbook_records'::regclass AND t.tgenabled='O' AND NOT t.tgisinternal AND t.tgconstraint=0 AND t.tgnargs=0 AND t.tgqual IS NULL
     AND ((t.tgname='logbook_records_epoch_insert' AND t.tgtype=4 AND t.tgnewtable='changed_records' AND t.tgoldtable IS NULL)
       OR (t.tgname='logbook_records_epoch_update' AND t.tgtype=16 AND t.tgnewtable='changed_records' AND t.tgoldtable IS NULL)
       OR (t.tgname='logbook_records_epoch_delete' AND t.tgtype=8 AND t.tgnewtable IS NULL AND t.tgoldtable='changed_records')))=3 AS passed
 )
 SELECT CASE WHEN passed THEN coalesce(machine_logbook.logbook_record_page_stamp($1::text) ~ '^[a-f0-9]{64}$',false) ELSE false END AS ready
 FROM proof`;
export async function requireQualifiedEpoch(pool){
 const result=await pool.query({text:SQL,values:['logbook-page-v1:machine_logbook:'+'x'.repeat(43)+':'],query_timeout:2200});
 if(result.rows.length!==1||result.rows[0].ready!==true)throw Error('LOGBOOK_PAGED_EPOCH_NOT_QUALIFIED');
}
