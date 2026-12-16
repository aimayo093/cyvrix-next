-- Field Services Phase 1: engineer recruitment and review (docs/field-services).
--
-- Additive only: one new role value and seven new tables. Server-only like the
-- procurement tables: RLS on, no policies, API roles revoked. Nothing here is
-- reachable until FIELD_SERVICES_ENABLED is switched on.

-- Engineers sign in through the site's existing accounts. The value is not used
-- in this migration, so adding it inside the transaction is safe.
ALTER TYPE "public"."UserRole" ADD VALUE IF NOT EXISTS 'ENGINEER';

-- The skills engineers choose from. Administrators add and retire entries; an
-- entry in use is retired, never deleted.
CREATE TABLE IF NOT EXISTS "public"."SkillCatalogueItem" (
  "id"        TEXT NOT NULL,
  "key"       TEXT NOT NULL,
  "name"      TEXT NOT NULL,
  "category"  TEXT NOT NULL,
  "active"    BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SkillCatalogueItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SkillCatalogueItem_key_check" CHECK ("key" ~ '^[a-z0-9_]{2,60}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "SkillCatalogueItem_key_key" ON "public"."SkillCatalogueItem" ("key");

CREATE TABLE IF NOT EXISTS "public"."EngineerProfile" (
  "id"                     TEXT NOT NULL,
  "userId"                 TEXT NOT NULL,
  "status"                 TEXT NOT NULL DEFAULT 'email_pending',
  "statusChangedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submittedAt"            TIMESTAMP(3),
  "phone"                  TEXT NOT NULL,
  "country"                TEXT NOT NULL DEFAULT 'GB',
  -- Professional
  "professionalTitle"      TEXT,
  "yearsExperience"        INTEGER,
  "summary"                TEXT,
  -- Where they work from. The outward half of a postcode only (SA11), never a
  -- full address: enough to match work, not enough to find a home.
  "town"                   TEXT,
  "postcodeDistrict"       TEXT,
  "travelRadiusMiles"      INTEGER,
  "ownTransport"           BOOLEAN NOT NULL DEFAULT false,
  "overnightTravel"        BOOLEAN NOT NULL DEFAULT false,
  -- { days: ["mon", ...], from: "08:00", to: "18:00", nights: bool, emergency: bool }
  "availability"           JSONB NOT NULL DEFAULT '{}',
  -- What the engineer would prefer and expects. Inputs to a conversation only.
  "engagementPreference"   TEXT,
  "expectedHourlyPence"    INTEGER,
  "expectedDailyPence"     INTEGER,
  "vatRegistered"          BOOLEAN NOT NULL DEFAULT false,
  "businessName"           TEXT,
  "companyNumber"          TEXT,
  -- CYVRIX's own recorded assessment, never copied from the preference above.
  "engagementClass"        TEXT,
  "engagementClassNote"    TEXT,
  "engagementClassById"    TEXT,
  "engagementClassAt"      TIMESTAMP(3),
  -- Consent and invitations
  "privacyAcceptedAt"      TIMESTAMP(3) NOT NULL,
  "privacyVersionHash"     TEXT NOT NULL,
  "remindersOff"           BOOLEAN NOT NULL DEFAULT false,
  -- Only what the browser actually reported. A link click is neither of these.
  "appInstalledAt"         TIMESTAMP(3),
  "appStandaloneSeenAt"    TIMESTAMP(3),
  "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerProfile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerProfile_status_check" CHECK ("status" IN ('email_pending', 'draft', 'submitted', 'under_review',
    'info_requested', 'assessment_required', 'conditionally_approved', 'approved', 'suspended', 'rejected', 'archived')),
  CONSTRAINT "EngineerProfile_years_check" CHECK ("yearsExperience" IS NULL OR "yearsExperience" BETWEEN 0 AND 60),
  CONSTRAINT "EngineerProfile_radius_check" CHECK ("travelRadiusMiles" IS NULL OR "travelRadiusMiles" BETWEEN 1 AND 500),
  CONSTRAINT "EngineerProfile_district_check" CHECK ("postcodeDistrict" IS NULL OR "postcodeDistrict" ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?$'),
  CONSTRAINT "EngineerProfile_rates_check" CHECK (("expectedHourlyPence" IS NULL OR "expectedHourlyPence" > 0) AND ("expectedDailyPence" IS NULL OR "expectedDailyPence" > 0)),
  CONSTRAINT "EngineerProfile_preference_check" CHECK ("engagementPreference" IS NULL OR "engagementPreference" IN ('limited_company', 'sole_trader', 'employed', 'agency', 'unsure')),
  CONSTRAINT "EngineerProfile_class_check" CHECK ("engagementClass" IS NULL OR "engagementClass" IN ('independent_contractor', 'subcontract_company', 'agency_worker', 'employee')),
  -- A classification always says who decided it, when and why.
  CONSTRAINT "EngineerProfile_class_recorded" CHECK ("engagementClass" IS NULL OR ("engagementClassNote" IS NOT NULL AND "engagementClassById" IS NOT NULL AND "engagementClassAt" IS NOT NULL)),
  -- The database's own backstop: nobody is approved without a classification.
  CONSTRAINT "EngineerProfile_approved_classified" CHECK ("status" <> 'approved' OR "engagementClass" IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerProfile_userId_key" ON "public"."EngineerProfile" ("userId");
CREATE INDEX IF NOT EXISTS "EngineerProfile_status_statusChangedAt_idx" ON "public"."EngineerProfile" ("status", "statusChangedAt");

CREATE TABLE IF NOT EXISTS "public"."EngineerSkill" (
  "id"           TEXT NOT NULL,
  "profileId"    TEXT NOT NULL,
  "skillId"      TEXT NOT NULL,
  "level"        TEXT NOT NULL,
  -- Self-declared until a person at CYVRIX verifies it.
  "verifiedAt"   TIMESTAMP(3),
  "verifiedById" TEXT,
  "verifiedHow"  TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerSkill_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerSkill_level_check" CHECK ("level" IN ('working', 'experienced', 'expert')),
  CONSTRAINT "EngineerSkill_verified_check" CHECK ("verifiedAt" IS NULL OR ("verifiedById" IS NOT NULL AND "verifiedHow" IS NOT NULL)),
  CONSTRAINT "EngineerSkill_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerSkill_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "public"."SkillCatalogueItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerSkill_profileId_skillId_key" ON "public"."EngineerSkill" ("profileId", "skillId");
CREATE INDEX IF NOT EXISTS "EngineerSkill_skillId_idx" ON "public"."EngineerSkill" ("skillId");

CREATE TABLE IF NOT EXISTS "public"."EngineerDocument" (
  "id"           TEXT NOT NULL,
  "profileId"    TEXT NOT NULL,
  "kind"         TEXT NOT NULL,
  "filename"     TEXT NOT NULL,
  "storagePath"  TEXT NOT NULL,
  "sha256"       TEXT NOT NULL,
  "sizeBytes"    INTEGER NOT NULL,
  "scan"         JSONB NOT NULL DEFAULT '{}',
  "status"       TEXT NOT NULL DEFAULT 'uploaded',
  "expiresOn"    DATE,
  "reviewedAt"   TIMESTAMP(3),
  "reviewedById" TEXT,
  "reviewNote"   TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerDocument_kind_check" CHECK ("kind" IN ('cv', 'certificate', 'insurance', 'qualification')),
  CONSTRAINT "EngineerDocument_status_check" CHECK ("status" IN ('uploaded', 'accepted', 'rejected')),
  CONSTRAINT "EngineerDocument_reviewed_check" CHECK ("status" = 'uploaded' OR ("reviewedAt" IS NOT NULL AND "reviewedById" IS NOT NULL)),
  CONSTRAINT "EngineerDocument_file_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$' AND "sizeBytes" BETWEEN 1 AND 5242880),
  CONSTRAINT "EngineerDocument_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerDocument_storagePath_key" ON "public"."EngineerDocument" ("storagePath");
CREATE INDEX IF NOT EXISTS "EngineerDocument_profileId_idx" ON "public"."EngineerDocument" ("profileId");

CREATE TABLE IF NOT EXISTS "public"."EngineerCertification" (
  "id"           TEXT NOT NULL,
  "profileId"    TEXT NOT NULL,
  "name"         TEXT NOT NULL,
  "issuer"       TEXT NOT NULL,
  "reference"    TEXT,
  "issuedOn"     DATE,
  "expiresOn"    DATE,
  -- declared | verified | not_verified. An uploaded file never makes it verified.
  "status"       TEXT NOT NULL DEFAULT 'declared',
  "checkedAt"    TIMESTAMP(3),
  "checkedById"  TEXT,
  "checkedHow"   TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerCertification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerCertification_status_check" CHECK ("status" IN ('declared', 'verified', 'not_verified')),
  CONSTRAINT "EngineerCertification_checked_check" CHECK ("status" = 'declared' OR ("checkedAt" IS NOT NULL AND "checkedById" IS NOT NULL AND "checkedHow" IS NOT NULL)),
  CONSTRAINT "EngineerCertification_dates_check" CHECK ("issuedOn" IS NULL OR "expiresOn" IS NULL OR "expiresOn" >= "issuedOn"),
  CONSTRAINT "EngineerCertification_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EngineerCertification_profileId_idx" ON "public"."EngineerCertification" ("profileId");

-- Every status an application has had. Never edited (trigger below).
CREATE TABLE IF NOT EXISTS "public"."EngineerStatusHistory" (
  "id"           TEXT NOT NULL,
  "profileId"    TEXT NOT NULL,
  "fromStatus"   TEXT,
  "toStatus"     TEXT NOT NULL,
  -- Shown to the engineer.
  "reason"       TEXT,
  -- Staff only.
  "internalNote" TEXT,
  "actorId"      TEXT,
  "actorKind"    TEXT NOT NULL,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerStatusHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerStatusHistory_actor_check" CHECK ("actorKind" IN ('engineer', 'staff', 'system')),
  CONSTRAINT "EngineerStatusHistory_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EngineerStatusHistory_profileId_createdAt_idx" ON "public"."EngineerStatusHistory" ("profileId", "createdAt");

-- Emails owed, written in the same transaction as the event that owes them, so
-- a mail outage never loses a registration and a retry never sends twice.
CREATE TABLE IF NOT EXISTS "public"."OutboxEmail" (
  "id"        TEXT NOT NULL,
  -- One email per key, ever: "welcome:<user>", "status:<history row>".
  "dedupeKey" TEXT NOT NULL,
  "kind"      TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  -- References only. Never a token, address or message body.
  "payload"   JSONB NOT NULL DEFAULT '{}',
  "status"    TEXT NOT NULL DEFAULT 'pending',
  "attempts"  INTEGER NOT NULL DEFAULT 0,
  "dueAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt"  TIMESTAMP(3),
  "sentAt"    TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OutboxEmail_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OutboxEmail_status_check" CHECK ("status" IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  CONSTRAINT "OutboxEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "OutboxEmail_dedupeKey_key" ON "public"."OutboxEmail" ("dedupeKey");
CREATE INDEX IF NOT EXISTS "OutboxEmail_status_dueAt_idx" ON "public"."OutboxEmail" ("status", "dueAt");
CREATE INDEX IF NOT EXISTS "OutboxEmail_userId_idx" ON "public"."OutboxEmail" ("userId");

-- History is written once. Rows go only when the whole account is deleted: that
-- cascade runs inside the foreign key's own trigger, so the depth is above one.
CREATE OR REPLACE FUNCTION "public"."engineer_history_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_catalog.pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Engineer status history cannot be changed.';
END
$$;
DROP TRIGGER IF EXISTS "EngineerStatusHistory_guard" ON "public"."EngineerStatusHistory";
CREATE TRIGGER "EngineerStatusHistory_guard" BEFORE UPDATE OR DELETE ON "public"."EngineerStatusHistory"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_history_guard"();

-- A review applies to the exact file that was reviewed.
CREATE OR REPLACE FUNCTION "public"."engineer_document_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."profileId" IS DISTINCT FROM OLD."profileId" OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."storagePath" IS DISTINCT FROM OLD."storagePath" OR NEW."sha256" IS DISTINCT FROM OLD."sha256"
     OR NEW."sizeBytes" IS DISTINCT FROM OLD."sizeBytes" OR NEW."filename" IS DISTINCT FROM OLD."filename"
     OR NEW."scan" IS DISTINCT FROM OLD."scan" THEN
    RAISE EXCEPTION 'A stored engineer document cannot be changed. Upload a new one.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "EngineerDocument_guard" ON "public"."EngineerDocument";
CREATE TRIGGER "EngineerDocument_guard" BEFORE UPDATE ON "public"."EngineerDocument"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_document_guard"();

-- Server only.
DO $$
DECLARE
  tbl TEXT;
  fn TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['SkillCatalogueItem', 'EngineerProfile', 'EngineerSkill', 'EngineerDocument',
    'EngineerCertification', 'EngineerStatusHistory', 'OutboxEmail'] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['engineer_history_guard', 'engineer_document_guard'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM PUBLIC', fn);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM %I', fn, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;

-- Private bucket, as company-documents: no storage policies, so only the server
-- can read or write it; people get five-minute signed links.
INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit")
VALUES ('engineer-documents', 'engineer-documents', false, 5242880)
ON CONFLICT ("id") DO UPDATE SET "public" = false, "file_size_limit" = EXCLUDED."file_size_limit";

-- A starting catalogue. Administrators change it in the admin, not here.
INSERT INTO "public"."SkillCatalogueItem" ("id", "key", "name", "category") VALUES
  (gen_random_uuid()::text, 'desktop_laptop_support', 'Desktop and laptop support', 'End-user computing'),
  (gen_random_uuid()::text, 'hardware_break_fix', 'Hardware break-fix', 'End-user computing'),
  (gen_random_uuid()::text, 'printer_support', 'Printer support', 'End-user computing'),
  (gen_random_uuid()::text, 'os_troubleshooting', 'Operating system troubleshooting', 'End-user computing'),
  (gen_random_uuid()::text, 'device_rollout', 'Device rollouts and IMAC', 'End-user computing'),
  (gen_random_uuid()::text, 'smart_hands', 'Smart hands and remote hands', 'Data centre'),
  (gen_random_uuid()::text, 'rack_and_stack', 'Rack and stack', 'Data centre'),
  (gen_random_uuid()::text, 'server_installation', 'Server and storage installation', 'Data centre'),
  (gen_random_uuid()::text, 'decommissioning', 'Decommissioning and asset verification', 'Data centre'),
  (gen_random_uuid()::text, 'switch_router_installation', 'Switch and router installation', 'Networking'),
  (gen_random_uuid()::text, 'wireless_installation', 'Wireless access points', 'Networking'),
  (gen_random_uuid()::text, 'firewall_installation', 'Firewall installation', 'Networking'),
  (gen_random_uuid()::text, 'network_troubleshooting', 'Network troubleshooting', 'Networking'),
  (gen_random_uuid()::text, 'sd_wan', 'SD-WAN deployment', 'Networking'),
  (gen_random_uuid()::text, 'copper_cabling', 'Structured cabling: copper', 'Infrastructure'),
  (gen_random_uuid()::text, 'fibre_cabling', 'Structured cabling: fibre', 'Infrastructure'),
  (gen_random_uuid()::text, 'site_surveys', 'Site surveys', 'Infrastructure'),
  (gen_random_uuid()::text, 'office_moves', 'Office moves', 'Infrastructure'),
  (gen_random_uuid()::text, 'voip', 'VoIP and telephony', 'Infrastructure'),
  (gen_random_uuid()::text, 'microsoft_365', 'Microsoft 365 administration', 'Specialist'),
  (gen_random_uuid()::text, 'server_administration', 'Server administration', 'Specialist'),
  (gen_random_uuid()::text, 'cloud_engineering', 'Cloud engineering', 'Specialist'),
  (gen_random_uuid()::text, 'cybersecurity', 'Cybersecurity engineering', 'Specialist')
ON CONFLICT ("key") DO NOTHING;
