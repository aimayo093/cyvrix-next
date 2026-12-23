-- Field Services: job conversations stay with the job record after the
-- engineer's account is deleted. The general conversation still goes when the
-- account goes. Existing account deletions used ON DELETE CASCADE; this changes
-- the link to ON DELETE SET NULL and cleans up the general conversation from an
-- AFTER DELETE trigger on EngineerProfile, so any deletion path behaves the same.

ALTER TABLE "public"."EngineerConversation"
  ALTER COLUMN "profileId" DROP NOT NULL;

ALTER TABLE "public"."EngineerConversation"
  DROP CONSTRAINT IF EXISTS "EngineerConversation_profileId_fkey";
ALTER TABLE "public"."EngineerConversation"
  ADD CONSTRAINT "EngineerConversation_profileId_fkey"
  FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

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
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."jobId" IS DISTINCT FROM OLD."jobId"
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

-- When an engineer profile is deleted, its general conversation goes with it;
-- job conversations stay linked to the job and stop waiting for an answer.
CREATE OR REPLACE FUNCTION "public"."engineer_profile_conversation_cleanup"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  DELETE FROM "public"."EngineerConversation"
    WHERE "jobId" IS NULL AND ("profileId" = OLD."id" OR "profileId" IS NULL);
  UPDATE "public"."EngineerConversation"
    SET "waitingSince" = NULL, "urgent" = false
    WHERE "jobId" IS NOT NULL AND ("profileId" = OLD."id" OR "profileId" IS NULL);
  RETURN OLD;
END
$$;
DROP TRIGGER IF EXISTS "EngineerProfile_conversation_cleanup" ON "public"."EngineerProfile";
CREATE TRIGGER "EngineerProfile_conversation_cleanup" AFTER DELETE ON "public"."EngineerProfile"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_profile_conversation_cleanup"();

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
