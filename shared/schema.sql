CREATE TABLE IF NOT EXISTS logbook_invites (
  id uuid PRIMARY KEY,
  token_hash char(64) NOT NULL UNIQUE,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  role text NOT NULL CHECK (role IN ('owner','editor','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
ALTER TABLE logbook_invites ALTER COLUMN expires_at DROP NOT NULL;
DO $$ BEGIN
  ALTER TABLE logbook_invites ADD CONSTRAINT logbook_owner_invite_finite
    CHECK (role <> 'owner' OR expires_at IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS logbook_single_owner ON logbook_invites (role) WHERE role = 'owner';
CREATE TABLE IF NOT EXISTS logbook_sessions (
  token_hash char(64) PRIMARY KEY,
  invite_id uuid NOT NULL REFERENCES logbook_invites(id),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS logbook_records (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL,
  doc jsonb NOT NULL
);
ALTER TABLE logbook_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE logbook_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE logbook_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE logbook_invites, logbook_sessions, logbook_records FROM PUBLIC;
