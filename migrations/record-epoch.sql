-- Exact dedicated schema. Use only the verified machine-logbook migrator.
-- Mixed-version compatible: does not alter or rewrite pre-existing rows.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
SET LOCAL search_path=pg_catalog;
LOCK TABLE machine_logbook.logbook_records IN SHARE ROW EXCLUSIVE MODE;
DO $migration$
DECLARE footprint int; result_fn oid; bump_fn oid; epoch_table oid; runtime oid;
BEGIN
  IF current_user <> 'postgres' OR
     (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='machine_logbook' AND c.relkind='r' AND c.relname IN ('logbook_records','logbook_invites','logbook_sessions'))<>3
     OR EXISTS (
     SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='machine_logbook' AND c.relname IN ('logbook_records','logbook_invites','logbook_sessions')
        AND (c.relowner<>current_user::regrole OR n.nspowner<>current_user::regrole OR NOT c.relrowsecurity))
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='machine_logbook_runtime' AND NOT rolsuper AND NOT rolbypassrls)
     OR has_schema_privilege('machine_logbook_runtime','machine_logbook','CREATE')
     OR pg_has_role('anon','machine_logbook_runtime','MEMBER')
     OR pg_has_role('authenticated','machine_logbook_runtime','MEMBER') THEN
    RAISE EXCEPTION 'LOGBOOK_EPOCH_BASELINE_MISMATCH';
  END IF;
  SELECT oid INTO runtime FROM pg_roles WHERE rolname='machine_logbook_runtime';
  SELECT (to_regclass('machine_logbook.logbook_record_epoch') IS NOT NULL)::int +
    (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='machine_logbook' AND p.proname IN ('bump_logbook_record_epoch','logbook_record_page_stamp')) +
    (SELECT count(*) FROM pg_trigger WHERE tgrelid='machine_logbook.logbook_records'::regclass AND NOT tgisinternal) INTO footprint;
  IF footprint = 0 THEN
CREATE TABLE machine_logbook.logbook_record_epoch (
  singleton boolean PRIMARY KEY CHECK (singleton),
  epoch bigint NOT NULL CHECK (epoch >= 0)
);
REVOKE ALL ON machine_logbook.logbook_record_epoch FROM PUBLIC;
INSERT INTO machine_logbook.logbook_record_epoch(singleton,epoch) VALUES (true,0);

-- Only the bound AFTER STATEMENT triggers can take this one monotonic write.
-- Caller schemas and caller search_path cannot choose a table or a stamp.
CREATE FUNCTION machine_logbook.bump_logbook_record_epoch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF TG_TABLE_SCHEMA <> 'machine_logbook' OR TG_TABLE_NAME <> 'logbook_records'
     OR TG_RELID <> 'machine_logbook.logbook_records'::pg_catalog.regclass
     OR TG_WHEN <> 'AFTER' OR TG_LEVEL <> 'STATEMENT' OR TG_NARGS <> 0
     OR TG_OP NOT IN ('INSERT','UPDATE','DELETE')
     OR TG_NAME <> ('logbook_records_epoch_' || lower(TG_OP)) THEN
    RAISE EXCEPTION 'unexpected logbook epoch trigger target';
  END IF;
  IF EXISTS (SELECT 1 FROM changed_records) THEN
    UPDATE machine_logbook.logbook_record_epoch SET epoch=epoch+1 WHERE singleton;
    IF NOT FOUND THEN RAISE EXCEPTION 'logbook record epoch is unavailable'; END IF;
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION machine_logbook.bump_logbook_record_epoch() FROM PUBLIC;

-- Optional narrow service read. Returns no counter and accepts no table/schema
-- selector; deployments must independently authorize its EXECUTE permission.
CREATE FUNCTION machine_logbook.logbook_record_page_stamp(prefix text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT encode(sha256(convert_to(prefix||e.epoch::text,'UTF8')),'hex')
  FROM machine_logbook.logbook_record_epoch e
  WHERE e.singleton AND prefix ~ '^logbook-page-v1:machine_logbook:[A-Za-z0-9_-]{43}:$'
$fn$;
REVOKE ALL ON FUNCTION machine_logbook.logbook_record_page_stamp(text) FROM PUBLIC;

CREATE TRIGGER logbook_records_epoch_insert AFTER INSERT ON machine_logbook.logbook_records
REFERENCING NEW TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION machine_logbook.bump_logbook_record_epoch();
CREATE TRIGGER logbook_records_epoch_update AFTER UPDATE ON machine_logbook.logbook_records
REFERENCING NEW TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION machine_logbook.bump_logbook_record_epoch();
CREATE TRIGGER logbook_records_epoch_delete AFTER DELETE ON machine_logbook.logbook_records
REFERENCING OLD TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION machine_logbook.bump_logbook_record_epoch();
    ALTER TABLE machine_logbook.logbook_record_epoch ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON machine_logbook.logbook_record_epoch FROM anon,authenticated,machine_logbook_runtime;
    REVOKE ALL ON FUNCTION machine_logbook.bump_logbook_record_epoch() FROM anon,authenticated,machine_logbook_runtime;
    REVOKE ALL ON FUNCTION machine_logbook.logbook_record_page_stamp(text) FROM anon,authenticated,machine_logbook_runtime;
    GRANT EXECUTE ON FUNCTION machine_logbook.logbook_record_page_stamp(text) TO machine_logbook_runtime;
  ELSIF footprint <> 6 THEN
    RAISE EXCEPTION 'LOGBOOK_EPOCH_PARTIAL_OR_CONFLICTING_FOOTPRINT';
  END IF;
  epoch_table:=to_regclass('machine_logbook.logbook_record_epoch');
  bump_fn:=to_regprocedure('machine_logbook.bump_logbook_record_epoch()');
  result_fn:=to_regprocedure('machine_logbook.logbook_record_page_stamp(text)');
  IF epoch_table IS NULL OR bump_fn IS NULL OR result_fn IS NULL OR
    NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=epoch_table AND relkind='r' AND relowner=current_user::regrole AND relrowsecurity AND NOT relforcerowsecurity AND relpersistence='p') OR
    EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=epoch_table) OR
    (SELECT array_agg(format('%s:%s:%s',attname,atttypid::regtype,attnotnull) ORDER BY attnum) FROM pg_attribute WHERE attrelid=epoch_table AND attnum>0 AND NOT attisdropped) IS DISTINCT FROM ARRAY['singleton:boolean:t','epoch:bigint:t'] OR
    (SELECT array_agg(pg_get_constraintdef(oid) ORDER BY contype,pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid=epoch_table AND convalidated) IS DISTINCT FROM ARRAY['CHECK ((epoch >= 0))','CHECK (singleton)','PRIMARY KEY (singleton)'] OR
    (SELECT count(*) FROM machine_logbook.logbook_record_epoch WHERE singleton AND epoch>=0)<>1 OR
    EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=epoch_table AND a.grantee<>c.relowner) OR
    (SELECT count(*) FROM pg_proc p WHERE p.oid IN (bump_fn,result_fn) AND p.proowner=current_user::regrole AND p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp'] AND p.prokind='f'
       AND ((p.oid=bump_fn AND p.prorettype='trigger'::regtype AND p.provolatile='v' AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql') AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='92079bd1da6cf9315e51c1ba89dbb725019c69146524558cb57ac39ae51acfa3')
       OR (p.oid=result_fn AND p.prorettype='text'::regtype AND p.provolatile='s' AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='sql') AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='e08d570829e74b3a1f9cfa1fe77b8dc217c70b1cb8c51b18a35919b695af5ae2')))<>2 OR
    EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid IN (bump_fn,result_fn) AND a.grantee<>p.proowner AND NOT (p.oid=result_fn AND a.grantee=runtime AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)) OR
    NOT has_function_privilege('machine_logbook_runtime',result_fn,'EXECUTE') OR
    (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid='machine_logbook.logbook_records'::regclass AND NOT t.tgisinternal AND t.tgfoid=bump_fn
     AND t.tgenabled='O' AND t.tgconstraint=0 AND t.tgnargs=0 AND t.tgqual IS NULL
     AND ((t.tgname='logbook_records_epoch_insert' AND t.tgtype=4 AND t.tgnewtable='changed_records' AND t.tgoldtable IS NULL)
       OR (t.tgname='logbook_records_epoch_update' AND t.tgtype=16 AND t.tgnewtable='changed_records' AND t.tgoldtable IS NULL)
       OR (t.tgname='logbook_records_epoch_delete' AND t.tgtype=8 AND t.tgoldtable='changed_records' AND t.tgnewtable IS NULL)))<>3 THEN
    RAISE EXCEPTION 'LOGBOOK_EPOCH_SIGNATURE_OR_PERMISSION_MISMATCH';
  END IF;
END
$migration$;
COMMIT;
