-- Field Services: snapshot the engineer's name on each conversation, so a job
-- conversation kept after the account is deleted can still be attributed.
-- New rows get the name from the engineer's profile when the caller does not
-- supply it; existing rows are backfilled before the column becomes required.

ALTER TABLE "public"."EngineerConversation"
  ADD COLUMN IF NOT EXISTS "engineerName" TEXT;

UPDATE "public"."EngineerConversation" c
SET "engineerName" = COALESCE(u."name", u."email", 'Engineer')
FROM "public"."EngineerProfile" p
JOIN "public"."User" u ON u."id" = p."userId"
WHERE p."id" = c."profileId" AND c."engineerName" IS NULL;

UPDATE "public"."EngineerConversation"
SET "engineerName" = 'Deleted engineer'
WHERE "engineerName" IS NULL;

ALTER TABLE "public"."EngineerConversation"
  ALTER COLUMN "engineerName" SET NOT NULL;

CREATE OR REPLACE FUNCTION "public"."engineer_conversation_name"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."engineerName" IS NULL THEN
    SELECT COALESCE(u."name", u."email", 'Engineer')
      INTO NEW."engineerName"
      FROM "public"."EngineerProfile" p
      JOIN "public"."User" u ON u."id" = p."userId"
      WHERE p."id" = NEW."profileId";
    IF NEW."engineerName" IS NULL THEN
      NEW."engineerName" := 'Deleted engineer';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "EngineerConversation_name" ON "public"."EngineerConversation";
CREATE TRIGGER "EngineerConversation_name" BEFORE INSERT ON "public"."EngineerConversation"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_conversation_name"();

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

REVOKE ALL ON FUNCTION "public"."engineer_conversation_name"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."engineer_conversation_guard"() FROM PUBLIC;
DO $$
DECLARE role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."engineer_conversation_name"(), "public"."engineer_conversation_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
