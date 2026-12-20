-- Pilot migration only. The installer substitutes a strictly validated
-- disposable schema identifier. Runtime SQL is static and schema-local.
CREATE TABLE IF NOT EXISTS @SCHEMA@.logbook_record_epoch (
  singleton boolean PRIMARY KEY CHECK (singleton),
  epoch bigint NOT NULL CHECK (epoch >= 0)
);
REVOKE ALL ON @SCHEMA@.logbook_record_epoch FROM PUBLIC;
INSERT INTO @SCHEMA@.logbook_record_epoch(singleton,epoch) VALUES (true,0)
ON CONFLICT(singleton) DO NOTHING;

-- Only the bound AFTER STATEMENT triggers can take this one monotonic write.
-- Caller schemas and caller search_path cannot choose a table or a stamp.
CREATE OR REPLACE FUNCTION @SCHEMA@.bump_logbook_record_epoch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF TG_TABLE_SCHEMA <> '@SCHEMA@' OR TG_TABLE_NAME <> 'logbook_records'
     OR TG_RELID <> '@SCHEMA@.logbook_records'::pg_catalog.regclass
     OR TG_WHEN <> 'AFTER' OR TG_LEVEL <> 'STATEMENT' OR TG_NARGS <> 0
     OR TG_OP NOT IN ('INSERT','UPDATE','DELETE')
     OR TG_NAME <> ('logbook_records_epoch_' || lower(TG_OP)) THEN
    RAISE EXCEPTION 'unexpected logbook epoch trigger target';
  END IF;
  IF EXISTS (SELECT 1 FROM changed_records) THEN
    UPDATE @SCHEMA@.logbook_record_epoch SET epoch=epoch+1 WHERE singleton;
    IF NOT FOUND THEN RAISE EXCEPTION 'logbook record epoch is unavailable'; END IF;
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION @SCHEMA@.bump_logbook_record_epoch() FROM PUBLIC;

-- Optional narrow service read. Returns no counter and accepts no table/schema
-- selector; deployments must independently authorize its EXECUTE permission.
CREATE OR REPLACE FUNCTION @SCHEMA@.logbook_record_page_stamp(prefix text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT encode(sha256(convert_to(prefix||e.epoch::text,'UTF8')),'hex')
  FROM @SCHEMA@.logbook_record_epoch e
  WHERE e.singleton AND prefix ~ '^logbook-page-v1:@SCHEMA@:[A-Za-z0-9_-]{43}:$'
$fn$;
REVOKE ALL ON FUNCTION @SCHEMA@.logbook_record_page_stamp(text) FROM PUBLIC;

CREATE OR REPLACE TRIGGER logbook_records_epoch_insert AFTER INSERT ON @SCHEMA@.logbook_records
REFERENCING NEW TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION @SCHEMA@.bump_logbook_record_epoch();
CREATE OR REPLACE TRIGGER logbook_records_epoch_update AFTER UPDATE ON @SCHEMA@.logbook_records
REFERENCING NEW TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION @SCHEMA@.bump_logbook_record_epoch();
CREATE OR REPLACE TRIGGER logbook_records_epoch_delete AFTER DELETE ON @SCHEMA@.logbook_records
REFERENCING OLD TABLE AS changed_records FOR EACH STATEMENT EXECUTE FUNCTION @SCHEMA@.bump_logbook_record_epoch();
