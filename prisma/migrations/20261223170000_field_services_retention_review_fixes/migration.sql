-- Field Services retention review fixes:
-- 1. Account deletion can clear the profile link on an anonymised conversation.
-- 2. The profile cleanup trigger does not touch already-anonymised conversations.

CREATE OR REPLACE FUNCTION "public"."engineer_conversation_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."jobId" IS NOT NULL THEN
      RAISE EXCEPTION 'A job conversation cannot be deleted.';
    END IF;
    IF EXISTS (SELECT 1 FROM "public"."EngineerProfile" p WHERE p."id" = OLD."profileId") THEN
      RAISE EXCEPTION 'A conversation cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  -- ON DELETE SET NULL from EngineerProfile must work even after anonymisation.
  IF NEW."id" IS NOT DISTINCT FROM OLD."id"
     AND NEW."jobId" IS NOT DISTINCT FROM OLD."jobId"
     AND NEW."engineerName" IS NOT DISTINCT FROM OLD."engineerName"
     AND NEW."anonymisedAt" IS NOT DISTINCT FROM OLD."anonymisedAt"
     AND OLD."profileId" IS NOT NULL AND NEW."profileId" IS NULL
     AND NOT EXISTS (SELECT 1 FROM "public"."EngineerProfile" p WHERE p."id" = OLD."profileId") THEN
    RETURN NEW;
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A conversation cannot be moved.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."jobId" IS DISTINCT FROM OLD."jobId"
     OR NEW."engineerName" IS DISTINCT FROM OLD."engineerName"
     OR (
       NEW."profileId" IS DISTINCT FROM OLD."profileId"
       AND NOT (
         OLD."profileId" IS NOT NULL
         AND NEW."profileId" IS NULL
         AND NOT EXISTS (SELECT 1 FROM "public"."EngineerProfile" p WHERE p."id" = OLD."profileId")
       )
     ) THEN
    RAISE EXCEPTION 'A conversation cannot be moved.';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION "public"."engineer_profile_conversation_cleanup"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  DELETE FROM "public"."EngineerConversation"
    WHERE "jobId" IS NULL AND ("profileId" = OLD."id" OR "profileId" IS NULL);
  UPDATE "public"."EngineerConversation"
    SET "waitingSince" = NULL, "urgent" = false
    WHERE "jobId" IS NOT NULL AND "anonymisedAt" IS NULL AND ("profileId" = OLD."id" OR "profileId" IS NULL);
  RETURN OLD;
END
$$;

REVOKE ALL ON FUNCTION "public"."engineer_conversation_guard"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."engineer_profile_conversation_cleanup"() FROM PUBLIC;
DO $$
DECLARE role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."engineer_conversation_guard"(), "public"."engineer_profile_conversation_cleanup"() FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
