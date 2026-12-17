-- Apply only to the dedicated machine-logbook database after creating the login
-- machine_logbook_runtime with a server-generated password or SCRAM verifier.
GRANT USAGE ON SCHEMA machine_logbook TO machine_logbook_runtime;
GRANT SELECT, INSERT, UPDATE ON machine_logbook.logbook_invites TO machine_logbook_runtime;
GRANT SELECT, INSERT, DELETE ON machine_logbook.logbook_sessions TO machine_logbook_runtime;
GRANT SELECT, INSERT, UPDATE ON machine_logbook.logbook_records TO machine_logbook_runtime;
CREATE POLICY logbook_runtime_invites ON machine_logbook.logbook_invites FOR ALL TO machine_logbook_runtime USING (true) WITH CHECK (true);
CREATE POLICY logbook_runtime_sessions ON machine_logbook.logbook_sessions FOR ALL TO machine_logbook_runtime USING (true) WITH CHECK (true);
CREATE POLICY logbook_runtime_records ON machine_logbook.logbook_records FOR ALL TO machine_logbook_runtime USING (true) WITH CHECK (true);
