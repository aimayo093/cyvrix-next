-- Field Services Phase 6 gap: a customer-facing signing ceremony distinct from
-- the engineer's device. One table of hashed, single-use links for a report
-- version, with the signature stored separately from the frozen report text.

CREATE TABLE IF NOT EXISTS "public"."FieldReportSigningLink" (
  "id"            TEXT NOT NULL,
  "reportId"      TEXT NOT NULL,
  "jobId"         TEXT NOT NULL,
  "tokenHash"     TEXT NOT NULL,
  "expiresAt"     TIMESTAMP(3) NOT NULL,
  "createdById"   TEXT NOT NULL,
  "createdByKind" TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt"     TIMESTAMP(3),
  "signedAt"      TIMESTAMP(3),
  "signerName"    TEXT,
  "signaturePng"  TEXT,
  "anonymisedAt"  TIMESTAMP(3),
  CONSTRAINT "FieldReportSigningLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldReportSigningLink_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."FieldJobReport" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FieldReportSigningLink_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FieldReportSigningLink_tokenHash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "FieldReportSigningLink_createdByKind_check" CHECK ("createdByKind" IN ('engineer', 'staff')),
  CONSTRAINT "FieldReportSigningLink_signed_check" CHECK (
    ("signedAt" IS NULL AND "signerName" IS NULL AND "signaturePng" IS NULL)
    OR (
      "signedAt" IS NOT NULL AND "anonymisedAt" IS NOT NULL
      AND "signerName" IS NULL AND "signaturePng" IS NULL
    )
    OR (
      "signedAt" IS NOT NULL AND "anonymisedAt" IS NULL
      AND "signerName" IS NOT NULL AND btrim("signerName") <> ''
      AND "signaturePng" IS NOT NULL AND length("signaturePng") <= 200000
      AND "signaturePng" LIKE 'data:image/png;base64,%'
    )
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldReportSigningLink_tokenHash_key" ON "public"."FieldReportSigningLink" ("tokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "FieldReportSigningLink_one_signed_per_report" ON "public"."FieldReportSigningLink" ("reportId") WHERE "signedAt" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "FieldReportSigningLink_reportId_idx" ON "public"."FieldReportSigningLink" ("reportId");
CREATE INDEX IF NOT EXISTS "FieldReportSigningLink_jobId_idx" ON "public"."FieldReportSigningLink" ("jobId");

-- A signing link must point at a report belonging to the same job, so retention
-- and scoped queries always reach it through the job.
CREATE OR REPLACE FUNCTION "public"."field_signing_link_scope"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "public"."FieldJobReport" r WHERE r."id" = NEW."reportId" AND r."jobId" = NEW."jobId"
  ) THEN
    RAISE EXCEPTION 'A signing link must point at a report on the same job.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldReportSigningLink_scope" ON "public"."FieldReportSigningLink";
CREATE TRIGGER "FieldReportSigningLink_scope"
BEFORE INSERT OR UPDATE OF "reportId", "jobId" ON "public"."FieldReportSigningLink"
FOR EACH ROW EXECUTE FUNCTION "public"."field_signing_link_scope"();

CREATE OR REPLACE FUNCTION "public"."field_signing_link_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."signedAt" IS NOT NULL OR OLD."anonymisedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A signed report link cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."anonymisedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A report signing record cannot be changed after anonymisation.';
  END IF;
  IF NEW."anonymisedAt" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF OLD."signedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A signed report link cannot be changed.';
  END IF;
  IF ROW(NEW."reportId", NEW."jobId", NEW."tokenHash", NEW."expiresAt", NEW."createdById", NEW."createdByKind", NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."reportId", OLD."jobId", OLD."tokenHash", OLD."expiresAt", OLD."createdById", OLD."createdByKind", OLD."createdAt") THEN
    RAISE EXCEPTION 'A signing link cannot be moved or reissued in place.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldReportSigningLink_guard" ON "public"."FieldReportSigningLink";
CREATE TRIGGER "FieldReportSigningLink_guard"
BEFORE UPDATE OR DELETE ON "public"."FieldReportSigningLink"
FOR EACH ROW EXECUTE FUNCTION "public"."field_signing_link_guard"();

DO $$
DECLARE role_name TEXT;
BEGIN
  ALTER TABLE "public"."FieldReportSigningLink" ENABLE ROW LEVEL SECURITY;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "public"."FieldReportSigningLink" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_signing_link_guard"() FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_signing_link_scope"() FROM %I', role_name);
    END IF;
  END LOOP;
  REVOKE ALL ON FUNCTION "public"."field_signing_link_guard"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."field_signing_link_scope"() FROM PUBLIC;
END
$$;
