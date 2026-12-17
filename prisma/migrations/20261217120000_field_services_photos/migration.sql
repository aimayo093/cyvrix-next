-- Field Services: photos engineers add to a job and send with its report
-- (docs/field-services).
--
-- Additive only: one new table and one private bucket. Server-only like the
-- other job tables: RLS on, no policies, API roles revoked.

CREATE TABLE IF NOT EXISTS "public"."FieldJobPhoto" (
  "id"           TEXT NOT NULL,
  "jobId"        TEXT NOT NULL,
  -- Empty until the report it goes with is sent. Then it is part of that report.
  "reportId"     TEXT,
  "profileId"    TEXT,
  "engineerName" TEXT NOT NULL,
  "stage"        TEXT NOT NULL,
  "note"         TEXT,
  "storagePath"  TEXT NOT NULL,
  -- Of the file as stored: our own re-encoded copy, not the engineer's original.
  "sha256"       TEXT NOT NULL,
  "sizeBytes"    INTEGER NOT NULL,
  "width"        INTEGER NOT NULL,
  "height"       INTEGER NOT NULL,
  -- When we received it. A phone's own date can be wrong, and is removed with the rest of its metadata.
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- The file is deleted; this line stays to say that there was one and who removed it.
  "removedAt"    TIMESTAMP(3),
  "removedById"  TEXT,
  "removeReason" TEXT,
  CONSTRAINT "FieldJobPhoto_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobPhoto_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobPhoto_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "public"."FieldJobReport" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobPhoto_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobPhoto_stage_check" CHECK ("stage" IN ('before', 'after', 'detail')),
  CONSTRAINT "FieldJobPhoto_size_check" CHECK ("sizeBytes" > 0 AND "width" > 0 AND "height" > 0),
  CONSTRAINT "FieldJobPhoto_removed_check" CHECK (("removedAt" IS NULL) = ("removedById" IS NULL) AND ("removedAt" IS NOT NULL OR "removeReason" IS NULL)),
  -- A photo that went with a report is only removed for a reason someone can read later.
  CONSTRAINT "FieldJobPhoto_reason_check" CHECK ("removedAt" IS NULL OR "reportId" IS NULL OR ("removeReason" IS NOT NULL AND btrim("removeReason") <> '')),
  -- What the engineer wrote goes with the picture.
  CONSTRAINT "FieldJobPhoto_note_check" CHECK ("removedAt" IS NULL OR "note" IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobPhoto_storagePath_key" ON "public"."FieldJobPhoto" ("storagePath");
-- Sent again after a lost connection: the same picture is kept once.
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobPhoto_one_copy" ON "public"."FieldJobPhoto" ("jobId", "profileId", "sha256") WHERE "removedAt" IS NULL;
CREATE INDEX IF NOT EXISTS "FieldJobPhoto_jobId_createdAt_idx" ON "public"."FieldJobPhoto" ("jobId", "createdAt");
CREATE INDEX IF NOT EXISTS "FieldJobPhoto_reportId_idx" ON "public"."FieldJobPhoto" ("reportId");
CREATE INDEX IF NOT EXISTS "FieldJobPhoto_profileId_idx" ON "public"."FieldJobPhoto" ("profileId");

-- A photo is evidence. It may be sent with a report once, removed once, and lose its
-- profile link when the account is deleted. Nothing else about it changes.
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
  IF NEW."reportId" IS NOT NULL AND OLD."reportId" IS NULL
     AND NOT EXISTS (SELECT 1 FROM "public"."FieldJobReport" r WHERE r."id" = NEW."reportId" AND r."jobId" = NEW."jobId") THEN
    RAISE EXCEPTION 'A photo can only go with a report on its own job.';
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL)
     OR (NEW."reportId" IS DISTINCT FROM OLD."reportId" AND (OLD."reportId" IS NOT NULL OR OLD."removedAt" IS NOT NULL))
     OR ROW(NEW."id", NEW."jobId", NEW."engineerName", NEW."stage", NEW."storagePath", NEW."sha256", NEW."sizeBytes", NEW."width", NEW."height", NEW."createdAt")
        IS DISTINCT FROM
        ROW(OLD."id", OLD."jobId", OLD."engineerName", OLD."stage", OLD."storagePath", OLD."sha256", OLD."sizeBytes", OLD."width", OLD."height", OLD."createdAt")
     -- The note is cleared when the picture is removed, and only then.
     OR (NEW."note" IS DISTINCT FROM OLD."note" AND NOT (NEW."note" IS NULL AND OLD."removedAt" IS NULL AND NEW."removedAt" IS NOT NULL))
     OR (OLD."removedAt" IS NOT NULL AND ROW(NEW."removedAt", NEW."removedById", NEW."removeReason")
         IS DISTINCT FROM ROW(OLD."removedAt", OLD."removedById", OLD."removeReason")) THEN
    RAISE EXCEPTION 'A photo cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobPhoto_guard" ON "public"."FieldJobPhoto";
CREATE TRIGGER "FieldJobPhoto_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."FieldJobPhoto"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_photo_guard"();

-- Server only.
ALTER TABLE "public"."FieldJobPhoto" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION "public"."field_job_photo_guard"() FROM PUBLIC;
DO $$
DECLARE
  role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "public"."FieldJobPhoto" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_job_photo_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;

-- Private bucket, as engineer-documents: no storage policies, so only the server can
-- read or write it. It takes JPEGs only, because that is all the server ever stores.
INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit", "allowed_mime_types")
VALUES ('job-photos', 'job-photos', false, 5242880, ARRAY['image/jpeg'])
ON CONFLICT ("id") DO UPDATE SET "public" = false, "file_size_limit" = EXCLUDED."file_size_limit", "allowed_mime_types" = EXCLUDED."allowed_mime_types";
