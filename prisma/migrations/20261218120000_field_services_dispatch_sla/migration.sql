-- Field Services Phase 5: matching weights, SLA policies and per-job SLA snapshots.
-- Additive only: three new tables, no existing table altered. Server-only:
-- RLS on, no policies, API roles revoked.

CREATE TABLE IF NOT EXISTS "public"."FieldMatchingSetting" (
  "id"                   TEXT NOT NULL DEFAULT 'default',
  "skillWeightBp"        INTEGER NOT NULL DEFAULT 3000,
  "geographicWeightBp"   INTEGER NOT NULL DEFAULT 2500,
  "availabilityWeightBp" INTEGER NOT NULL DEFAULT 2000,
  "qualityWeightBp"      INTEGER NOT NULL DEFAULT 1500,
  "commercialWeightBp"   INTEGER NOT NULL DEFAULT 1000,
  "updatedById"          TEXT,
  "updatedAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldMatchingSetting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldMatchingSetting_weight_check" CHECK (
    "skillWeightBp" BETWEEN 0 AND 10000 AND "geographicWeightBp" BETWEEN 0 AND 10000
    AND "availabilityWeightBp" BETWEEN 0 AND 10000 AND "qualityWeightBp" BETWEEN 0 AND 10000
    AND "commercialWeightBp" BETWEEN 0 AND 10000
    AND "skillWeightBp" + "geographicWeightBp" + "availabilityWeightBp" + "qualityWeightBp" + "commercialWeightBp" = 10000
  )
);
INSERT INTO "public"."FieldMatchingSetting" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "public"."FieldSlaPolicy" (
  "id"                    TEXT NOT NULL,
  "name"                  TEXT NOT NULL,
  "serviceLevel"          TEXT,
  "partnerOrganisationId" TEXT,
  "serviceCategory"       TEXT,
  "country"               TEXT NOT NULL DEFAULT 'GB',
  "timeZone"              TEXT NOT NULL DEFAULT 'Europe/London',
  "workingDays"           TEXT[] NOT NULL DEFAULT ARRAY['mon', 'tue', 'wed', 'thu', 'fri']::TEXT[],
  "startTime"             TEXT NOT NULL DEFAULT '08:00',
  "endTime"               TEXT NOT NULL DEFAULT '18:00',
  "holidays"              TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "acknowledgeMinutes"    INTEGER NOT NULL DEFAULT 60,
  "acceptMinutes"         INTEGER NOT NULL DEFAULT 120,
  "arriveMinutes"         INTEGER NOT NULL DEFAULT 0,
  "restoreMinutes"        INTEGER NOT NULL DEFAULT 240,
  "resolveMinutes"        INTEGER NOT NULL DEFAULT 480,
  "escalationMinutes"     INTEGER NOT NULL DEFAULT 30,
  "active"                BOOLEAN NOT NULL DEFAULT true,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldSlaPolicy_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldSlaPolicy_partnerOrganisationId_fkey" FOREIGN KEY ("partnerOrganisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldSlaPolicy_name_check" CHECK (btrim("name") <> ''),
  CONSTRAINT "FieldSlaPolicy_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
  CONSTRAINT "FieldSlaPolicy_timezone_check" CHECK ("timeZone" = 'Europe/London'),
  CONSTRAINT "FieldSlaPolicy_days_check" CHECK (cardinality("workingDays") > 0 AND "workingDays" <@ ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']::TEXT[]),
  CONSTRAINT "FieldSlaPolicy_hours_check" CHECK ("startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "endTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "startTime" < "endTime"),
  CONSTRAINT "FieldSlaPolicy_minutes_check" CHECK (
    "acknowledgeMinutes" BETWEEN 0 AND 525600 AND "acceptMinutes" BETWEEN 0 AND 525600
    AND "arriveMinutes" BETWEEN 0 AND 525600 AND "restoreMinutes" BETWEEN 0 AND 525600
    AND "resolveMinutes" BETWEEN 0 AND 525600 AND "escalationMinutes" BETWEEN 0 AND 10080
  )
);
CREATE INDEX IF NOT EXISTS "FieldSlaPolicy_active_serviceLevel_idx" ON "public"."FieldSlaPolicy" ("active", "serviceLevel");
CREATE INDEX IF NOT EXISTS "FieldSlaPolicy_partnerOrganisationId_idx" ON "public"."FieldSlaPolicy" ("partnerOrganisationId");

CREATE TABLE IF NOT EXISTS "public"."FieldJobSla" (
  "id"                 TEXT NOT NULL,
  "jobId"              TEXT NOT NULL,
  "policyId"           TEXT,
  "policyName"         TEXT NOT NULL,
  "timeZone"           TEXT NOT NULL,
  "workingDays"        TEXT[] NOT NULL,
  "startTime"          TEXT NOT NULL,
  "endTime"            TEXT NOT NULL,
  "holidays"           TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "acknowledgeMinutes" INTEGER NOT NULL,
  "acceptMinutes"      INTEGER NOT NULL,
  "arriveMinutes"      INTEGER NOT NULL,
  "restoreMinutes"     INTEGER NOT NULL,
  "resolveMinutes"     INTEGER NOT NULL,
  "escalationMinutes"  INTEGER NOT NULL,
  "acknowledgeDueAt"   TIMESTAMP(3) NOT NULL,
  "acceptDueAt"        TIMESTAMP(3) NOT NULL,
  "arriveDueAt"        TIMESTAMP(3) NOT NULL,
  "restoreDueAt"       TIMESTAMP(3) NOT NULL,
  "resolveDueAt"       TIMESTAMP(3) NOT NULL,
  "pausedAt"           TIMESTAMP(3),
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobSla_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobSla_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobSla_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "public"."FieldSlaPolicy" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobSla_timezone_check" CHECK ("timeZone" = 'Europe/London'),
  CONSTRAINT "FieldJobSla_days_check" CHECK (cardinality("workingDays") > 0 AND "workingDays" <@ ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']::TEXT[])
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobSla_jobId_key" ON "public"."FieldJobSla" ("jobId");
CREATE INDEX IF NOT EXISTS "FieldJobSla_jobId_idx" ON "public"."FieldJobSla" ("jobId");

CREATE OR REPLACE FUNCTION "public"."field_job_sla_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An SLA snapshot cannot be deleted.';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."jobId" IS DISTINCT FROM OLD."jobId" THEN
    RAISE EXCEPTION 'An SLA snapshot stays attached to its job.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobSla_guard" ON "public"."FieldJobSla";
CREATE TRIGGER "FieldJobSla_guard" BEFORE UPDATE OR DELETE ON "public"."FieldJobSla"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_sla_guard"();

DO $$
DECLARE
  tbl TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['FieldMatchingSetting', 'FieldSlaPolicy', 'FieldJobSla'] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
  REVOKE ALL ON FUNCTION "public"."field_job_sla_guard"() FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."field_job_sla_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
