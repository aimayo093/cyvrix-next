-- Field Services: allow a completed job to be reopened only for partner-requested rework.
-- The existing terms/engineer guards stay unchanged.

CREATE OR REPLACE FUNCTION "public"."field_job_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A job is cancelled, never deleted.';
  END IF;
  IF OLD."status" IN ('completed', 'cancelled') AND NEW."status" IS DISTINCT FROM OLD."status"
     AND NOT (OLD."status" = 'completed' AND NEW."status" = 'rework_required') THEN
    RAISE EXCEPTION 'A finished job cannot be reopened.';
  END IF;
  IF OLD."engineerName" IS NOT NULL AND NEW."engineerName" IS NOT NULL
     AND (NEW."payPence" IS DISTINCT FROM OLD."payPence" OR NEW."travelPence" IS DISTINCT FROM OLD."travelPence"
       OR NEW."startsAt" IS DISTINCT FROM OLD."startsAt" OR NEW."durationMinutes" IS DISTINCT FROM OLD."durationMinutes"
       OR NEW."terms" IS DISTINCT FROM OLD."terms") THEN
    RAISE EXCEPTION 'The terms an engineer accepted cannot be changed.';
  END IF;
  -- The link may be cleared when the account is deleted; the name then stays.
  IF OLD."engineerName" IS NOT NULL AND NEW."engineerName" IS NOT NULL
     AND (NEW."engineerName" IS DISTINCT FROM OLD."engineerName"
       OR (NEW."engineerId" IS NOT NULL AND NEW."engineerId" IS DISTINCT FROM OLD."engineerId")) THEN
    RAISE EXCEPTION 'Take the job back before giving it to someone else.';
  END IF;
  RETURN NEW;
END
$$;

DO $$
DECLARE role_name TEXT;
BEGIN
  REVOKE ALL ON FUNCTION "public"."field_job_guard"() FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_job_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
