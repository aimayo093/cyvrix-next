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

ALTER TABLE "public"."FieldJobReport"
  ADD COLUMN IF NOT EXISTS "assignmentId" TEXT;
ALTER TABLE "public"."FieldJobReport"
  DROP CONSTRAINT IF EXISTS "FieldJobReport_assignmentId_fkey";
ALTER TABLE "public"."FieldJobReport"
  ADD CONSTRAINT "FieldJobReport_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "public"."FieldJobAssignment" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "FieldJobReport_assignmentId_idx" ON "public"."FieldJobReport" ("assignmentId");

-- Backfill accepted and released offers so existing jobs keep their history.
-- Jobs already anonymised by retention must not regain personal fields.
INSERT INTO "public"."FieldJobAssignment" (
  "id", "jobId", "profileId", "offerId", "engineerName", "status", "payPence", "travelPence",
  "acceptedAt", "statusChangedAt", "completedAt", "releasedAt", "releasedReason", "anonymisedAt", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid()::text,
  o."jobId",
  CASE WHEN j."anonymisedAt" IS NOT NULL THEN NULL ELSE o."profileId" END,
  o."id",
  CASE
    WHEN j."anonymisedAt" IS NOT NULL THEN 'Anonymised engineer'
    WHEN o."status" = 'accepted' AND o."profileId" = j."engineerId" AND NULLIF(btrim(j."engineerName"), '') IS NOT NULL THEN j."engineerName"
    ELSE COALESCE(NULLIF(btrim(u."name"), ''), u."email", 'Engineer')
  END,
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
  j."anonymisedAt",
  o."createdAt",
  COALESCE(o."respondedAt", o."createdAt")
FROM "public"."FieldJobOffer" o
JOIN "public"."FieldJob" j ON j."id" = o."jobId"
JOIN "public"."EngineerProfile" p ON p."id" = o."profileId"
JOIN "public"."User" u ON u."id" = p."userId"
WHERE o."status" IN ('accepted', 'released')
ON CONFLICT ("offerId") DO NOTHING;

UPDATE "public"."FieldJobReport" r
SET "assignmentId" = (
  SELECT a."id" FROM "public"."FieldJobAssignment" a
  WHERE a."jobId" = r."jobId" AND a."profileId" = r."profileId"
  ORDER BY a."acceptedAt" DESC LIMIT 1
)
WHERE r."assignmentId" IS NULL AND r."profileId" IS NOT NULL;

-- One accepted offer per engineer per job; a job may now have several accepted engineers.
DROP INDEX IF EXISTS "public"."FieldJobOffer_one_accepted";
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobOffer_one_accepted_profile" ON "public"."FieldJobOffer" ("jobId", "profileId") WHERE "status" = 'accepted';

-- A report approval while other engineers are still working is not the end of the job.
ALTER TABLE "public"."FieldJobEvent" DROP CONSTRAINT IF EXISTS "FieldJobEvent_kind_check";
ALTER TABLE "public"."FieldJobEvent" ADD CONSTRAINT "FieldJobEvent_kind_check" CHECK ("kind" IN ('created', 'edited', 'offered', 'declined', 'withdrawn',
  'expired', 'accepted', 'progress', 'released', 'site_changed', 'report_submitted', 'report_returned', 'completed', 'assignment_completed',
  'cancelled', 'paid', 'payment_corrected', 'expense_claimed', 'expense_withdrawn', 'expense_approved', 'expense_refused'));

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
  IF OLD."engineerName" IS NOT NULL AND NEW."engineerName" IS NOT NULL
     AND (NEW."engineerName" IS DISTINCT FROM OLD."engineerName" OR (NEW."engineerId" IS NOT NULL AND NEW."engineerId" IS DISTINCT FROM OLD."engineerId"))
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

-- A report's assignment must belong to the same job.
CREATE OR REPLACE FUNCTION "public"."field_job_report_assignment_scope"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."assignmentId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "public"."FieldJobAssignment" a WHERE a."id" = NEW."assignmentId" AND a."jobId" = NEW."jobId"
  ) THEN
    RAISE EXCEPTION 'A report assignment must belong to the same job.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobReport_assignment_scope" ON "public"."FieldJobReport";
CREATE TRIGGER "FieldJobReport_assignment_scope"
BEFORE INSERT OR UPDATE OF "jobId", "assignmentId" ON "public"."FieldJobReport"
FOR EACH ROW EXECUTE FUNCTION "public"."field_job_report_assignment_scope"();

-- Keep the report guard current with assignment ownership and retention anonymisation.
CREATE OR REPLACE FUNCTION "public"."field_job_report_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A submitted report cannot be deleted.';
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A submitted report cannot be changed. Send a new version.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL)
     OR (NEW."assignmentId" IS DISTINCT FROM OLD."assignmentId" AND NEW."assignmentId" IS NOT NULL)
     OR ROW(NEW."jobId", NEW."version", NEW."engineerName", NEW."outcome", NEW."workDone", NEW."findings", NEW."equipment",
            NEW."materials", NEW."testing", NEW."outstanding", NEW."acknowledgedBy", NEW."signaturePng", NEW."answers", NEW."createdAt")
        IS DISTINCT FROM
        ROW(OLD."jobId", OLD."version", OLD."engineerName", OLD."outcome", OLD."workDone", OLD."findings", OLD."equipment",
            OLD."materials", OLD."testing", OLD."outstanding", OLD."acknowledgedBy", OLD."signaturePng", OLD."answers", OLD."createdAt")
     OR (OLD."status" <> 'submitted' AND ROW(NEW."status", NEW."reviewNote", NEW."reviewedById", NEW."reviewedAt")
         IS DISTINCT FROM ROW(OLD."status", OLD."reviewNote", OLD."reviewedById", OLD."reviewedAt")) THEN
    RAISE EXCEPTION 'A submitted report cannot be changed. Send a new version.';
  END IF;
  RETURN NEW;
END
$$;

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
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_job_report_assignment_scope"() FROM %I', role_name);
    END IF;
  END LOOP;
  REVOKE ALL ON FUNCTION "public"."field_job_assignment_guard"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."field_job_report_assignment_scope"() FROM PUBLIC;
END
$$;
