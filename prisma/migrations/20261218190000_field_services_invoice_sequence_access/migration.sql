-- Field Services: the customer invoice number counter is server only.
--
-- Supabase grants the API roles every new sequence by default. The job and work
-- order counters had that taken away in their own migrations; this one was missed.
-- Permissions only: no table, number or invoice changes.

DO $$
DECLARE role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE "public"."CustomerInvoice_number_seq" FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
