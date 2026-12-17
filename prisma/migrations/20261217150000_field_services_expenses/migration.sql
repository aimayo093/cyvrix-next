-- Field Services: costs engineers claim back on a job (docs/field-services).
--
-- One new table and one private bucket. Two existing checks are replaced by
-- wider ones that still allow everything they allowed before. No data changes.
-- Server-only like the other job tables: RLS on, no policies, API roles revoked.

CREATE TABLE IF NOT EXISTS "public"."FieldJobExpense" (
  -- Made by the engineer's app, so a claim sent again after a lost connection is the same claim.
  "id"           TEXT NOT NULL,
  "jobId"        TEXT NOT NULL,
  "profileId"    TEXT,
  "engineerName" TEXT NOT NULL,
  "category"     TEXT NOT NULL,
  "amountPence"  INTEGER NOT NULL,
  "spentOn"      DATE NOT NULL,
  "description"  TEXT NOT NULL,
  -- The receipt: our own re-encoded copy of the picture, as with job photos.
  "storagePath"  TEXT,
  "sha256"       TEXT,
  "sizeBytes"    INTEGER,
  "width"        INTEGER,
  "height"       INTEGER,
  -- Why there is no receipt. One or the other, never neither.
  "noReceipt"    TEXT,
  "status"       TEXT NOT NULL DEFAULT 'claimed',
  -- Shown to the engineer.
  "reviewNote"   TEXT,
  "reviewedById" TEXT,
  "reviewedAt"   TIMESTAMP(3),
  "earningId"    TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobExpense_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobExpense_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobExpense_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobExpense_earningId_fkey" FOREIGN KEY ("earningId") REFERENCES "public"."FieldJobEarning" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobExpense_category_check" CHECK ("category" IN ('parking', 'travel', 'parts', 'hire', 'stay', 'other')),
  CONSTRAINT "FieldJobExpense_amount_check" CHECK ("amountPence" BETWEEN 1 AND 500000),
  CONSTRAINT "FieldJobExpense_status_check" CHECK ("status" IN ('claimed', 'approved', 'refused', 'withdrawn')),
  CONSTRAINT "FieldJobExpense_receipt_check" CHECK (
    ("storagePath" IS NULL) = ("noReceipt" IS NOT NULL)
    AND ("storagePath" IS NULL) = ("sha256" IS NULL) AND ("storagePath" IS NULL) = ("sizeBytes" IS NULL)
    AND ("storagePath" IS NULL) = ("width" IS NULL) AND ("storagePath" IS NULL) = ("height" IS NULL)),
  CONSTRAINT "FieldJobExpense_reviewed_check" CHECK (
    ("reviewedById" IS NULL) = ("reviewedAt" IS NULL) AND ("status" IN ('approved', 'refused')) = ("reviewedAt" IS NOT NULL)),
  CONSTRAINT "FieldJobExpense_refused_check" CHECK ("status" <> 'refused' OR ("reviewNote" IS NOT NULL AND btrim("reviewNote") <> '')),
  CONSTRAINT "FieldJobExpense_earning_check" CHECK (("status" = 'approved') = ("earningId" IS NOT NULL)),
  -- An account cannot be deleted while its owner waits for an answer.
  CONSTRAINT "FieldJobExpense_waiting_check" CHECK ("status" <> 'claimed' OR "profileId" IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobExpense_storagePath_key" ON "public"."FieldJobExpense" ("storagePath");
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobExpense_earningId_key" ON "public"."FieldJobExpense" ("earningId");
CREATE INDEX IF NOT EXISTS "FieldJobExpense_jobId_createdAt_idx" ON "public"."FieldJobExpense" ("jobId", "createdAt");
CREATE INDEX IF NOT EXISTS "FieldJobExpense_profileId_idx" ON "public"."FieldJobExpense" ("profileId");
CREATE INDEX IF NOT EXISTS "FieldJobExpense_status_createdAt_idx" ON "public"."FieldJobExpense" ("status", "createdAt");

-- An approved expense is owed like any other amount, and is nobody's accepted offer.
ALTER TABLE "public"."FieldJobEarning" DROP CONSTRAINT IF EXISTS "FieldJobEarning_kind_check";
ALTER TABLE "public"."FieldJobEarning" ADD CONSTRAINT "FieldJobEarning_kind_check"
  CHECK ("kind" IN ('job', 'part') OR ("kind" = 'expense' AND "offerId" IS NULL AND "travelPence" = 0));

ALTER TABLE "public"."FieldJobEvent" DROP CONSTRAINT IF EXISTS "FieldJobEvent_kind_check";
ALTER TABLE "public"."FieldJobEvent" ADD CONSTRAINT "FieldJobEvent_kind_check" CHECK ("kind" IN ('created', 'edited', 'offered', 'declined', 'withdrawn',
  'expired', 'accepted', 'progress', 'released', 'site_changed', 'report_submitted', 'report_returned', 'completed', 'cancelled', 'paid', 'payment_corrected',
  'expense_claimed', 'expense_withdrawn', 'expense_approved', 'expense_refused'));

-- A claim is answered once and never altered. The profile link may be cleared when the account is deleted.
CREATE OR REPLACE FUNCTION "public"."field_job_expense_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An expense claim cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'claimed' THEN
      RAISE EXCEPTION 'An expense starts as a claim.';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL)
     OR ROW(NEW."id", NEW."jobId", NEW."engineerName", NEW."category", NEW."amountPence", NEW."spentOn", NEW."description", NEW."storagePath",
            NEW."sha256", NEW."sizeBytes", NEW."width", NEW."height", NEW."noReceipt", NEW."createdAt")
        IS DISTINCT FROM
        ROW(OLD."id", OLD."jobId", OLD."engineerName", OLD."category", OLD."amountPence", OLD."spentOn", OLD."description", OLD."storagePath",
            OLD."sha256", OLD."sizeBytes", OLD."width", OLD."height", OLD."noReceipt", OLD."createdAt")
     OR (OLD."status" <> 'claimed' AND ROW(NEW."status", NEW."reviewNote", NEW."reviewedById", NEW."reviewedAt", NEW."earningId")
         IS DISTINCT FROM ROW(OLD."status", OLD."reviewNote", OLD."reviewedById", OLD."reviewedAt", OLD."earningId")) THEN
    RAISE EXCEPTION 'An expense claim cannot be changed.';
  END IF;
  IF NEW."earningId" IS NOT NULL AND OLD."earningId" IS NULL AND NOT EXISTS (
    SELECT 1 FROM "public"."FieldJobEarning" e
    WHERE e."id" = NEW."earningId" AND e."kind" = 'expense' AND e."jobId" = NEW."jobId" AND e."profileId" = NEW."profileId" AND e."payPence" = NEW."amountPence"
  ) THEN
    RAISE EXCEPTION 'An approved expense must be owed in full to the engineer who claimed it.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobExpense_guard" ON "public"."FieldJobExpense";
CREATE TRIGGER "FieldJobExpense_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."FieldJobExpense"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_expense_guard"();

-- Server only.
ALTER TABLE "public"."FieldJobExpense" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION "public"."field_job_expense_guard"() FROM PUBLIC;
DO $$
DECLARE
  role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "public"."FieldJobExpense" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_job_expense_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;

-- Private bucket, as job-photos: only the server can read or write it, and it only ever stores JPEGs.
INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit", "allowed_mime_types")
VALUES ('expense-receipts', 'expense-receipts', false, 5242880, ARRAY['image/jpeg'])
ON CONFLICT ("id") DO UPDATE SET "public" = false, "file_size_limit" = EXCLUDED."file_size_limit", "allowed_mime_types" = EXCLUDED."allowed_mime_types";
