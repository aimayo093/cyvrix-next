-- Field Services Phase 2 gaps: references, interview scheduling and versioned
-- agreement acceptances. Additive: three new tables and two supporting relations.

CREATE TABLE IF NOT EXISTS "public"."EngineerReference" (
  "id"           TEXT NOT NULL,
  "profileId"    TEXT NOT NULL,
  "name"         TEXT NOT NULL,
  "organisation" TEXT NOT NULL,
  "relationship" TEXT NOT NULL,
  "email"        TEXT,
  "phone"        TEXT,
  "status"       TEXT NOT NULL DEFAULT 'declared',
  "checkedAt"    TIMESTAMP(3),
  "checkedById"  TEXT,
  "checkedHow"   TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerReference_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerReference_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerReference_status_check" CHECK ("status" IN ('declared', 'verified', 'not_verified')),
  CONSTRAINT "EngineerReference_name_check" CHECK (btrim("name") <> ''),
  CONSTRAINT "EngineerReference_organisation_check" CHECK (btrim("organisation") <> ''),
  CONSTRAINT "EngineerReference_relationship_check" CHECK (btrim("relationship") <> ''),
  CONSTRAINT "EngineerReference_contact_check" CHECK (COALESCE(btrim("email"), '') <> '' OR COALESCE(btrim("phone"), '') <> ''),
  CONSTRAINT "EngineerReference_checked_check" CHECK (
    ("status" = 'declared' AND "checkedAt" IS NULL AND "checkedById" IS NULL AND "checkedHow" IS NULL)
    OR ("status" IN ('verified', 'not_verified') AND "checkedAt" IS NOT NULL AND "checkedById" IS NOT NULL AND btrim("checkedHow") <> '')
  )
);
CREATE INDEX IF NOT EXISTS "EngineerReference_profileId_idx" ON "public"."EngineerReference" ("profileId");

CREATE TABLE IF NOT EXISTS "public"."EngineerAgreement" (
  "id"          TEXT NOT NULL,
  "key"         TEXT NOT NULL,
  "title"       TEXT NOT NULL,
  "body"        TEXT NOT NULL,
  "version"     INTEGER NOT NULL DEFAULT 1,
  "required"    BOOLEAN NOT NULL DEFAULT true,
  "status"      TEXT NOT NULL DEFAULT 'draft',
  "publishedAt" TIMESTAMP(3),
  "retiredAt"   TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerAgreement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerAgreement_key_check" CHECK ("key" ~ '^[a-z][a-z0-9_]{1,60}$'),
  CONSTRAINT "EngineerAgreement_title_check" CHECK (btrim("title") <> ''),
  CONSTRAINT "EngineerAgreement_body_check" CHECK (btrim("body") <> ''),
  CONSTRAINT "EngineerAgreement_version_check" CHECK ("version" >= 1),
  CONSTRAINT "EngineerAgreement_status_check" CHECK ("status" IN ('draft', 'published', 'retired'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerAgreement_key_version_key" ON "public"."EngineerAgreement" ("key", "version");
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerAgreement_one_published_per_key" ON "public"."EngineerAgreement" ("key") WHERE "status" = 'published';
CREATE INDEX IF NOT EXISTS "EngineerAgreement_key_status_idx" ON "public"."EngineerAgreement" ("key", "status");

CREATE TABLE IF NOT EXISTS "public"."EngineerAgreementAcceptance" (
  "id"             TEXT NOT NULL,
  "profileId"      TEXT NOT NULL,
  "agreementId"    TEXT NOT NULL,
  "agreementKey"   TEXT NOT NULL,
  "title"          TEXT NOT NULL,
  "version"        INTEGER NOT NULL,
  "bodyHash"       TEXT NOT NULL,
  "acceptedByName" TEXT NOT NULL,
  "acceptedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerAgreementAcceptance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerAgreementAcceptance_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerAgreementAcceptance_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "public"."EngineerAgreement" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EngineerAgreementAcceptance_bodyHash_check" CHECK ("bodyHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "EngineerAgreementAcceptance_acceptedByName_check" CHECK (btrim("acceptedByName") <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerAgreementAcceptance_profileId_agreementId_key" ON "public"."EngineerAgreementAcceptance" ("profileId", "agreementId");
CREATE INDEX IF NOT EXISTS "EngineerAgreementAcceptance_profileId_idx" ON "public"."EngineerAgreementAcceptance" ("profileId");
CREATE INDEX IF NOT EXISTS "EngineerAgreementAcceptance_agreementId_idx" ON "public"."EngineerAgreementAcceptance" ("agreementId");

CREATE TABLE IF NOT EXISTS "public"."EngineerInterview" (
  "id"              TEXT NOT NULL,
  "profileId"       TEXT NOT NULL,
  "startsAt"        TIMESTAMP(3) NOT NULL,
  "durationMinutes" INTEGER NOT NULL DEFAULT 30,
  "mode"            TEXT NOT NULL DEFAULT 'phone',
  "details"         TEXT,
  "status"          TEXT NOT NULL DEFAULT 'proposed',
  "proposedById"    TEXT NOT NULL,
  "proposedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "respondedAt"     TIMESTAMP(3),
  "cancelledAt"     TIMESTAMP(3),
  "cancelReason"    TEXT,
  "completedAt"     TIMESTAMP(3),
  "outcomeNote"     TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerInterview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerInterview_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerInterview_mode_check" CHECK ("mode" IN ('phone', 'video', 'in_person')),
  CONSTRAINT "EngineerInterview_status_check" CHECK ("status" IN ('proposed', 'scheduled', 'declined', 'cancelled', 'completed')),
  CONSTRAINT "EngineerInterview_duration_check" CHECK ("durationMinutes" BETWEEN 15 AND 240)
);
CREATE INDEX IF NOT EXISTS "EngineerInterview_profileId_startsAt_idx" ON "public"."EngineerInterview" ("profileId", "startsAt");
CREATE INDEX IF NOT EXISTS "EngineerInterview_status_startsAt_idx" ON "public"."EngineerInterview" ("status", "startsAt");

-- A published or retired agreement wording is frozen. Retiring a published
-- version only changes status and retiredAt; everything else is fixed.
CREATE OR REPLACE FUNCTION "public"."field_agreement_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'draft' THEN
      RAISE EXCEPTION 'A published agreement cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'draft' AND NEW."status" NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'A draft agreement can only be edited or published.';
  END IF;
  IF OLD."status" = 'published' AND NEW."status" NOT IN ('published', 'retired') THEN
    RAISE EXCEPTION 'A published agreement can only be retired.';
  END IF;
  IF OLD."status" = 'retired' AND ROW(NEW."status", NEW."publishedAt", NEW."retiredAt")
      IS DISTINCT FROM ROW(OLD."status", OLD."publishedAt", OLD."retiredAt") THEN
    RAISE EXCEPTION 'A retired agreement cannot be changed.';
  END IF;
  IF OLD."status" <> 'draft' AND
     ROW(NEW."id", NEW."key", NEW."title", NEW."body", NEW."version", NEW."required", NEW."createdById", NEW."createdAt", NEW."publishedAt")
     IS DISTINCT FROM
     ROW(OLD."id", OLD."key", OLD."title", OLD."body", OLD."version", OLD."required", OLD."createdById", OLD."createdAt", OLD."publishedAt") THEN
    RAISE EXCEPTION 'Published agreement wording cannot be changed. Create a new version.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "EngineerAgreement_guard" ON "public"."EngineerAgreement";
CREATE TRIGGER "EngineerAgreement_guard"
BEFORE UPDATE OR DELETE ON "public"."EngineerAgreement"
FOR EACH ROW EXECUTE FUNCTION "public"."field_agreement_guard"();

-- What an engineer accepted is evidence: the row can be removed only when the
-- profile is deleted (cascade), never rewritten or deleted directly.
CREATE OR REPLACE FUNCTION "public"."field_agreement_acceptance_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "public"."EngineerProfile" p WHERE p."id" = OLD."profileId") THEN
      RAISE EXCEPTION 'An agreement acceptance cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'Agreement acceptances cannot be truncated.';
  END IF;
  RAISE EXCEPTION 'An agreement acceptance cannot be changed.';
END
$$;
DROP TRIGGER IF EXISTS "EngineerAgreementAcceptance_guard" ON "public"."EngineerAgreementAcceptance";
CREATE TRIGGER "EngineerAgreementAcceptance_guard"
BEFORE UPDATE OR DELETE ON "public"."EngineerAgreementAcceptance"
FOR EACH ROW EXECUTE FUNCTION "public"."field_agreement_acceptance_guard"();
DROP TRIGGER IF EXISTS "EngineerAgreementAcceptance_truncate" ON "public"."EngineerAgreementAcceptance";
CREATE TRIGGER "EngineerAgreementAcceptance_truncate"
BEFORE TRUNCATE ON "public"."EngineerAgreementAcceptance"
FOR EACH STATEMENT EXECUTE FUNCTION "public"."field_agreement_acceptance_guard"();

DO $$
DECLARE role_name TEXT;
        table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['EngineerReference', 'EngineerAgreement', 'EngineerAgreementAcceptance', 'EngineerInterview'] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', table_name);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', table_name, role_name);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_agreement_guard"() FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_agreement_acceptance_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
  REVOKE ALL ON FUNCTION "public"."field_agreement_guard"() FROM PUBLIC;
  REVOKE ALL ON FUNCTION "public"."field_agreement_acceptance_guard"() FROM PUBLIC;
END
$$;
