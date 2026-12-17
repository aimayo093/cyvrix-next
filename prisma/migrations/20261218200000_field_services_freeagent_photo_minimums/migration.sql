-- Field Services Phase 7: FreeAgent accounting connection and invoice links,
-- plus per-service minimum report photo counts.
--
-- The connection row holds encrypted OAuth tokens (sealed with AUTH_SECRET via
-- the application's secret-box). Both tables are server-only: RLS on, no
-- policies, API roles revoked.

ALTER TABLE "public"."ServiceCatalogueItem"
  ADD COLUMN IF NOT EXISTS "minimumPhotos" INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ServiceCatalogueItem_minimumPhotos_check'
      AND conrelid = '"public"."ServiceCatalogueItem"'::regclass
  ) THEN
    ALTER TABLE "public"."ServiceCatalogueItem"
      ADD CONSTRAINT "ServiceCatalogueItem_minimumPhotos_check"
      CHECK ("minimumPhotos" BETWEEN 0 AND 20);
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "public"."FreeAgentConnection" (
  "id"                    TEXT NOT NULL,
  "apiBase"               TEXT NOT NULL,
  "accessTokenSealed"     TEXT NOT NULL,
  "refreshTokenSealed"    TEXT NOT NULL,
  "expiresAt"             TIMESTAMP(3) NOT NULL,
  "refreshTokenExpiresAt" TIMESTAMP(3),
  "connectedById"         TEXT NOT NULL,
  "connectedEmail"        TEXT,
  "connectedName"         TEXT,
  "companySubdomain"      TEXT,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FreeAgentConnection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FreeAgentConnection_single_check" CHECK ("id" = 'default'),
  CONSTRAINT "FreeAgentConnection_apiBase_check" CHECK ("apiBase" IN ('https://api.freeagent.com', 'https://api.sandbox.freeagent.com')),
  CONSTRAINT "FreeAgentConnection_subdomain_check" CHECK ("companySubdomain" IS NULL OR "companySubdomain" ~ '^[A-Za-z0-9-]{1,63}$')
);

CREATE TABLE IF NOT EXISTS "public"."FreeAgentInvoiceLink" (
  "invoiceId"  TEXT NOT NULL,
  "url"        TEXT NOT NULL,
  "webUrl"     TEXT,
  "reference"  TEXT NOT NULL,
  "status"     TEXT,
  "syncedById" TEXT NOT NULL,
  "syncedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FreeAgentInvoiceLink_pkey" PRIMARY KEY ("invoiceId"),
  CONSTRAINT "FreeAgentInvoiceLink_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."CustomerInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "FreeAgentInvoiceLink_url_check" CHECK ("url" ~ '^https://api\.(sandbox\.)?freeagent\.com/v2/invoices/[^/]+$'),
  CONSTRAINT "FreeAgentInvoiceLink_webUrl_check" CHECK ("webUrl" IS NULL OR "webUrl" ~ '^https://[A-Za-z0-9.-]+/invoices/[^/]+$')
);

CREATE TABLE IF NOT EXISTS "public"."FreeAgentSyncClaim" (
  "invoiceId"   TEXT NOT NULL,
  "claimedById" TEXT NOT NULL,
  "claimedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FreeAgentSyncClaim_pkey" PRIMARY KEY ("invoiceId"),
  CONSTRAINT "FreeAgentSyncClaim_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."CustomerInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

DO $$
DECLARE
  tbl TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['FreeAgentConnection', 'FreeAgentInvoiceLink', 'FreeAgentSyncClaim'] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;
