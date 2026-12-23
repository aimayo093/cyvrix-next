-- Field Services: proposed management retention policy, configurable periods,
-- legal holds, run audit and irreversible anonymisation markers.
--
-- This is a management retention policy pending final legal and data protection
-- review. It is not a record of professional legal approval.

ALTER TABLE "public"."FieldJob" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."FieldJobEvent" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."FieldJobReport" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."FieldJobPhoto" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."FieldJobExpense" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."FieldJobEarning" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."CustomerInvoice" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."PartnerWorkOrder" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."PartnerWorkOrderEvent" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."EngineerConversation" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."EngineerMessage" ADD COLUMN IF NOT EXISTS "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "public"."EngineerProfile" ADD COLUMN IF NOT EXISTS "locationClearedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "public"."FieldRetentionSetting" (
  "id"                         TEXT NOT NULL DEFAULT 'default',
  "workRecordsYears"           INTEGER NOT NULL DEFAULT 6,
  "accountingYears"            INTEGER NOT NULL DEFAULT 6,
  "accountingYearEndMonth"     INTEGER NOT NULL DEFAULT 3,
  "accountingYearEndDay"       INTEGER NOT NULL DEFAULT 31,
  "photoMonths"                INTEGER NOT NULL DEFAULT 12,
  "locationDays"               INTEGER NOT NULL DEFAULT 30,
  "applicationMonths"          INTEGER NOT NULL DEFAULT 12,
  "unconfirmedDays"            INTEGER NOT NULL DEFAULT 30,
  "destructiveDeletionEnabled" BOOLEAN NOT NULL DEFAULT false,
  "settingsRevision"           INTEGER NOT NULL DEFAULT 1,
  "updatedById"                TEXT,
  "updatedAt"                  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldRetentionSetting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldRetentionSetting_single_check" CHECK ("id" = 'default'),
  CONSTRAINT "FieldRetentionSetting_workYears_check" CHECK ("workRecordsYears" BETWEEN 1 AND 20),
  CONSTRAINT "FieldRetentionSetting_accountingYears_check" CHECK ("accountingYears" BETWEEN 1 AND 20),
  CONSTRAINT "FieldRetentionSetting_month_check" CHECK ("accountingYearEndMonth" BETWEEN 1 AND 12),
  CONSTRAINT "FieldRetentionSetting_day_check" CHECK ("accountingYearEndDay" BETWEEN 1 AND 31),
  CONSTRAINT "FieldRetentionSetting_photo_check" CHECK ("photoMonths" BETWEEN 1 AND 240),
  CONSTRAINT "FieldRetentionSetting_location_check" CHECK ("locationDays" BETWEEN 1 AND 730),
  CONSTRAINT "FieldRetentionSetting_application_check" CHECK ("applicationMonths" BETWEEN 1 AND 36),
  CONSTRAINT "FieldRetentionSetting_unconfirmed_check" CHECK ("unconfirmedDays" BETWEEN 1 AND 90)
);

CREATE TABLE IF NOT EXISTS "public"."FieldLegalHold" (
  "id"            TEXT NOT NULL,
  "scope"         TEXT NOT NULL,
  "targetId"      TEXT,
  "category"      TEXT NOT NULL,
  "reason"        TEXT NOT NULL,
  "note"          TEXT,
  "placedById"    TEXT NOT NULL,
  "placedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedById"  TEXT,
  "releasedAt"    TIMESTAMP(3),
  "releaseReason" TEXT,
  CONSTRAINT "FieldLegalHold_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldLegalHold_scope_check" CHECK ("scope" IN ('global', 'job', 'work_order', 'invoice', 'partner', 'engineer')),
  CONSTRAINT "FieldLegalHold_target_check" CHECK (("scope" = 'global' AND "targetId" IS NULL) OR ("scope" <> 'global' AND "targetId" IS NOT NULL)),
  CONSTRAINT "FieldLegalHold_category_check" CHECK ("category" IN ('dispute', 'investigation', 'insurance_claim', 'litigation', 'regulatory', 'outstanding_financial', 'other')),
  CONSTRAINT "FieldLegalHold_reason_check" CHECK (btrim("reason") <> ''),
  CONSTRAINT "FieldLegalHold_release_check" CHECK (("releasedAt" IS NULL) = ("releasedById" IS NULL) AND ("releasedAt" IS NOT NULL OR "releaseReason" IS NULL))
);
CREATE INDEX IF NOT EXISTS "FieldLegalHold_scope_target_releasedAt_idx" ON "public"."FieldLegalHold" ("scope", "targetId", "releasedAt");
CREATE INDEX IF NOT EXISTS "FieldLegalHold_releasedAt_idx" ON "public"."FieldLegalHold" ("releasedAt");

CREATE TABLE IF NOT EXISTS "public"."FieldRetentionRun" (
  "id"           TEXT NOT NULL,
  "startedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt"   TIMESTAMP(3),
  "mode"         TEXT NOT NULL,
  "trigger"      TEXT NOT NULL DEFAULT 'cron',
  "actorId"      TEXT,
  "settingsRevision" INTEGER,
  "status"       TEXT NOT NULL DEFAULT 'running',
  "summary"      JSONB NOT NULL DEFAULT '{}',
  "errorSummary" TEXT,
  CONSTRAINT "FieldRetentionRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldRetentionRun_mode_check" CHECK ("mode" IN ('dry_run', 'apply')),
  CONSTRAINT "FieldRetentionRun_trigger_check" CHECK ("trigger" IN ('cron', 'admin')),
  CONSTRAINT "FieldRetentionRun_status_check" CHECK ("status" IN ('running', 'completed', 'failed'))
);
CREATE INDEX IF NOT EXISTS "FieldRetentionRun_startedAt_idx" ON "public"."FieldRetentionRun" ("startedAt");

-- Guards: retention anonymisation is a one-way update that sets anonymisedAt.
-- Once set the record cannot be changed again.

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
  IF OLD."engineerName" IS NOT NULL AND NEW."engineerName" IS NOT NULL
     AND (NEW."engineerName" IS DISTINCT FROM OLD."engineerName"
       OR (NEW."engineerId" IS NOT NULL AND NEW."engineerId" IS DISTINCT FROM OLD."engineerId")) THEN
    RAISE EXCEPTION 'Take the job back before giving it to someone else.';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION "public"."field_job_event_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Job history cannot be changed.';
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Job history cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Job history cannot be changed.';
END
$$;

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

CREATE OR REPLACE FUNCTION "public"."field_job_photo_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A photo record cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."reportId" IS NOT NULL THEN
      RAISE EXCEPTION 'A photo is added before its report is sent.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A photo cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW."reportId" IS NOT NULL AND OLD."reportId" IS NULL
     AND NOT EXISTS (SELECT 1 FROM "public"."FieldJobReport" r WHERE r."id" = NEW."reportId" AND r."jobId" = NEW."jobId") THEN
    RAISE EXCEPTION 'A photo can only go with a report on its own job.';
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL)
     OR (NEW."reportId" IS DISTINCT FROM OLD."reportId" AND (OLD."reportId" IS NOT NULL OR OLD."removedAt" IS NOT NULL))
     OR ROW(NEW."id", NEW."jobId", NEW."engineerName", NEW."stage", NEW."storagePath", NEW."sha256", NEW."sizeBytes", NEW."width", NEW."height", NEW."createdAt")
        IS DISTINCT FROM
        ROW(OLD."id", OLD."jobId", OLD."engineerName", OLD."stage", OLD."storagePath", OLD."sha256", OLD."sizeBytes", OLD."width", OLD."height", OLD."createdAt")
     OR (NEW."note" IS DISTINCT FROM OLD."note" AND NOT (NEW."note" IS NULL AND OLD."removedAt" IS NULL AND NEW."removedAt" IS NOT NULL))
     OR (OLD."removedAt" IS NOT NULL AND ROW(NEW."removedAt", NEW."removedById", NEW."removeReason")
         IS DISTINCT FROM ROW(OLD."removedAt", OLD."removedById", OLD."removeReason")) THEN
    RAISE EXCEPTION 'A photo cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;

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
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'An expense claim cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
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

CREATE OR REPLACE FUNCTION "public"."field_job_earning_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An amount owed cannot be deleted.';
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'An amount owed cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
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

CREATE OR REPLACE FUNCTION "public"."customer_invoice_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A customer invoice cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'draft' THEN
      RAISE EXCEPTION 'A customer invoice starts as a draft.';
    END IF;
    IF NEW."issuedOn" IS NOT NULL OR NEW."dueOn" IS NOT NULL OR NEW."voidedAt" IS NOT NULL OR NEW."voidReason" IS NOT NULL OR NEW."voidedById" IS NOT NULL THEN
      RAISE EXCEPTION 'A draft invoice cannot have issue or void dates.';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'An anonymised customer invoice cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF ROW(NEW."number", NEW."organisationId", NEW."workOrderId", NEW."jobId", NEW."quotationId", NEW."currency", NEW."netPence", NEW."vatRateBp", NEW."vatPence", NEW."totalPence", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."number", OLD."organisationId", OLD."workOrderId", OLD."jobId", OLD."quotationId", OLD."currency", OLD."netPence", OLD."vatRateBp", OLD."vatPence", OLD."totalPence", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'The source or amounts of a customer invoice cannot be changed.';
  END IF;

  IF OLD."status" = 'void' THEN
    RAISE EXCEPTION 'A void customer invoice cannot be changed.';
  END IF;

  IF OLD."status" = 'draft' THEN
    IF NEW."status" = 'draft' THEN
      IF NEW."issuedOn" IS NOT NULL OR NEW."dueOn" IS NOT NULL
         OR NEW."issuerDetails" IS DISTINCT FROM OLD."issuerDetails"
         OR NEW."paymentDetails" IS DISTINCT FROM OLD."paymentDetails" THEN
        RAISE EXCEPTION 'A draft invoice cannot be dated or issued.';
      END IF;
      IF NEW."voidedAt" IS NOT NULL OR NEW."voidReason" IS NOT NULL OR NEW."voidedById" IS NOT NULL THEN
        RAISE EXCEPTION 'A draft invoice cannot carry void details.';
      END IF;
      RETURN NEW;
    ELSIF NEW."status" = 'issued' THEN
      IF NEW."issuedOn" IS NULL OR NEW."dueOn" IS NULL
         OR NEW."dueOn" <> (NEW."issuedOn" + NEW."paymentTermsDays")
         OR NEW."issuerDetails" IS NULL OR btrim(NEW."issuerDetails") = ''
         OR NEW."voidedAt" IS NOT NULL OR NEW."voidReason" IS NOT NULL OR NEW."voidedById" IS NOT NULL THEN
        RAISE EXCEPTION 'An issued invoice needs an issue date, matching due date, issuer details and no void details.';
      END IF;
      RETURN NEW;
    ELSIF NEW."status" = 'void' THEN
      IF NEW."issuedOn" IS NOT NULL OR NEW."dueOn" IS NOT NULL
         OR NEW."voidedAt" IS NULL OR NEW."voidReason" IS NULL OR btrim(NEW."voidReason") = '' OR NEW."voidedById" IS NULL THEN
        RAISE EXCEPTION 'A voided draft needs a reason and no issue date.';
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'That draft invoice status is not allowed.';
  END IF;

  IF OLD."status" = 'issued' THEN
    IF NEW."status" = 'issued' THEN
      IF ROW(NEW."billToName", NEW."billToAddress", NEW."billToEmail", NEW."purchaseOrderReference", NEW."notes", NEW."paymentTermsDays", NEW."issuerDetails", NEW."paymentDetails", NEW."issuedOn", NEW."dueOn")
         IS DISTINCT FROM
         ROW(OLD."billToName", OLD."billToAddress", OLD."billToEmail", OLD."purchaseOrderReference", OLD."notes", OLD."paymentTermsDays", OLD."issuerDetails", OLD."paymentDetails", OLD."issuedOn", OLD."dueOn") THEN
        RAISE EXCEPTION 'An issued customer invoice cannot be changed.';
      END IF;
      IF NEW."voidedAt" IS NOT NULL OR NEW."voidReason" IS NOT NULL OR NEW."voidedById" IS NOT NULL THEN
        RAISE EXCEPTION 'An issued invoice cannot carry void details.';
      END IF;
      RETURN NEW;
    ELSIF NEW."status" = 'void' THEN
      IF NEW."voidedAt" IS NULL OR NEW."voidReason" IS NULL OR btrim(NEW."voidReason") = '' OR NEW."voidedById" IS NULL THEN
        RAISE EXCEPTION 'Voiding an invoice needs a reason.';
      END IF;
      IF ROW(NEW."billToName", NEW."billToAddress", NEW."billToEmail", NEW."purchaseOrderReference", NEW."notes", NEW."paymentTermsDays", NEW."issuerDetails", NEW."paymentDetails", NEW."issuedOn", NEW."dueOn")
         IS DISTINCT FROM
         ROW(OLD."billToName", OLD."billToAddress", OLD."billToEmail", OLD."purchaseOrderReference", OLD."notes", OLD."paymentTermsDays", OLD."issuerDetails", OLD."paymentDetails", OLD."issuedOn", OLD."dueOn") THEN
        RAISE EXCEPTION 'Voiding an invoice cannot change its details.';
      END IF;
      IF EXISTS (
        SELECT 1 FROM "public"."CustomerInvoicePayment" p
        WHERE p."invoiceId" = NEW."id" AND p."reversedAt" IS NULL
      ) THEN
        RAISE EXCEPTION 'An invoice with recorded payments cannot be voided.';
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'That issued invoice status is not allowed.';
  END IF;

  RAISE EXCEPTION 'That customer invoice change is not allowed.';
END
$$;

CREATE OR REPLACE FUNCTION "public"."partner_work_order_event_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Work order history cannot be changed.';
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Work order history cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Work order history cannot be changed.';
END
$$;

CREATE OR REPLACE FUNCTION "public"."engineer_message_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "public"."EngineerConversation" c WHERE c."id" = OLD."conversationId") THEN
      RAISE EXCEPTION 'A message cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A message cannot be changed.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF ROW(NEW."id", NEW."conversationId", NEW."fromStaff", NEW."authorId", NEW."body", NEW."urgent", NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."id", OLD."conversationId", OLD."fromStaff", OLD."authorId", OLD."body", OLD."urgent", OLD."createdAt")
     OR (OLD."readAt" IS NOT NULL AND NEW."readAt" IS DISTINCT FROM OLD."readAt") THEN
    RAISE EXCEPTION 'A message cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;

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

DROP TRIGGER IF EXISTS "FieldJob_guard" ON "public"."FieldJob";
CREATE TRIGGER "FieldJob_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJob"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_guard"();
DROP TRIGGER IF EXISTS "FieldJobEvent_guard" ON "public"."FieldJobEvent";
CREATE TRIGGER "FieldJobEvent_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobEvent"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_event_guard"();
DROP TRIGGER IF EXISTS "FieldJobReport_guard" ON "public"."FieldJobReport";
CREATE TRIGGER "FieldJobReport_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobReport"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_report_guard"();
DROP TRIGGER IF EXISTS "FieldJobPhoto_guard" ON "public"."FieldJobPhoto";
CREATE TRIGGER "FieldJobPhoto_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."FieldJobPhoto"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_photo_guard"();
DROP TRIGGER IF EXISTS "FieldJobExpense_guard" ON "public"."FieldJobExpense";
CREATE TRIGGER "FieldJobExpense_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."FieldJobExpense"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_expense_guard"();
DROP TRIGGER IF EXISTS "FieldJobEarning_guard" ON "public"."FieldJobEarning";
CREATE TRIGGER "FieldJobEarning_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobEarning"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_earning_guard"();
DROP TRIGGER IF EXISTS "CustomerInvoice_guard" ON "public"."CustomerInvoice";
CREATE TRIGGER "CustomerInvoice_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."CustomerInvoice"
  FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_guard"();
DROP TRIGGER IF EXISTS "PartnerWorkOrderEvent_guard" ON "public"."PartnerWorkOrderEvent";
CREATE TRIGGER "PartnerWorkOrderEvent_guard" BEFORE UPDATE OR DELETE ON "public"."PartnerWorkOrderEvent"
  FOR EACH ROW EXECUTE FUNCTION "public"."partner_work_order_event_guard"();
DROP TRIGGER IF EXISTS "EngineerMessage_guard" ON "public"."EngineerMessage";
CREATE TRIGGER "EngineerMessage_guard" BEFORE UPDATE OR DELETE ON "public"."EngineerMessage"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_message_guard"();
DROP TRIGGER IF EXISTS "EngineerConversation_guard" ON "public"."EngineerConversation";
CREATE TRIGGER "EngineerConversation_guard" BEFORE UPDATE OR DELETE ON "public"."EngineerConversation"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_conversation_guard"();

-- Server only: RLS on, API roles revoked, functions not executable publicly.
ALTER TABLE "public"."FieldRetentionSetting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."FieldLegalHold" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."FieldRetentionRun" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  tbl TEXT;
  fn TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['FieldRetentionSetting', 'FieldLegalHold', 'FieldRetentionRun'] LOOP
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['field_job_guard', 'field_job_event_guard', 'field_job_report_guard', 'field_job_photo_guard',
    'field_job_expense_guard', 'field_job_earning_guard', 'customer_invoice_guard', 'partner_work_order_event_guard',
    'engineer_message_guard', 'engineer_conversation_guard'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM PUBLIC', fn);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM %I', fn, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;
