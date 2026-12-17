-- The site reads its database only through the server. Supabase also gives its
-- public API roles (anon, authenticated) access to everything in this schema by
-- default, and migrations have been taking it away one table at a time. Row
-- level security already hides every private row; this removes the access too,
-- and stops new tables and counters starting with it.
--
-- Permissions only: no row, table, policy or storage bucket changes. The server's
-- own roles (postgres, service_role) keep theirs.
--
-- New functions are still open to PUBLIC, which is a Postgres default this cannot
-- change for one schema: a migration that adds one must still revoke that.

DO $$
DECLARE role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA "public" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON TABLES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
