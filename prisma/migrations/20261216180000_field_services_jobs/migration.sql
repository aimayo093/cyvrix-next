-- Field Services: jobs, offers, progress, reports and what engineers are owed
-- (docs/field-services).
--
-- Additive only: six new tables, no change to an existing one. Server-only
-- like the recruitment tables: RLS on, no policies, API roles revoked.
--
-- There is deliberately no customer charge here. What CYVRIX bills a customer
-- must never reach an engineer, and no page or figure needs it yet.

CREATE TABLE IF NOT EXISTS "public"."FieldJob" (
  "id"               TEXT NOT NULL,
  -- People see CYV-FS-10001: ten thousand plus this (jobReference in jobs-core.ts).
  "number"           SERIAL NOT NULL,
  "status"           TEXT NOT NULL DEFAULT 'draft',
  -- What an engineer sees before accepting. Nothing here may name the customer or the site.
  "title"            TEXT NOT NULL,
  "description"      TEXT NOT NULL,
  "requirements"     TEXT,
  "terms"            TEXT NOT NULL,
  "town"             TEXT NOT NULL,
  "postcodeDistrict" TEXT NOT NULL,
  "startsAt"         TIMESTAMP(3) NOT NULL,
  "durationMinutes"  INTEGER NOT NULL,
  "payPence"         INTEGER NOT NULL,
  "travelPence"      INTEGER NOT NULL DEFAULT 0,
  -- Only the engineer who holds the job sees these, and only until it is over.
  "customerName"     TEXT NOT NULL,
  "siteAddress"      TEXT NOT NULL,
  "contactName"      TEXT,
  "contactPhone"     TEXT,
  "instructions"     TEXT,
  -- Staff only.
  "internalNote"     TEXT,
  -- Who holds it. The name is copied so the record of work outlives a deleted account.
  "engineerId"       TEXT,
  "engineerName"     TEXT,
  "createdById"      TEXT NOT NULL,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJob_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJob_status_check" CHECK ("status" IN ('draft', 'offered', 'accepted', 'en_route', 'on_site', 'in_progress', 'on_hold',
    'work_done', 'report_submitted', 'rework_required', 'completed', 'cancelled')),
  CONSTRAINT "FieldJob_duration_check" CHECK ("durationMinutes" BETWEEN 15 AND 1440),
  CONSTRAINT "FieldJob_pay_check" CHECK ("payPence" > 0 AND "travelPence" >= 0),
  CONSTRAINT "FieldJob_district_check" CHECK ("postcodeDistrict" ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?$'),
  -- Nobody holds an unassigned job, and a job under way always has someone. The
  -- second also stops an engineer's account being deleted while they hold one.
  CONSTRAINT "FieldJob_unassigned_check" CHECK ("status" NOT IN ('draft', 'offered') OR ("engineerId" IS NULL AND "engineerName" IS NULL)),
  CONSTRAINT "FieldJob_assigned_check" CHECK ("status" IN ('draft', 'offered', 'completed', 'cancelled') OR ("engineerId" IS NOT NULL AND "engineerName" IS NOT NULL)),
  CONSTRAINT "FieldJob_completed_check" CHECK ("status" <> 'completed' OR "engineerName" IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJob_number_key" ON "public"."FieldJob" ("number");
CREATE INDEX IF NOT EXISTS "FieldJob_status_startsAt_idx" ON "public"."FieldJob" ("status", "startsAt");
CREATE INDEX IF NOT EXISTS "FieldJob_engineerId_status_idx" ON "public"."FieldJob" ("engineerId", "status");

-- Skills the engineer must have had checked by a person.
CREATE TABLE IF NOT EXISTS "public"."FieldJobSkill" (
  "jobId"   TEXT NOT NULL,
  "skillId" TEXT NOT NULL,
  CONSTRAINT "FieldJobSkill_pkey" PRIMARY KEY ("jobId", "skillId"),
  CONSTRAINT "FieldJobSkill_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FieldJobSkill_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "public"."SkillCatalogueItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FieldJobSkill_skillId_idx" ON "public"."FieldJobSkill" ("skillId");

CREATE TABLE IF NOT EXISTS "public"."FieldJobOffer" (
  "id"            TEXT NOT NULL,
  "jobId"         TEXT NOT NULL,
  "profileId"     TEXT NOT NULL,
  -- closed: another engineer accepted first. released: accepted, then given up or taken back.
  "status"        TEXT NOT NULL DEFAULT 'open',
  -- The money as offered. Never changes, so what was accepted is always on record.
  "payPence"      INTEGER NOT NULL,
  "travelPence"   INTEGER NOT NULL,
  "expiresAt"     TIMESTAMP(3) NOT NULL,
  "respondedAt"   TIMESTAMP(3),
  "declineReason" TEXT,
  "offeredById"   TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobOffer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobOffer_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FieldJobOffer_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FieldJobOffer_status_check" CHECK ("status" IN ('open', 'accepted', 'declined', 'withdrawn', 'expired', 'closed', 'released')),
  CONSTRAINT "FieldJobOffer_pay_check" CHECK ("payPence" > 0 AND "travelPence" >= 0)
);
-- One engineer per job, whatever the code does.
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobOffer_one_accepted" ON "public"."FieldJobOffer" ("jobId") WHERE "status" = 'accepted';
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobOffer_one_open" ON "public"."FieldJobOffer" ("jobId", "profileId") WHERE "status" = 'open';
CREATE INDEX IF NOT EXISTS "FieldJobOffer_jobId_idx" ON "public"."FieldJobOffer" ("jobId");
CREATE INDEX IF NOT EXISTS "FieldJobOffer_profileId_status_idx" ON "public"."FieldJobOffer" ("profileId", "status");

-- Everything that happened to a job. Never edited (trigger below).
CREATE TABLE IF NOT EXISTS "public"."FieldJobEvent" (
  "id"           TEXT NOT NULL,
  "jobId"        TEXT NOT NULL,
  "kind"         TEXT NOT NULL,
  "toStatus"     TEXT NOT NULL,
  -- The engineer it concerns, who may see it. No foreign key: the history outlives the account.
  "profileId"    TEXT,
  -- Shown to that engineer.
  "note"         TEXT,
  -- Staff only.
  "internalNote" TEXT,
  "actorId"      TEXT,
  "actorKind"    TEXT NOT NULL,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobEvent_kind_check" CHECK ("kind" IN ('created', 'edited', 'offered', 'declined', 'withdrawn', 'expired', 'accepted', 'progress',
    'released', 'site_changed', 'report_submitted', 'report_returned', 'completed', 'cancelled', 'paid', 'payment_corrected')),
  CONSTRAINT "FieldJobEvent_actor_check" CHECK ("actorKind" IN ('engineer', 'staff', 'system'))
);
CREATE INDEX IF NOT EXISTS "FieldJobEvent_jobId_createdAt_idx" ON "public"."FieldJobEvent" ("jobId", "createdAt");

-- The engineer's account of the work. A correction is a new version.
CREATE TABLE IF NOT EXISTS "public"."FieldJobReport" (
  "id"             TEXT NOT NULL,
  "jobId"          TEXT NOT NULL,
  "version"        INTEGER NOT NULL,
  "profileId"      TEXT,
  "engineerName"   TEXT NOT NULL,
  "outcome"        TEXT NOT NULL,
  "workDone"       TEXT NOT NULL,
  "findings"       TEXT,
  "equipment"      TEXT,
  "materials"      TEXT,
  "testing"        TEXT,
  "outstanding"    TEXT,
  -- Who on site agreed the work, as the engineer told us. Not a signature.
  "acknowledgedBy" TEXT,
  "status"         TEXT NOT NULL DEFAULT 'submitted',
  "reviewNote"     TEXT,
  "reviewedById"   TEXT,
  "reviewedAt"     TIMESTAMP(3),
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobReport_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobReport_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobReport_outcome_check" CHECK ("outcome" IN ('complete', 'partial', 'not_done')),
  CONSTRAINT "FieldJobReport_status_check" CHECK ("status" IN ('submitted', 'approved', 'returned')),
  CONSTRAINT "FieldJobReport_reviewed_check" CHECK ("status" = 'submitted' OR ("reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobReport_jobId_version_key" ON "public"."FieldJobReport" ("jobId", "version");
CREATE INDEX IF NOT EXISTS "FieldJobReport_profileId_idx" ON "public"."FieldJobReport" ("profileId");

-- What an engineer is owed, and whether the founder says it has been paid. The
-- site moves no money, and no bank details belong here.
CREATE TABLE IF NOT EXISTS "public"."FieldJobEarning" (
  "id"            TEXT NOT NULL,
  "jobId"         TEXT NOT NULL,
  "offerId"       TEXT,
  "profileId"     TEXT,
  "engineerName"  TEXT NOT NULL,
  -- job: the report was approved. part: the job was cancelled or taken back, and this much is owed.
  "kind"          TEXT NOT NULL,
  "payPence"      INTEGER NOT NULL,
  "travelPence"   INTEGER NOT NULL DEFAULT 0,
  "status"        TEXT NOT NULL DEFAULT 'owed',
  "paidOn"        DATE,
  "paidReference" TEXT,
  "paidById"      TEXT,
  "createdById"   TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobEarning_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobEarning_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobEarning_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "public"."FieldJobOffer" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobEarning_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobEarning_kind_check" CHECK ("kind" IN ('job', 'part')),
  CONSTRAINT "FieldJobEarning_amount_check" CHECK ("payPence" > 0 AND "travelPence" >= 0),
  CONSTRAINT "FieldJobEarning_status_check" CHECK ("status" IN ('owed', 'paid')),
  CONSTRAINT "FieldJobEarning_paid_check" CHECK (("status" = 'paid') = ("paidOn" IS NOT NULL AND "paidReference" IS NOT NULL AND "paidById" IS NOT NULL)),
  -- An account cannot be deleted while we still owe its owner money.
  CONSTRAINT "FieldJobEarning_owed_check" CHECK ("status" = 'paid' OR "profileId" IS NOT NULL)
);
-- One amount per accepted offer, so approving twice cannot pay twice.
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobEarning_offerId_key" ON "public"."FieldJobEarning" ("offerId");
CREATE INDEX IF NOT EXISTS "FieldJobEarning_profileId_createdAt_idx" ON "public"."FieldJobEarning" ("profileId", "createdAt");
CREATE INDEX IF NOT EXISTS "FieldJobEarning_jobId_idx" ON "public"."FieldJobEarning" ("jobId");
CREATE INDEX IF NOT EXISTS "FieldJobEarning_status_idx" ON "public"."FieldJobEarning" ("status");

-- What was agreed stays agreed, and a finished job stays finished.
CREATE OR REPLACE FUNCTION "public"."field_job_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A job is cancelled, never deleted.';
  END IF;
  IF OLD."status" IN ('completed', 'cancelled') AND NEW."status" IS DISTINCT FROM OLD."status" THEN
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
DROP TRIGGER IF EXISTS "FieldJob_guard" ON "public"."FieldJob";
CREATE TRIGGER "FieldJob_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJob"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_guard"();

CREATE OR REPLACE FUNCTION "public"."field_job_offer_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."jobId" IS DISTINCT FROM OLD."jobId" OR NEW."profileId" IS DISTINCT FROM OLD."profileId"
     OR NEW."payPence" IS DISTINCT FROM OLD."payPence" OR NEW."travelPence" IS DISTINCT FROM OLD."travelPence" THEN
    RAISE EXCEPTION 'An offer cannot be changed. Withdraw it and make a new one.';
  END IF;
  IF OLD."status" <> 'open' AND NEW."status" IS DISTINCT FROM OLD."status"
     AND NOT (OLD."status" = 'accepted' AND NEW."status" = 'released') THEN
    RAISE EXCEPTION 'That offer has already been answered or has ended.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobOffer_guard" ON "public"."FieldJobOffer";
CREATE TRIGGER "FieldJobOffer_guard" BEFORE UPDATE ON "public"."FieldJobOffer"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_offer_guard"();

CREATE OR REPLACE FUNCTION "public"."field_job_event_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Job history cannot be changed.';
END
$$;
DROP TRIGGER IF EXISTS "FieldJobEvent_guard" ON "public"."FieldJobEvent";
CREATE TRIGGER "FieldJobEvent_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobEvent"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_event_guard"();

-- Only the review may change, once. The profile link may be cleared when the account is deleted.
CREATE OR REPLACE FUNCTION "public"."field_job_report_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A submitted report cannot be deleted.';
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL)
     OR ROW(NEW."jobId", NEW."version", NEW."engineerName", NEW."outcome", NEW."workDone", NEW."findings", NEW."equipment",
            NEW."materials", NEW."testing", NEW."outstanding", NEW."acknowledgedBy", NEW."createdAt")
        IS DISTINCT FROM
        ROW(OLD."jobId", OLD."version", OLD."engineerName", OLD."outcome", OLD."workDone", OLD."findings", OLD."equipment",
            OLD."materials", OLD."testing", OLD."outstanding", OLD."acknowledgedBy", OLD."createdAt")
     OR (OLD."status" <> 'submitted' AND ROW(NEW."status", NEW."reviewNote", NEW."reviewedById", NEW."reviewedAt")
         IS DISTINCT FROM ROW(OLD."status", OLD."reviewNote", OLD."reviewedById", OLD."reviewedAt")) THEN
    RAISE EXCEPTION 'A submitted report cannot be changed. Send a new version.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobReport_guard" ON "public"."FieldJobReport";
CREATE TRIGGER "FieldJobReport_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobReport"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_report_guard"();

CREATE OR REPLACE FUNCTION "public"."field_job_earning_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An amount owed cannot be deleted.';
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL)
     OR (NEW."offerId" IS DISTINCT FROM OLD."offerId" AND NEW."offerId" IS NOT NULL)
     OR ROW(NEW."jobId", NEW."engineerName", NEW."kind", NEW."payPence", NEW."travelPence", NEW."createdAt")
        IS DISTINCT FROM ROW(OLD."jobId", OLD."engineerName", OLD."kind", OLD."payPence", OLD."travelPence", OLD."createdAt") THEN
    RAISE EXCEPTION 'An amount owed cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobEarning_guard" ON "public"."FieldJobEarning";
CREATE TRIGGER "FieldJobEarning_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobEarning"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_earning_guard"();

-- Server only.
DO $$
DECLARE
  tbl TEXT;
  fn TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['FieldJob', 'FieldJobSkill', 'FieldJobOffer', 'FieldJobEvent', 'FieldJobReport', 'FieldJobEarning'] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE "public"."FieldJob_number_seq" FROM %I', role_name);
    END IF;
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['field_job_guard', 'field_job_offer_guard', 'field_job_event_guard', 'field_job_report_guard', 'field_job_earning_guard'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM PUBLIC', fn);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM %I', fn, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;
