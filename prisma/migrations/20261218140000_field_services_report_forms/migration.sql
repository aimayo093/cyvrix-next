-- Field Services Phase 6: configurable service report form fields, report answers and signature.
-- Additive: one new table and two new columns on FieldJobReport; existing rows get '{}' and NULL.

CREATE TABLE IF NOT EXISTS "public"."ReportFormField" (
  "id"              TEXT NOT NULL,
  "serviceId"       TEXT,
  "serviceCategory" TEXT,
  "key"             TEXT NOT NULL,
  "label"           TEXT NOT NULL,
  "kind"            TEXT NOT NULL DEFAULT 'text',
  "required"        BOOLEAN NOT NULL DEFAULT false,
  "options"         TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "helpText"        TEXT,
  "sortOrder"       INTEGER NOT NULL DEFAULT 0,
  "active"          BOOLEAN NOT NULL DEFAULT true,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReportFormField_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReportFormField_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "public"."ServiceCatalogueItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReportFormField_key_check" CHECK ("key" ~ '^[a-z][a-z0-9_]{0,40}$'),
  CONSTRAINT "ReportFormField_label_check" CHECK (btrim("label") <> ''),
  CONSTRAINT "ReportFormField_kind_check" CHECK ("kind" IN ('text', 'textarea', 'number', 'date', 'checkbox', 'select')),
  CONSTRAINT "ReportFormField_options_check" CHECK (cardinality("options") <= 50),
  CONSTRAINT "ReportFormField_sort_check" CHECK ("sortOrder" BETWEEN 0 AND 10000)
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReportFormField_scope_key_key" ON "public"."ReportFormField" (COALESCE("serviceId", ''), COALESCE("serviceCategory", ''), "key");
CREATE INDEX IF NOT EXISTS "ReportFormField_serviceId_sortOrder_idx" ON "public"."ReportFormField" ("serviceId", "sortOrder");
CREATE INDEX IF NOT EXISTS "ReportFormField_serviceCategory_sortOrder_idx" ON "public"."ReportFormField" ("serviceCategory", "sortOrder");

ALTER TABLE "public"."FieldJobReport"
  ADD COLUMN IF NOT EXISTS "signaturePng" TEXT,
  ADD COLUMN IF NOT EXISTS "answers" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "public"."FieldJobReport"
  DROP CONSTRAINT IF EXISTS "FieldJobReport_signature_check";
ALTER TABLE "public"."FieldJobReport"
  ADD CONSTRAINT "FieldJobReport_signature_check" CHECK ("signaturePng" IS NULL OR (length("signaturePng") <= 200000 AND "signaturePng" LIKE 'data:image/png;base64,%'));
ALTER TABLE "public"."FieldJobReport"
  DROP CONSTRAINT IF EXISTS "FieldJobReport_answers_check";
ALTER TABLE "public"."FieldJobReport"
  ADD CONSTRAINT "FieldJobReport_answers_check" CHECK (jsonb_typeof("answers") = 'object');

-- A submitted report, including configured answers and any signature, is immutable.
CREATE OR REPLACE FUNCTION "public"."field_job_report_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A submitted report cannot be deleted.';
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

DO $$
DECLARE role_name TEXT;
BEGIN
  ALTER TABLE "public"."ReportFormField" ENABLE ROW LEVEL SECURITY;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "public"."ReportFormField" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_job_report_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
  REVOKE ALL ON FUNCTION "public"."field_job_report_guard"() FROM PUBLIC;
END
$$;
