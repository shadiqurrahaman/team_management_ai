-- Branch Assistant schema. Safe to run more than once (`npm run db:setup`), and it upgrades
-- databases created by earlier versions.
--
-- Isolation has two locks on every company-owned table:
--   1. Application code: every query filters on tenant_id and on the branches the user may see.
--   2. Row-level security: rows are only visible inside the scope set by withScope() in
--      lib/db.ts (app.tenant_id, app.all_sites, app.site_ids).
-- A row with site_id NULL belongs to the whole company: every member can read it, but only
-- an all-branches scope (an owner) can change it.
-- FORCE makes the policies apply to the table owner too. Superusers and roles with BYPASSRLS
-- (Neon's default role) still bypass them, so the app connects as app_user (docs/guide.md).

CREATE EXTENSION IF NOT EXISTS vector;

-- Upgrades and foreign-key checks below need to see every row, so row-level security is
-- relaxed for the table owner while this script runs. The policy section at the end
-- switches it back on. (The whole script runs as one statement batch, so a failure leaves
-- the tables as they were.)
ALTER TABLE IF EXISTS documents NO FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS chunks NO FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS connections NO FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS sites NO FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS memberships NO FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS membership_sites NO FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------------------
-- Companies, branches, people
-- ---------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS tenants (
  id   text PRIMARY KEY,  -- e.g. "pharmacy-a"
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS sites (
  tenant_id  text NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         text NOT NULL CHECK (id ~ '^[a-z0-9][a-z0-9-]*$'),  -- slug: no commas, see app.site_ids
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

-- People who can sign in. Not company-owned: one person can belong to several companies.
CREATE TABLE IF NOT EXISTS users (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email      text NOT NULL UNIQUE CHECK (email = lower(email)),
  name       text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  tenant_id  text NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id    integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('owner', 'area_manager', 'branch_manager')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

-- Branches an area or branch manager may see. Owners see every branch and have no rows here.
CREATE TABLE IF NOT EXISTS membership_sites (
  tenant_id text NOT NULL,
  user_id   integer NOT NULL,
  site_id   text NOT NULL,
  PRIMARY KEY (tenant_id, user_id, site_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES memberships (tenant_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, site_id) REFERENCES sites (tenant_id, id) ON DELETE CASCADE
);

-- One-time sign-in codes. Only a hash is stored; codes expire after a few minutes.
CREATE TABLE IF NOT EXISTS login_codes (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email      text NOT NULL,
  code_hash  text NOT NULL,
  attempts   integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Signed-in browsers. Only a hash of the cookie token is stored.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------------------
-- Knowledge: documents, chunks, connected accounts
-- ---------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS documents (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    text NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  site_id      text,           -- NULL: the whole company; otherwise one branch
  source_key   text NOT NULL,  -- stable key from ingestion (e.g. "notes/cold-chain.md"); makes re-runs idempotent
  title        text NOT NULL,
  source_type  text NOT NULL,  -- allowed values: see documents_source_type_check below
  author       text,
  source_date  date NOT NULL,
  raw_text     text NOT NULL,
  content_hash text NOT NULL,  -- unchanged documents are skipped on re-ingest
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id)       -- target of the chunks foreign key below
);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS site_id text;

CREATE TABLE IF NOT EXISTS chunks (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id integer NOT NULL,
  tenant_id   text NOT NULL,
  chunk_index integer NOT NULL,
  content     text NOT NULL,
  embedding   vector(768) NOT NULL,  -- must match EMBEDDING_DIMENSIONS in lib/config.ts
  tsv         tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  source_date date NOT NULL,
  UNIQUE (document_id, chunk_index),
  -- A chunk can never belong to a different company than its document. Its branch is the
  -- document's branch: the chunk policy below checks the document, so there is no copy to drift.
  FOREIGN KEY (document_id, tenant_id) REFERENCES documents (id, tenant_id) ON DELETE CASCADE
);

-- Connected accounts (Gmail). Refresh tokens are AES-256-GCM encrypted by the app (lib/crypto.ts).
CREATE TABLE IF NOT EXISTS connections (
  id                      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id               text NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  site_id                 text,  -- NULL: imports go to the whole company; otherwise to one branch
  provider                text NOT NULL CHECK (provider IN ('gmail')),
  account                 text NOT NULL,             -- e.g. the Gmail address
  query                   text NOT NULL DEFAULT '',  -- Gmail search filter chosen when connecting
  refresh_token_encrypted text NOT NULL,
  last_synced_at          timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE connections ADD COLUMN IF NOT EXISTS site_id text;

-- ---------------------------------------------------------------------------------------
-- Upgrades from the travel demo (no-ops on a new database)
-- ---------------------------------------------------------------------------------------

DROP TABLE IF EXISTS bookings;
DELETE FROM documents WHERE source_type = 'booking';

-- ---------------------------------------------------------------------------------------
-- Constraints that may change between versions: dropped and re-created by name
-- ---------------------------------------------------------------------------------------

-- Must match SOURCE_TYPES in lib/types.ts.
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_source_type_check;
ALTER TABLE documents ADD CONSTRAINT documents_source_type_check
  CHECK (source_type IN ('note', 'email', 'chat', 'spreadsheet'));

-- A document is identified by company + branch (or whole company) + source key, so the same
-- file uploaded by two branches gives two separate documents.
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_tenant_id_source_key_key;
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_source_key_unique;
ALTER TABLE documents ADD CONSTRAINT documents_source_key_unique
  UNIQUE NULLS NOT DISTINCT (tenant_id, site_id, source_key);

ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_site_fk;
ALTER TABLE documents ADD CONSTRAINT documents_site_fk
  FOREIGN KEY (tenant_id, site_id) REFERENCES sites (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE connections DROP CONSTRAINT IF EXISTS connections_tenant_id_provider_account_key;
ALTER TABLE connections DROP CONSTRAINT IF EXISTS connections_account_unique;
ALTER TABLE connections ADD CONSTRAINT connections_account_unique
  UNIQUE NULLS NOT DISTINCT (tenant_id, site_id, provider, account);

ALTER TABLE connections DROP CONSTRAINT IF EXISTS connections_site_fk;
ALTER TABLE connections ADD CONSTRAINT connections_site_fk
  FOREIGN KEY (tenant_id, site_id) REFERENCES sites (tenant_id, id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS documents_tenant_site_idx ON documents (tenant_id, site_id);
CREATE INDEX IF NOT EXISTS chunks_tenant_idx ON chunks (tenant_id);
CREATE INDEX IF NOT EXISTS chunks_document_idx ON chunks (document_id);
CREATE INDEX IF NOT EXISTS chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS connections_tenant_idx ON connections (tenant_id);
CREATE INDEX IF NOT EXISTS memberships_user_idx ON memberships (user_id);
CREATE INDEX IF NOT EXISTS login_codes_email_idx ON login_codes (email, created_at);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- ---------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------

-- Can the current scope READ a row of this company and branch?
-- current_setting(..., true) returns NULL when unset, so a missing scope sees nothing.
CREATE OR REPLACE FUNCTION app_can_read(row_tenant text, row_site text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT row_tenant = current_setting('app.tenant_id', true)
     AND (row_site IS NULL
          OR current_setting('app.all_sites', true) = 'on'
          OR row_site = ANY (string_to_array(current_setting('app.site_ids', true), ',')))
$$;

-- Can the current scope CHANGE it? Whole-company rows need an all-branches scope.
CREATE OR REPLACE FUNCTION app_can_write(row_tenant text, row_site text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT row_tenant = current_setting('app.tenant_id', true)
     AND (current_setting('app.all_sites', true) = 'on'
          OR row_site = ANY (string_to_array(current_setting('app.site_ids', true), ',')))
$$;

DO $$
DECLARE
  t text;
  p text;
BEGIN
  FOREACH t IN ARRAY ARRAY['documents', 'chunks', 'connections', 'sites', 'memberships', 'membership_sites'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    FOREACH p IN ARRAY ARRAY['tenant_isolation', 'scope_read', 'scope_insert', 'scope_update', 'scope_delete'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', p, t);
    END LOOP;
  END LOOP;
END
$$;

-- Documents and connections: read within the scope; change only rows the scope may write.
CREATE POLICY scope_read ON documents FOR SELECT USING (app_can_read(tenant_id, site_id));
CREATE POLICY scope_insert ON documents FOR INSERT WITH CHECK (app_can_write(tenant_id, site_id));
CREATE POLICY scope_update ON documents FOR UPDATE
  USING (app_can_write(tenant_id, site_id)) WITH CHECK (app_can_write(tenant_id, site_id));
CREATE POLICY scope_delete ON documents FOR DELETE USING (app_can_write(tenant_id, site_id));

CREATE POLICY scope_read ON connections FOR SELECT USING (app_can_read(tenant_id, site_id));
CREATE POLICY scope_insert ON connections FOR INSERT WITH CHECK (app_can_write(tenant_id, site_id));
CREATE POLICY scope_update ON connections FOR UPDATE
  USING (app_can_write(tenant_id, site_id)) WITH CHECK (app_can_write(tenant_id, site_id));
CREATE POLICY scope_delete ON connections FOR DELETE USING (app_can_write(tenant_id, site_id));

-- Chunks follow their document: visible only if the document is visible (its own policy
-- applies inside the subquery), writable only if the document is writable.
CREATE POLICY scope_read ON chunks FOR SELECT USING (
  tenant_id = current_setting('app.tenant_id', true)
  AND EXISTS (SELECT 1 FROM documents d WHERE d.id = chunks.document_id));
CREATE POLICY scope_insert ON chunks FOR INSERT WITH CHECK (
  tenant_id = current_setting('app.tenant_id', true)
  AND EXISTS (SELECT 1 FROM documents d WHERE d.id = chunks.document_id AND app_can_write(d.tenant_id, d.site_id)));
CREATE POLICY scope_delete ON chunks FOR DELETE USING (
  tenant_id = current_setting('app.tenant_id', true)
  AND EXISTS (SELECT 1 FROM documents d WHERE d.id = chunks.document_id AND app_can_write(d.tenant_id, d.site_id)));

-- Branches: members see the branches in their scope; only an all-branches scope changes them.
CREATE POLICY scope_read ON sites FOR SELECT USING (
  tenant_id = current_setting('app.tenant_id', true)
  AND (current_setting('app.all_sites', true) = 'on'
       OR id = ANY (string_to_array(current_setting('app.site_ids', true), ','))));
CREATE POLICY scope_insert ON sites FOR INSERT WITH CHECK (app_can_write(tenant_id, NULL));
CREATE POLICY scope_update ON sites FOR UPDATE USING (app_can_write(tenant_id, NULL)) WITH CHECK (app_can_write(tenant_id, NULL));
CREATE POLICY scope_delete ON sites FOR DELETE USING (app_can_write(tenant_id, NULL));

-- Memberships: a signed-in user reads their own (app.user_id, see withUser() in lib/db.ts);
-- only an all-branches scope (an owner managing the team) reads or changes the company's.
CREATE POLICY scope_read ON memberships FOR SELECT USING (
  user_id::text = current_setting('app.user_id', true) OR app_can_write(tenant_id, NULL));
CREATE POLICY scope_insert ON memberships FOR INSERT WITH CHECK (app_can_write(tenant_id, NULL));
CREATE POLICY scope_update ON memberships FOR UPDATE USING (app_can_write(tenant_id, NULL)) WITH CHECK (app_can_write(tenant_id, NULL));
CREATE POLICY scope_delete ON memberships FOR DELETE USING (app_can_write(tenant_id, NULL));

CREATE POLICY scope_read ON membership_sites FOR SELECT USING (
  user_id::text = current_setting('app.user_id', true) OR app_can_write(tenant_id, NULL));
CREATE POLICY scope_insert ON membership_sites FOR INSERT WITH CHECK (app_can_write(tenant_id, NULL));
CREATE POLICY scope_delete ON membership_sites FOR DELETE USING (app_can_write(tenant_id, NULL));

-- Runtime role. The app should connect as a role that cannot bypass row-level security.
-- On Neon the default project role has BYPASSRLS, so create app_user once with SQL
-- (see docs/guide.md); this block then gives it access to the tables, and only that.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') AND current_user <> 'app_user' THEN
    GRANT USAGE ON SCHEMA public TO app_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
  END IF;
END
$$;
