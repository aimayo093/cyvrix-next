-- Field Services phases 3 and 4: partner portal, service catalogue, rate cards
-- and commercial snapshots (docs/field-services).
--
-- Additive only: new tables, no change to an existing table. Server-only like
-- the rest of field services: RLS on, no policies, API roles revoked.

-- ── Partner portal ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."PartnerApplication" (
  "id"                          TEXT NOT NULL,
  "organisationName"            TEXT NOT NULL,
  "registrationNumber"          TEXT,
  "registeredAddress"           TEXT NOT NULL,
  "country"                     TEXT NOT NULL DEFAULT 'GB',
  "website"                     TEXT,
  "businessContactName"         TEXT NOT NULL,
  "businessContactEmail"        TEXT NOT NULL,
  "businessContactPhone"        TEXT,
  "financeContactName"          TEXT,
  "financeContactEmail"         TEXT,
  "serviceDeliveryContactName"  TEXT,
  "serviceDeliveryContactEmail" TEXT,
  "serviceCategories"           TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "expectedJobVolume"           TEXT,
  "geographicRequirements"      TEXT,
  "requiredServiceLevels"       TEXT,
  "purchaseOrderRequired"       BOOLEAN NOT NULL DEFAULT false,
  "billingPreferences"          TEXT,
  "commercialRequirements"      TEXT,
  "insuranceCompliance"         TEXT,
  "status"                      TEXT NOT NULL DEFAULT 'submitted',
  "reviewNote"                  TEXT,
  "reviewedById"                TEXT,
  "reviewedAt"                  TIMESTAMP(3),
  "organisationId"              TEXT,
  "createdUserId"               TEXT,
  "createdAt"                   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"                   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerApplication_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerApplication_status_check" CHECK ("status" IN ('submitted', 'under_review', 'info_requested', 'approved', 'rejected', 'archived')),
  CONSTRAINT "PartnerApplication_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
  CONSTRAINT "PartnerApplication_reviewed_check" CHECK ("status" NOT IN ('approved', 'rejected') OR ("reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "PartnerApplication_status_createdAt_idx" ON "public"."PartnerApplication" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "PartnerApplication_businessContactEmail_idx" ON "public"."PartnerApplication" ("businessContactEmail");

CREATE TABLE IF NOT EXISTS "public"."PartnerOrganisation" (
  "id"                         TEXT NOT NULL,
  "name"                       TEXT NOT NULL,
  "registrationNumber"         TEXT,
  "registeredAddress"          TEXT NOT NULL,
  "country"                    TEXT NOT NULL DEFAULT 'GB',
  "website"                    TEXT,
  "status"                     TEXT NOT NULL DEFAULT 'active',
  "whiteLabelBrandName"        TEXT,
  "whiteLabelReportTemplate"   TEXT,
  "whiteLabelContactRules"     TEXT,
  "whiteLabelOnSiteId"         TEXT,
  "whiteLabelEscalation"       TEXT,
  "whiteLabelConfidentiality"  TEXT,
  "createdAt"                  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"                  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerOrganisation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerOrganisation_status_check" CHECK ("status" IN ('active', 'suspended', 'closed')),
  CONSTRAINT "PartnerOrganisation_country_check" CHECK ("country" ~ '^[A-Z]{2}$')
);
CREATE INDEX IF NOT EXISTS "PartnerOrganisation_status_idx" ON "public"."PartnerOrganisation" ("status");

ALTER TABLE "public"."PartnerApplication"
  ADD CONSTRAINT "PartnerApplication_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "public"."PartnerMembership" (
  "id"             TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "userId"         TEXT NOT NULL,
  "role"           TEXT NOT NULL DEFAULT 'dispatch_requester',
  "status"         TEXT NOT NULL DEFAULT 'active',
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerMembership_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerMembership_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PartnerMembership_role_check" CHECK ("role" IN ('org_admin', 'dispatch_requester', 'technical_contact', 'finance_user', 'reporting_user')),
  CONSTRAINT "PartnerMembership_status_check" CHECK ("status" IN ('active', 'suspended'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "PartnerMembership_organisationId_userId_key" ON "public"."PartnerMembership" ("organisationId", "userId");
CREATE INDEX IF NOT EXISTS "PartnerMembership_userId_status_idx" ON "public"."PartnerMembership" ("userId", "status");

CREATE TABLE IF NOT EXISTS "public"."PartnerSite" (
  "id"                 TEXT NOT NULL,
  "organisationId"     TEXT NOT NULL,
  "name"               TEXT NOT NULL,
  "address"            TEXT NOT NULL,
  "town"               TEXT NOT NULL,
  "postcode"           TEXT NOT NULL,
  "country"            TEXT NOT NULL DEFAULT 'GB',
  "contactName"        TEXT,
  "contactPhone"       TEXT,
  "accessInstructions" TEXT,
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerSite_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerSite_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerSite_country_check" CHECK ("country" ~ '^[A-Z]{2}$')
);
CREATE INDEX IF NOT EXISTS "PartnerSite_organisationId_idx" ON "public"."PartnerSite" ("organisationId");

-- ── Service catalogue ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."ServiceCatalogueItem" (
  "id"                      TEXT NOT NULL,
  "key"                     TEXT NOT NULL,
  "name"                    TEXT NOT NULL,
  "category"                TEXT NOT NULL,
  "description"             TEXT,
  "minExperienceYears"      INTEGER,
  "requiredCertifications"  TEXT,
  "requiredTools"           TEXT,
  "insuranceRequirements"   TEXT,
  "securityRequirements"    TEXT,
  "standardDurationMinutes" INTEGER,
  "slaRequirements"         TEXT,
  "pricingNotes"            TEXT,
  "reportingRequirements"   TEXT,
  "evidenceRequirements"    TEXT,
  "regionalAvailability"    TEXT,
  "active"                  BOOLEAN NOT NULL DEFAULT true,
  "createdAt"               TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"               TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ServiceCatalogueItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ServiceCatalogueItem_key_check" CHECK ("key" ~ '^[a-z0-9_]{2,60}$'),
  CONSTRAINT "ServiceCatalogueItem_experience_check" CHECK ("minExperienceYears" IS NULL OR "minExperienceYears" BETWEEN 0 AND 60),
  CONSTRAINT "ServiceCatalogueItem_duration_check" CHECK ("standardDurationMinutes" IS NULL OR "standardDurationMinutes" BETWEEN 15 AND 1440)
);
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceCatalogueItem_key_key" ON "public"."ServiceCatalogueItem" ("key");
CREATE INDEX IF NOT EXISTS "ServiceCatalogueItem_category_active_idx" ON "public"."ServiceCatalogueItem" ("category", "active");

CREATE TABLE IF NOT EXISTS "public"."ServiceCatalogueSkill" (
  "serviceId" TEXT NOT NULL,
  "skillId"   TEXT NOT NULL,
  CONSTRAINT "ServiceCatalogueSkill_pkey" PRIMARY KEY ("serviceId", "skillId"),
  CONSTRAINT "ServiceCatalogueSkill_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "public"."ServiceCatalogueItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ServiceCatalogueSkill_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "public"."SkillCatalogueItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ServiceCatalogueSkill_skillId_idx" ON "public"."ServiceCatalogueSkill" ("skillId");

CREATE TABLE IF NOT EXISTS "public"."PartnerWorkOrder" (
  "id"                     TEXT NOT NULL,
  "number"                 SERIAL NOT NULL,
  "organisationId"         TEXT NOT NULL,
  "siteId"                 TEXT,
  "createdById"            TEXT NOT NULL,
  "createdByName"          TEXT NOT NULL,
  "title"                  TEXT NOT NULL,
  "description"            TEXT NOT NULL,
  "externalReference"      TEXT,
  "endCustomerReference"   TEXT,
  "serviceId"              TEXT,
  "requirements"           TEXT,
  "requiredCertifications" TEXT,
  "requiredTools"          TEXT,
  "equipmentDetails"       TEXT,
  "requestedStart"         TIMESTAMP(3),
  "durationMinutes"        INTEGER,
  "priority"               TEXT NOT NULL DEFAULT 'standard',
  "serviceLevel"           TEXT,
  "purchaseOrderReference" TEXT,
  "status"                 TEXT NOT NULL DEFAULT 'submitted',
  "cancelledReason"        TEXT,
  "jobId"                  TEXT,
  "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerWorkOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerWorkOrder_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerWorkOrder_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "public"."PartnerSite" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PartnerWorkOrder_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "public"."ServiceCatalogueItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PartnerWorkOrder_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PartnerWorkOrder_priority_check" CHECK ("priority" IN ('standard', 'urgent', 'emergency')),
  CONSTRAINT "PartnerWorkOrder_duration_check" CHECK ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 15 AND 1440),
  CONSTRAINT "PartnerWorkOrder_status_check" CHECK ("status" IN (
    'draft', 'submitted', 'awaiting_quotation', 'quoted', 'awaiting_customer_approval', 'approved',
    'awaiting_dispatch', 'engineer_matching', 'offered', 'accepted', 'scheduled', 'en_route', 'on_site',
    'in_progress', 'on_hold', 'escalated', 'work_completed', 'report_submitted', 'quality_review',
    'rework_required', 'customer_acceptance_pending', 'closed', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "PartnerWorkOrder_number_key" ON "public"."PartnerWorkOrder" ("number");
CREATE UNIQUE INDEX IF NOT EXISTS "PartnerWorkOrder_jobId_key" ON "public"."PartnerWorkOrder" ("jobId");
CREATE INDEX IF NOT EXISTS "PartnerWorkOrder_organisationId_createdAt_idx" ON "public"."PartnerWorkOrder" ("organisationId", "createdAt");
CREATE INDEX IF NOT EXISTS "PartnerWorkOrder_status_createdAt_idx" ON "public"."PartnerWorkOrder" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "public"."PartnerWorkOrderEvent" (
  "id"          TEXT NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "kind"        TEXT NOT NULL,
  "fromStatus"  TEXT,
  "toStatus"    TEXT NOT NULL,
  "note"        TEXT,
  "actorId"     TEXT,
  "actorKind"   TEXT NOT NULL,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerWorkOrderEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerWorkOrderEvent_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "public"."PartnerWorkOrder" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PartnerWorkOrderEvent_actor_check" CHECK ("actorKind" IN ('partner', 'staff', 'system'))
);
CREATE INDEX IF NOT EXISTS "PartnerWorkOrderEvent_workOrderId_createdAt_idx" ON "public"."PartnerWorkOrderEvent" ("workOrderId", "createdAt");

CREATE TABLE IF NOT EXISTS "public"."WorkOrderQuotation" (
  "id"            TEXT NOT NULL,
  "workOrderId"   TEXT NOT NULL,
  "version"       INTEGER NOT NULL,
  "status"        TEXT NOT NULL DEFAULT 'draft',
  "currency"      TEXT NOT NULL DEFAULT 'GBP',
  "netPence"      INTEGER NOT NULL,
  "vatRateBp"     INTEGER NOT NULL DEFAULT 2000,
  "vatPence"      INTEGER NOT NULL,
  "totalPence"    INTEGER NOT NULL,
  "notes"         TEXT,
  "validUntil"    DATE,
  "createdById"   TEXT NOT NULL,
  "sentAt"        TIMESTAMP(3),
  "respondedById" TEXT,
  "respondedAt"   TIMESTAMP(3),
  "responseNote"  TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkOrderQuotation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkOrderQuotation_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "public"."PartnerWorkOrder" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "WorkOrderQuotation_status_check" CHECK ("status" IN ('draft', 'sent', 'accepted', 'declined', 'expired', 'withdrawn')),
  CONSTRAINT "WorkOrderQuotation_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "WorkOrderQuotation_amount_check" CHECK ("netPence" >= 0 AND "totalPence" = "netPence" + "vatPence"),
  CONSTRAINT "WorkOrderQuotation_vat_check" CHECK ("vatRateBp" IN (0, 2000) AND "vatPence" = ("netPence"::BIGINT * "vatRateBp" + 5000) / 10000),
  CONSTRAINT "WorkOrderQuotation_version_check" CHECK ("version" > 0),
  CONSTRAINT "WorkOrderQuotation_sent_check" CHECK ("status" = 'draft' OR "sentAt" IS NOT NULL),
  CONSTRAINT "WorkOrderQuotation_responded_check" CHECK ("status" NOT IN ('accepted', 'declined') OR ("respondedById" IS NOT NULL AND "respondedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "WorkOrderQuotation_workOrderId_version_key" ON "public"."WorkOrderQuotation" ("workOrderId", "version");
CREATE INDEX IF NOT EXISTS "WorkOrderQuotation_workOrderId_createdAt_idx" ON "public"."WorkOrderQuotation" ("workOrderId", "createdAt");

CREATE TABLE IF NOT EXISTS "public"."WorkOrderQuotationItem" (
  "id"          TEXT NOT NULL,
  "quotationId" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "quantity"    INTEGER NOT NULL DEFAULT 1,
  "unitPence"   INTEGER NOT NULL,
  "totalPence"  INTEGER NOT NULL,
  CONSTRAINT "WorkOrderQuotationItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkOrderQuotationItem_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "public"."WorkOrderQuotation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkOrderQuotationItem_amount_check" CHECK ("quantity" BETWEEN 1 AND 10000 AND "unitPence" >= 0 AND "totalPence" = "quantity" * "unitPence")
);
CREATE INDEX IF NOT EXISTS "WorkOrderQuotationItem_quotationId_idx" ON "public"."WorkOrderQuotationItem" ("quotationId");

CREATE TABLE IF NOT EXISTS "public"."PartnerMessage" (
  "id"             TEXT NOT NULL,
  "organisationId" TEXT NOT NULL,
  "workOrderId"    TEXT,
  "fromPartner"    BOOLEAN NOT NULL,
  "authorId"       TEXT NOT NULL,
  "authorName"     TEXT NOT NULL,
  "body"           TEXT NOT NULL,
  "readAt"         TIMESTAMP(3),
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerMessage_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PartnerMessage_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "public"."PartnerWorkOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PartnerMessage_body_check" CHECK (btrim("body") <> '' AND length("body") <= 4000)
);
CREATE INDEX IF NOT EXISTS "PartnerMessage_organisationId_createdAt_idx" ON "public"."PartnerMessage" ("organisationId", "createdAt");
CREATE INDEX IF NOT EXISTS "PartnerMessage_workOrderId_createdAt_idx" ON "public"."PartnerMessage" ("workOrderId", "createdAt");

-- ── Rate cards and commercial snapshots ────────────────────────────────────

CREATE TABLE IF NOT EXISTS "public"."RateCard" (
  "id"        TEXT NOT NULL,
  "side"      TEXT NOT NULL,
  "name"      TEXT NOT NULL,
  "notes"     TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RateCard_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RateCard_side_check" CHECK ("side" IN ('customer', 'engineer')),
  CONSTRAINT "RateCard_name_check" CHECK (btrim("name") <> '')
);
CREATE INDEX IF NOT EXISTS "RateCard_side_idx" ON "public"."RateCard" ("side");

CREATE TABLE IF NOT EXISTS "public"."RateCardVersion" (
  "id"                     TEXT NOT NULL,
  "rateCardId"             TEXT NOT NULL,
  "version"                INTEGER NOT NULL DEFAULT 1,
  "status"                 TEXT NOT NULL DEFAULT 'draft',
  "currency"               TEXT NOT NULL DEFAULT 'GBP',
  "country"                TEXT NOT NULL DEFAULT 'GB',
  "region"                 TEXT,
  "partnerOrganisationId"  TEXT,
  "contractRef"            TEXT,
  "serviceId"              TEXT,
  "serviceCategory"        TEXT,
  "skillLevel"             TEXT,
  "engagementClass"        TEXT,
  "urgency"                TEXT,
  "serviceLevel"           TEXT,
  "contractDurationMonths" INTEGER,
  "effectiveFrom"          DATE NOT NULL,
  "effectiveTo"            DATE,
  "notes"                  TEXT,
  "createdById"            TEXT NOT NULL,
  "approvedById"           TEXT,
  "approvedAt"             TIMESTAMP(3),
  "activatedAt"            TIMESTAMP(3),
  "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RateCardVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RateCardVersion_rateCardId_fkey" FOREIGN KEY ("rateCardId") REFERENCES "public"."RateCard" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RateCardVersion_partnerOrganisationId_fkey" FOREIGN KEY ("partnerOrganisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RateCardVersion_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "public"."ServiceCatalogueItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RateCardVersion_version_check" CHECK ("version" > 0),
  CONSTRAINT "RateCardVersion_status_check" CHECK ("status" IN ('draft', 'under_review', 'approved', 'active', 'expired', 'archived')),
  CONSTRAINT "RateCardVersion_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "RateCardVersion_country_check" CHECK ("country" ~ '^[A-Z]{2}$'),
  CONSTRAINT "RateCardVersion_dates_check" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom"),
  CONSTRAINT "RateCardVersion_duration_check" CHECK ("contractDurationMonths" IS NULL OR "contractDurationMonths" BETWEEN 1 AND 120),
  CONSTRAINT "RateCardVersion_approved_check" CHECK ("status" NOT IN ('approved', 'active', 'expired') OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL)),
  CONSTRAINT "RateCardVersion_active_check" CHECK ("status" <> 'active' OR "activatedAt" IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS "RateCardVersion_rateCardId_version_key" ON "public"."RateCardVersion" ("rateCardId", "version");
CREATE INDEX IF NOT EXISTS "RateCardVersion_status_effectiveFrom_idx" ON "public"."RateCardVersion" ("status", "effectiveFrom");
CREATE INDEX IF NOT EXISTS "RateCardVersion_partnerOrganisationId_idx" ON "public"."RateCardVersion" ("partnerOrganisationId");
CREATE INDEX IF NOT EXISTS "RateCardVersion_serviceId_idx" ON "public"."RateCardVersion" ("serviceId");

CREATE TABLE IF NOT EXISTS "public"."RateCardEntry" (
  "id"          TEXT NOT NULL,
  "versionId"   TEXT NOT NULL,
  "kind"        TEXT NOT NULL,
  "amountPence" INTEGER NOT NULL,
  "unit"        TEXT,
  CONSTRAINT "RateCardEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RateCardEntry_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "public"."RateCardVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RateCardEntry_kind_check" CHECK ("kind" IN (
    'hourly', 'daily', 'half_day', 'fixed', 'min_callout', 'emergency_callout', 'evening', 'night',
    'weekend', 'public_holiday', 'overtime', 'travel_time', 'mileage', 'accommodation', 'materials',
    'cancellation', 'no_access', 'repeat_visit')),
  CONSTRAINT "RateCardEntry_amount_check" CHECK ("amountPence" >= 0 AND "amountPence" <= 1000000000)
);
CREATE UNIQUE INDEX IF NOT EXISTS "RateCardEntry_versionId_kind_key" ON "public"."RateCardEntry" ("versionId", "kind");
CREATE INDEX IF NOT EXISTS "RateCardEntry_versionId_idx" ON "public"."RateCardEntry" ("versionId");

CREATE TABLE IF NOT EXISTS "public"."FieldJobCommercial" (
  "id"                    TEXT NOT NULL,
  "jobId"                 TEXT NOT NULL,
  "partnerOrganisationId" TEXT,
  "serviceId"             TEXT,
  "currency"              TEXT NOT NULL DEFAULT 'GBP',
  "customerChargePence"   INTEGER NOT NULL,
  "vatRateBp"             INTEGER NOT NULL DEFAULT 2000,
  "otherDirectCostPence"  INTEGER NOT NULL DEFAULT 0,
  "customerRateVersionId" TEXT,
  "engineerRateVersionId" TEXT,
  "engineerPaySource"     TEXT,
  "exceptionReason"       TEXT,
  "approvedById"          TEXT,
  "createdById"           TEXT NOT NULL,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldJobCommercial_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldJobCommercial_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FieldJobCommercial_partnerOrganisationId_fkey" FOREIGN KEY ("partnerOrganisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobCommercial_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "public"."ServiceCatalogueItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobCommercial_customerRateVersionId_fkey" FOREIGN KEY ("customerRateVersionId") REFERENCES "public"."RateCardVersion" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobCommercial_engineerRateVersionId_fkey" FOREIGN KEY ("engineerRateVersionId") REFERENCES "public"."RateCardVersion" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "FieldJobCommercial_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "FieldJobCommercial_amount_check" CHECK ("customerChargePence" >= 0 AND "customerChargePence" <= 1000000000 AND "otherDirectCostPence" >= 0 AND "otherDirectCostPence" <= 1000000000),
  CONSTRAINT "FieldJobCommercial_vat_check" CHECK ("vatRateBp" IN (0, 2000)),
  CONSTRAINT "FieldJobCommercial_source_check" CHECK ("engineerPaySource" IS NULL OR "engineerPaySource" IN ('rate_card', 'manual', 'override')),
  CONSTRAINT "FieldJobCommercial_exception_check" CHECK (("approvedById" IS NULL) = ("exceptionReason" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldJobCommercial_jobId_key" ON "public"."FieldJobCommercial" ("jobId");
CREATE INDEX IF NOT EXISTS "FieldJobCommercial_partnerOrganisationId_idx" ON "public"."FieldJobCommercial" ("partnerOrganisationId");
CREATE INDEX IF NOT EXISTS "FieldJobCommercial_serviceId_idx" ON "public"."FieldJobCommercial" ("serviceId");
CREATE INDEX IF NOT EXISTS "FieldJobCommercial_createdAt_idx" ON "public"."FieldJobCommercial" ("createdAt");

CREATE TABLE IF NOT EXISTS "public"."FieldCommercialSetting" (
  "id"                     TEXT NOT NULL DEFAULT 'default',
  "targetMarginBp"         INTEGER NOT NULL DEFAULT 3000,
  "minimumMarginBp"        INTEGER NOT NULL DEFAULT 1500,
  "approvalThresholdPence" INTEGER NOT NULL DEFAULT 100000,
  "updatedById"            TEXT,
  "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldCommercialSetting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldCommercialSetting_margin_check" CHECK ("targetMarginBp" BETWEEN -10000 AND 10000 AND "minimumMarginBp" BETWEEN -10000 AND 10000 AND "minimumMarginBp" <= "targetMarginBp"),
  CONSTRAINT "FieldCommercialSetting_threshold_check" CHECK ("approvalThresholdPence" >= 0)
);
INSERT INTO "public"."FieldCommercialSetting" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING;

-- ── Triggers ───────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION "public"."field_job_commercial_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  job_status TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A commercial snapshot cannot be deleted.';
  END IF;
  SELECT "status" INTO job_status FROM "public"."FieldJob" WHERE "id" = OLD."jobId";
  IF TG_OP = 'UPDATE' AND job_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'The commercial snapshot is fixed once the job leaves draft.';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."jobId" IS DISTINCT FROM OLD."jobId" OR NEW."createdById" IS DISTINCT FROM OLD."createdById" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt") THEN
    RAISE EXCEPTION 'A commercial snapshot stays attached to its job.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "FieldJobCommercial_guard" ON "public"."FieldJobCommercial";
CREATE TRIGGER "FieldJobCommercial_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."FieldJobCommercial"
  FOR EACH ROW EXECUTE FUNCTION "public"."field_job_commercial_guard"();

CREATE OR REPLACE FUNCTION "public"."partner_work_order_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A work order cannot be deleted. Cancel it instead.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "PartnerWorkOrder_guard" ON "public"."PartnerWorkOrder";
CREATE TRIGGER "PartnerWorkOrder_guard" BEFORE DELETE ON "public"."PartnerWorkOrder"
  FOR EACH ROW EXECUTE FUNCTION "public"."partner_work_order_guard"();

CREATE OR REPLACE FUNCTION "public"."partner_work_order_event_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Work order history cannot be changed.';
END
$$;
DROP TRIGGER IF EXISTS "PartnerWorkOrderEvent_guard" ON "public"."PartnerWorkOrderEvent";
CREATE TRIGGER "PartnerWorkOrderEvent_guard" BEFORE UPDATE OR DELETE ON "public"."PartnerWorkOrderEvent"
  FOR EACH ROW EXECUTE FUNCTION "public"."partner_work_order_event_guard"();

CREATE OR REPLACE FUNCTION "public"."work_order_quotation_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A quotation cannot be deleted. Withdraw it instead.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'draft' THEN
      RAISE EXCEPTION 'A quotation starts as a draft.';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."workOrderId" IS DISTINCT FROM OLD."workOrderId" OR NEW."version" IS DISTINCT FROM OLD."version"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'A quotation stays attached to its work order and version.';
  END IF;
  IF OLD."status" <> 'draft' AND ROW(NEW."currency", NEW."netPence", NEW."vatRateBp", NEW."vatPence", NEW."totalPence",
      NEW."notes", NEW."validUntil", NEW."sentAt")
     IS DISTINCT FROM ROW(OLD."currency", OLD."netPence", OLD."vatRateBp", OLD."vatPence", OLD."totalPence",
      OLD."notes", OLD."validUntil", OLD."sentAt") THEN
    RAISE EXCEPTION 'A quotation cannot be changed once it has left draft.';
  END IF;
  IF OLD."status" IN ('accepted', 'declined', 'withdrawn', 'expired') AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'That quotation has already been answered or ended.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "WorkOrderQuotation_guard" ON "public"."WorkOrderQuotation";
CREATE TRIGGER "WorkOrderQuotation_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."WorkOrderQuotation"
  FOR EACH ROW EXECUTE FUNCTION "public"."work_order_quotation_guard"();

CREATE OR REPLACE FUNCTION "public"."work_order_quotation_item_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  parent_id TEXT := CASE WHEN TG_OP = 'DELETE' THEN OLD."quotationId" ELSE NEW."quotationId" END;
  parent_status TEXT;
BEGIN
  SELECT "status" INTO parent_status FROM "public"."WorkOrderQuotation" WHERE "id" = parent_id;
  IF parent_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Quotation lines can only be changed while it is a draft.';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."quotationId" IS DISTINCT FROM OLD."quotationId" THEN
    RAISE EXCEPTION 'A quotation line stays on its quotation.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
DROP TRIGGER IF EXISTS "WorkOrderQuotationItem_guard" ON "public"."WorkOrderQuotationItem";
CREATE TRIGGER "WorkOrderQuotationItem_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."WorkOrderQuotationItem"
  FOR EACH ROW EXECUTE FUNCTION "public"."work_order_quotation_item_guard"();

CREATE OR REPLACE FUNCTION "public"."rate_card_version_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'draft' THEN
      RAISE EXCEPTION 'Only a draft rate card version can be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" <> 'draft' AND ROW(NEW."rateCardId", NEW."version", NEW."currency", NEW."country", NEW."region",
      NEW."partnerOrganisationId", NEW."contractRef", NEW."serviceId", NEW."serviceCategory", NEW."skillLevel",
      NEW."engagementClass", NEW."urgency", NEW."serviceLevel", NEW."contractDurationMonths",
      NEW."effectiveFrom", NEW."effectiveTo", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."rateCardId", OLD."version", OLD."currency", OLD."country", OLD."region",
      OLD."partnerOrganisationId", OLD."contractRef", OLD."serviceId", OLD."serviceCategory", OLD."skillLevel",
      OLD."engagementClass", OLD."urgency", OLD."serviceLevel", OLD."contractDurationMonths",
      OLD."effectiveFrom", OLD."effectiveTo", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'A rate card version cannot be changed once it has left draft.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "RateCardVersion_guard" ON "public"."RateCardVersion";
CREATE TRIGGER "RateCardVersion_guard" BEFORE UPDATE OR DELETE ON "public"."RateCardVersion"
  FOR EACH ROW EXECUTE FUNCTION "public"."rate_card_version_guard"();

CREATE OR REPLACE FUNCTION "public"."rate_card_entry_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  parent_id TEXT := CASE WHEN TG_OP = 'DELETE' THEN OLD."versionId" ELSE NEW."versionId" END;
  parent_status TEXT;
BEGIN
  SELECT "status" INTO parent_status FROM "public"."RateCardVersion" WHERE "id" = parent_id;
  IF parent_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Rates can only be changed while the rate card version is a draft.';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."versionId" IS DISTINCT FROM OLD."versionId" THEN
    RAISE EXCEPTION 'A rate stays on its rate card version.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
DROP TRIGGER IF EXISTS "RateCardEntry_guard" ON "public"."RateCardEntry";
CREATE TRIGGER "RateCardEntry_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."RateCardEntry"
  FOR EACH ROW EXECUTE FUNCTION "public"."rate_card_entry_guard"();

-- ── Starting service catalogue (administrators edit it in the admin) ───────

INSERT INTO "public"."ServiceCatalogueItem" ("id", "key", "name", "category", "standardDurationMinutes") VALUES
  (gen_random_uuid()::text, 'desktop_laptop_support', 'Desktop and laptop support', 'End-user computing', 120),
  (gen_random_uuid()::text, 'hardware_break_fix', 'Hardware break-fix', 'End-user computing', 120),
  (gen_random_uuid()::text, 'printer_support', 'Printer support', 'End-user computing', 60),
  (gen_random_uuid()::text, 'peripheral_replacement', 'Peripheral replacement', 'End-user computing', 60),
  (gen_random_uuid()::text, 'os_troubleshooting', 'Operating system troubleshooting', 'End-user computing', 90),
  (gen_random_uuid()::text, 'device_configuration', 'Device configuration', 'End-user computing', 90),
  (gen_random_uuid()::text, 'end_user_support', 'End-user technical support', 'End-user computing', 60),
  (gen_random_uuid()::text, 'smart_hands', 'Smart hands', 'Data centre engineering', 240),
  (gen_random_uuid()::text, 'remote_hands', 'Remote hands', 'Data centre engineering', 120),
  (gen_random_uuid()::text, 'rack_and_stack', 'Rack and stack', 'Data centre engineering', 240),
  (gen_random_uuid()::text, 'server_installation', 'Server installation', 'Data centre engineering', 240),
  (gen_random_uuid()::text, 'storage_installation', 'Storage installation', 'Data centre engineering', 240),
  (gen_random_uuid()::text, 'dc_hardware_replacement', 'Data centre hardware replacement', 'Data centre engineering', 120),
  (gen_random_uuid()::text, 'equipment_decommissioning', 'Equipment decommissioning', 'Data centre engineering', 120),
  (gen_random_uuid()::text, 'asset_verification', 'Asset verification', 'Data centre engineering', 90),
  (gen_random_uuid()::text, 'router_installation', 'Router installation', 'Network engineering', 180),
  (gen_random_uuid()::text, 'switch_deployment', 'Switch deployment', 'Network engineering', 180),
  (gen_random_uuid()::text, 'wap_installation', 'Wireless access point installation', 'Network engineering', 120),
  (gen_random_uuid()::text, 'firewall_installation', 'Firewall installation', 'Network engineering', 180),
  (gen_random_uuid()::text, 'network_troubleshooting', 'Network troubleshooting', 'Network engineering', 120),
  (gen_random_uuid()::text, 'network_migration', 'Network migrations', 'Network engineering', 480),
  (gen_random_uuid()::text, 'sdwan_deployment', 'SD-WAN deployments', 'Network engineering', 480),
  (gen_random_uuid()::text, 'console_engineering', 'Console and remote engineering assistance', 'Network engineering', 120),
  (gen_random_uuid()::text, 'structured_cabling_copper', 'Copper structured cabling', 'Infrastructure services', 240),
  (gen_random_uuid()::text, 'structured_cabling_fibre', 'Fibre structured cabling', 'Infrastructure services', 240),
  (gen_random_uuid()::text, 'patch_panel_installation', 'Patch panel installation', 'Infrastructure services', 180),
  (gen_random_uuid()::text, 'site_survey', 'Site surveys', 'Infrastructure services', 120),
  (gen_random_uuid()::text, 'network_testing', 'Network testing', 'Infrastructure services', 120),
  (gen_random_uuid()::text, 'office_relocation', 'Office relocations', 'Infrastructure services', 480),
  (gen_random_uuid()::text, 'equipment_installation', 'Equipment installations', 'Infrastructure services', 180),
  (gen_random_uuid()::text, 'imac_imacd', 'IMAC and IMACD services', 'Enterprise projects', 240),
  (gen_random_uuid()::text, 'device_rollout', 'Large-scale device rollouts', 'Enterprise projects', 480),
  (gen_random_uuid()::text, 'technology_refresh', 'Technology refresh programmes', 'Enterprise projects', 480),
  (gen_random_uuid()::text, 'multi_site_deployment', 'Multi-site deployments', 'Enterprise projects', 480),
  (gen_random_uuid()::text, 'infrastructure_migration', 'Infrastructure migration', 'Enterprise projects', 480),
  (gen_random_uuid()::text, 'it_asset_deployment', 'IT asset deployment', 'Enterprise projects', 240),
  (gen_random_uuid()::text, 'project_engineering', 'Project engineering', 'Enterprise projects', 480),
  (gen_random_uuid()::text, 'cybersecurity_engineering', 'Cybersecurity engineering', 'Specialist services', 240),
  (gen_random_uuid()::text, 'cloud_engineering_service', 'Cloud engineering', 'Specialist services', 240),
  (gen_random_uuid()::text, 'microsoft_365_support', 'Microsoft 365 support', 'Specialist services', 120),
  (gen_random_uuid()::text, 'server_administration', 'Server administration', 'Specialist services', 240),
  (gen_random_uuid()::text, 'technical_consultancy', 'Technical consultancy', 'Specialist services', 240),
  (gen_random_uuid()::text, 'security_appliance_deployment', 'Security appliance deployment', 'Specialist services', 240),
  (gen_random_uuid()::text, 'disaster_recovery_assistance', 'Disaster recovery assistance', 'Specialist services', 480)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "public"."ServiceCatalogueSkill" ("serviceId", "skillId")
SELECT s."id", k."id"
FROM (VALUES
  ('desktop_laptop_support', 'desktop_laptop_support'),
  ('hardware_break_fix', 'hardware_break_fix'),
  ('printer_support', 'printer_support'),
  ('peripheral_replacement', 'hardware_break_fix'),
  ('os_troubleshooting', 'os_troubleshooting'),
  ('device_configuration', 'desktop_laptop_support'),
  ('device_configuration', 'os_troubleshooting'),
  ('end_user_support', 'desktop_laptop_support'),
  ('smart_hands', 'smart_hands'),
  ('remote_hands', 'smart_hands'),
  ('rack_and_stack', 'rack_and_stack'),
  ('rack_and_stack', 'smart_hands'),
  ('server_installation', 'server_installation'),
  ('server_installation', 'rack_and_stack'),
  ('storage_installation', 'server_installation'),
  ('dc_hardware_replacement', 'hardware_break_fix'),
  ('dc_hardware_replacement', 'server_installation'),
  ('equipment_decommissioning', 'decommissioning'),
  ('asset_verification', 'decommissioning'),
  ('router_installation', 'switch_router_installation'),
  ('switch_deployment', 'switch_router_installation'),
  ('wap_installation', 'wireless_installation'),
  ('firewall_installation', 'firewall_installation'),
  ('network_troubleshooting', 'network_troubleshooting'),
  ('network_migration', 'switch_router_installation'),
  ('network_migration', 'network_troubleshooting'),
  ('sdwan_deployment', 'sd_wan'),
  ('sdwan_deployment', 'firewall_installation'),
  ('console_engineering', 'network_troubleshooting'),
  ('console_engineering', 'switch_router_installation'),
  ('structured_cabling_copper', 'copper_cabling'),
  ('structured_cabling_fibre', 'fibre_cabling'),
  ('patch_panel_installation', 'copper_cabling'),
  ('site_survey', 'site_surveys'),
  ('network_testing', 'network_troubleshooting'),
  ('network_testing', 'copper_cabling'),
  ('office_relocation', 'office_moves'),
  ('equipment_installation', 'hardware_break_fix'),
  ('equipment_installation', 'desktop_laptop_support'),
  ('imac_imacd', 'device_rollout'),
  ('device_rollout', 'device_rollout'),
  ('technology_refresh', 'device_rollout'),
  ('multi_site_deployment', 'device_rollout'),
  ('multi_site_deployment', 'office_moves'),
  ('infrastructure_migration', 'server_installation'),
  ('infrastructure_migration', 'switch_router_installation'),
  ('it_asset_deployment', 'device_rollout'),
  ('it_asset_deployment', 'decommissioning'),
  ('project_engineering', 'device_rollout'),
  ('project_engineering', 'network_troubleshooting'),
  ('cybersecurity_engineering', 'cybersecurity'),
  ('cloud_engineering_service', 'cloud_engineering'),
  ('microsoft_365_support', 'microsoft_365'),
  ('server_administration', 'server_administration'),
  ('technical_consultancy', 'server_administration'),
  ('security_appliance_deployment', 'firewall_installation'),
  ('security_appliance_deployment', 'cybersecurity'),
  ('disaster_recovery_assistance', 'server_administration'),
  ('disaster_recovery_assistance', 'cloud_engineering')
) AS m(service_key, skill_key)
JOIN "public"."ServiceCatalogueItem" s ON s."key" = m.service_key
JOIN "public"."SkillCatalogueItem" k ON k."key" = m.skill_key
ON CONFLICT ("serviceId", "skillId") DO NOTHING;

-- Server only.
DO $$
DECLARE
  tbl TEXT;
  fn TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'PartnerApplication', 'PartnerOrganisation', 'PartnerMembership', 'PartnerSite',
    'PartnerWorkOrder', 'PartnerWorkOrderEvent', 'WorkOrderQuotation', 'WorkOrderQuotationItem',
    'PartnerMessage', 'ServiceCatalogueItem', 'ServiceCatalogueSkill', 'RateCard',
    'RateCardVersion', 'RateCardEntry', 'FieldJobCommercial', 'FieldCommercialSetting'
  ] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE "public"."PartnerWorkOrder_number_seq" FROM %I', role_name);
    END IF;
  END LOOP;
  FOREACH fn IN ARRAY ARRAY[
    'field_job_commercial_guard', 'partner_work_order_guard', 'partner_work_order_event_guard',
    'work_order_quotation_guard', 'work_order_quotation_item_guard', 'rate_card_version_guard',
    'rate_card_entry_guard'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM PUBLIC', fn);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM %I', fn, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;
