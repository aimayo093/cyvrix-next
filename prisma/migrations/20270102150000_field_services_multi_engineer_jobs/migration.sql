-- Field Services Phase 5 gap: more than one engineer on a job. Each accepted
-- offer becomes a FieldJobAssignment with its own progress, report and pay.
-- Single-engineer jobs remain engineersRequired = 1 and behave as before.

ALTER TABLE "public"."FieldJob"
  ADD COLUMN IF NOT EXISTS "engineersRequired" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "public"."FieldJob"
  DROP CONSTRAINT IF EXISTS "FieldJob_engineersRequired_check";
ALTER TABLE "public"."FieldJob"
  ADD CONSTRAINT "FieldJob_engineersRequired_check" CHECK ("engineersRequired" BETWEEN 1 AND 20);

CREATE TABLE IF NOT EXISTS "public"."FieldJobAssignment" (
  "id"              TEXT NOT NULL,
  "jobId"           TEXT NOT NULL,
  "profileId"       TEXT,
  "offerId"         TEXT,
  "engineerName"    TEXT NOT NULL,
  "status"          TEXT NOT NULL DEFAULT 'accepted',
  "payPence"        INTEGER NOT NULL,
  "travelPence"     INTEGER NOT NULL DEFAULT 0,
  "acceptedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt"     TIMESTAMP(3),
  "releasedAt"      TIMESTAMP(3),
  "releasedReason"  TEXT,
  "anonymisedAt"    TIMESTAMP(3),
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobAssignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobAssignment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobAssignment_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobAssignment_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "public"."FieldJobOffer" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobAssignment_status_check" CHECK ("status" IN ('accepted', 'en_route', 'on_site', 'in_progress', 'on_hold', 'work_done',
    'report_submitted', 'rework_required', 'completed', 'released', 'cancelled')),
  CONSTRAINT "FieldJobAssignment_pay_check" CHECK ("payPence" > 0 AND "travelPence" >= 0),
  CONSTRAINT "FieldJobAssignment_released_check" CHECK (
    ("status" NOT IN ('released', 'cancelled')) OR ("releasedAt" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobAssignment_offerId_key" ON "public"."FieldJobAssignment" ("offerId");
CREATE INDEX IF NOT EXISTS "FieldJobAssignment_jobId_status_idx" ON "public"."FieldJobAssignment" ("jobId", "status");
CREATE INDEX IF NOT EXISTS "FieldJobAssignment_profileId_status_idx" ON "public"."FieldJobAssignment" ("profileId", "status");

-- Backfill accepted and released offers so existing jobs keep their history.
INSERT INTO "public"."FieldJobAssignment" (
  "id", "jobId", "profileId", "offerId", "engineerName", "status", "payPence", "travelPence",
  "acceptedAt", "statusChangedAt", "completedAt", "releasedAt", "releasedReason", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid()::text,
  o."jobId",
  o."profileId",
  o."id",
  COALESCE(NULLIF(btrim(u."name"), ''), u."email", 'Engineer'),
  CASE
    WHEN o."status" = 'released' THEN 'released'
    WHEN j."status" IN ('accepted', 'en_route', 'on_site', 'in_progress', 'on_hold', 'work_done', 'report_submitted', 'rework_required', 'completed') THEN j."status"
    ELSE 'accepted'
  END,
  o."payPence",
  o."travelPence",
  COALESCE(o."respondedAt", o."createdAt"),
  COALESCE(o."respondedAt", o."createdAt"),
  CASE WHEN o."status" = 'accepted' AND j."status" = 'completed' THEN j."updatedAt" ELSE NULL END,
  CASE WHEN o."status" = 'released' THEN COALESCE(o."respondedAt", o."createdAt") ELSE NULL END,
  CASE WHEN o."status" = 'released' AND j."status" = 'cancelled' THEN 'The job was cancelled.' ELSE NULL END,
  o."createdAt",
  COALESCE(o."respondedAt", o."createdAt")
FROM "public"."FieldJobOffer" o
JOIN "public"."FieldJob" j ON j."id" = o."jobId"
JOIN "public"."EngineerProfile" p ON p."id" = o."profileId"
JOIN "public"."User" u ON u."id" = p."userId"
WHERE o."status" IN ('accepted', 'released')
ON CONFLICT ("offerId") DO NOTHING;

-- One accepted offer per engineer per job; a job may now have several accepted engineers.
DROP INDEX IF EXISTS "public"."FieldJobOffer_one_accepted";
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobOffer_one_accepted_profile" ON "public"."FieldJobOffer" ("jobId", "profileId") WHERE "status" = 'accepted';

-- Keep the job-level guard, allowing primary engineer promotion once the old
-- primary's offer is released, and preserving anonymisation from retention.
CREATE OR REPLACE FUNCTION "public"."field_job_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A job is cancelled, never deleted.';
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'An anonymised job cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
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
  -- The primary link may move when the old primary's accepted offer is released,
  -- and may be cleared when an account is deleted.
  IF OLD."engineerName" IS NOT NULL AND NEW."engineerName" IS NOT NULL AND NEW."engineerId" IS NOT NULL
     AND (NEW."engineerName" IS DISTINCT FROM OLD."engineerName" OR NEW."engineerId" IS DISTINCT FROM OLD."engineerId")
     AND EXISTS (
       SELECT 1 FROM "public"."FieldJobOffer" o
       WHERE o."jobId" = OLD."id" AND o."profileId" = OLD."engineerId" AND o."status" = 'accepted'
     ) THEN
    RAISE EXCEPTION 'Take the job back before giving it to someone else.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJob_guard" ON "public"."FieldJob";
CREATE TRIGGER "FieldJob_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJob"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_guard"();

-- Assignment terms stay fixed; status changes are allowed while active, and
-- retention may anonymise the row once. An active engineer cannot be deleted.
CREATE OR REPLACE FUNCTION "public"."field_job_assignment_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An assignment cannot be deleted.';
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'An anonymised assignment cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF OLD."status" IN ('released', 'cancelled') AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'That assignment has ended and cannot be reopened.';
  END IF;
  IF OLD."status" = 'completed' AND NEW."status" NOT IN ('completed', 'rework_required') THEN
    RAISE EXCEPTION 'A completed assignment can only be reopened for rework.';
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL) THEN
    RAISE EXCEPTION 'An assignment cannot be moved to another engineer.';
  END IF;
  IF NEW."profileId" IS NULL AND OLD."profileId" IS NOT NULL
     AND OLD."status" IN ('accepted', 'en_route', 'on_site', 'in_progress', 'on_hold', 'work_done', 'report_submitted', 'rework_required') THEN
    RAISE EXCEPTION 'An engineer holding a job cannot be deleted.';
  END IF;
  IF NEW."offerId" IS DISTINCT FROM OLD."offerId" AND NOT (NEW."offerId" IS NULL AND OLD."offerId" IS NOT NULL) THEN
    RAISE EXCEPTION 'An assignment cannot be changed.';
  END IF;
  IF ROW(NEW."jobId", NEW."engineerName", NEW."payPence", NEW."travelPence", NEW."acceptedAt", NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."jobId", OLD."engineerName", OLD."payPence", OLD."travelPence", OLD."acceptedAt", OLD."createdAt") THEN
    RAISE EXCEPTION 'An assignment cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobAssignment_guard" ON "public"."FieldJobAssignment";
CREATE TRIGGER "FieldJobAssignment_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobAssignment"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_assignment_guard"();

DO $$
DECLARE role_name TEXT;
BEGIN
  ALTER TABLE "public"."FieldJobAssignment" ENABLE ROW LEVEL SECURITY;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "public"."FieldJobAssignment" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_job_assignment_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
  REVOKE ALL ON FUNCTION "public"."field_job_assignment_guard"() FROM PUBLIC;
END
$$;
