-- Field Services: invoices engineers send CYVRIX (docs/field-services).
--
-- Two new tables. Nothing existing is altered and no data changes.
-- Server-only like the other field services tables: RLS on, no policies, API roles revoked.
--
-- An invoice asks for amounts already recorded as owed (FieldJobEarning). It
-- never creates one, and nothing here makes being paid depend on sending one.

CREATE TABLE IF NOT EXISTS "public"."EngineerInvoice" (
  -- Made by the engineer's app, so one sent again after a lost connection is the same invoice.
  "id"            TEXT NOT NULL,
  "profileId"     TEXT,
  "engineerName"  TEXT NOT NULL,
  -- The engineer's own number, from their own records.
  "number"        TEXT NOT NULL,
  "issuedOn"      DATE NOT NULL,
  "fromName"      TEXT NOT NULL,
  "fromAddress"   TEXT NOT NULL,
  -- Who it was addressed to on the day, kept as it was.
  "billTo"        TEXT NOT NULL,
  "vatNumber"     TEXT,
  -- Hundredths of a percent: 2000 is 20%.
  "vatRateBp"     INTEGER NOT NULL DEFAULT 0,
  "netPence"      INTEGER NOT NULL,
  "vatPence"      INTEGER NOT NULL,
  "totalPence"    INTEGER NOT NULL,
  "status"        TEXT NOT NULL DEFAULT 'received',
  -- Why it was sent back. Shown to the engineer.
  "reviewNote"    TEXT,
  "reviewedById"  TEXT,
  "reviewedAt"    TIMESTAMP(3),
  "paidOn"        DATE,
  "paidReference" TEXT,
  "paidById"      TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerInvoice_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "EngineerInvoice_status_check" CHECK ("status" IN ('received', 'accepted', 'returned', 'withdrawn', 'paid')),
  CONSTRAINT "EngineerInvoice_amount_check" CHECK ("netPence" > 0 AND "totalPence" = "netPence" + "vatPence"),
  -- VAT only with a VAT number, at 20% of the whole, to the nearest penny. A new rate needs a migration as well as VAT_RATE_BP.
  CONSTRAINT "EngineerInvoice_vat_check" CHECK (
    ("vatNumber" IS NULL) = ("vatRateBp" = 0) AND "vatRateBp" IN (0, 2000)
    AND "vatPence" = ("netPence"::BIGINT * "vatRateBp" + 5000) / 10000),
  CONSTRAINT "EngineerInvoice_reviewed_check" CHECK (
    ("reviewedById" IS NULL) = ("reviewedAt" IS NULL) AND ("status" IN ('accepted', 'returned', 'paid')) = ("reviewedAt" IS NOT NULL)),
  CONSTRAINT "EngineerInvoice_returned_check" CHECK (("status" = 'returned') = ("reviewNote" IS NOT NULL AND btrim("reviewNote") <> '')),
  CONSTRAINT "EngineerInvoice_paid_check" CHECK (
    ("status" = 'paid') = ("paidOn" IS NOT NULL) AND ("paidOn" IS NULL) = ("paidReference" IS NULL) AND ("paidOn" IS NULL) = ("paidById" IS NULL)),
  -- An account cannot be deleted while its owner waits for us.
  CONSTRAINT "EngineerInvoice_waiting_check" CHECK ("status" NOT IN ('received', 'accepted') OR "profileId" IS NOT NULL)
);
-- A number may be used again only when the invoice that had it was sent back or withdrawn.
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerInvoice_number_key" ON "public"."EngineerInvoice" ("profileId", lower("number"))
  WHERE "status" NOT IN ('returned', 'withdrawn');
CREATE INDEX IF NOT EXISTS "EngineerInvoice_profileId_createdAt_idx" ON "public"."EngineerInvoice" ("profileId", "createdAt");
CREATE INDEX IF NOT EXISTS "EngineerInvoice_status_createdAt_idx" ON "public"."EngineerInvoice" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "public"."EngineerInvoiceLine" (
  "id"          TEXT NOT NULL,
  "invoiceId"   TEXT NOT NULL,
  "earningId"   TEXT NOT NULL,
  "description" TEXT NOT NULL,
  -- When the work was done.
  "suppliedOn"  DATE NOT NULL,
  "payPence"    INTEGER NOT NULL,
  "travelPence" INTEGER NOT NULL,
  -- False once the invoice is sent back or withdrawn, which frees the amount for another one.
  "live"        BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "EngineerInvoiceLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."EngineerInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EngineerInvoiceLine_earningId_fkey" FOREIGN KEY ("earningId") REFERENCES "public"."FieldJobEarning" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerInvoiceLine_invoiceId_earningId_key" ON "public"."EngineerInvoiceLine" ("invoiceId", "earningId");
-- What stops the same work being invoiced twice.
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerInvoiceLine_live_key" ON "public"."EngineerInvoiceLine" ("earningId") WHERE "live";

-- An invoice stays as it was sent; only where it has got to changes.
CREATE OR REPLACE FUNCTION "public"."engineer_invoice_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An invoice cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'received' THEN
      RAISE EXCEPTION 'An invoice starts as received.';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW."profileId" IS DISTINCT FROM OLD."profileId" AND NEW."profileId" IS NOT NULL)
     OR ROW(NEW."id", NEW."engineerName", NEW."number", NEW."issuedOn", NEW."fromName", NEW."fromAddress", NEW."billTo", NEW."vatNumber",
            NEW."vatRateBp", NEW."netPence", NEW."vatPence", NEW."totalPence", NEW."createdAt")
        IS DISTINCT FROM
        ROW(OLD."id", OLD."engineerName", OLD."number", OLD."issuedOn", OLD."fromName", OLD."fromAddress", OLD."billTo", OLD."vatNumber",
            OLD."vatRateBp", OLD."netPence", OLD."vatPence", OLD."totalPence", OLD."createdAt") THEN
    RAISE EXCEPTION 'An invoice cannot be changed.';
  END IF;
  IF NEW."status" = OLD."status" THEN
    IF ROW(NEW."reviewNote", NEW."reviewedById", NEW."reviewedAt", NEW."paidOn", NEW."paidReference", NEW."paidById")
       IS DISTINCT FROM ROW(OLD."reviewNote", OLD."reviewedById", OLD."reviewedAt", OLD."paidOn", OLD."paidReference", OLD."paidById") THEN
      RAISE EXCEPTION 'An invoice cannot be changed.';
    END IF;
  ELSIF NOT (
    (OLD."status" = 'received' AND NEW."status" IN ('accepted', 'returned', 'withdrawn', 'paid'))
    OR (OLD."status" = 'accepted' AND NEW."status" IN ('returned', 'paid'))
    -- A payment recorded by mistake.
    OR (OLD."status" = 'paid' AND NEW."status" = 'accepted')
  ) THEN
    RAISE EXCEPTION 'An invoice cannot go from % to %.', OLD."status", NEW."status";
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "EngineerInvoice_guard" ON "public"."EngineerInvoice";
CREATE TRIGGER "EngineerInvoice_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."EngineerInvoice"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_invoice_guard"();

-- Sending back or withdrawing an invoice frees what was on it.
CREATE OR REPLACE FUNCTION "public"."engineer_invoice_release"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."status" IN ('returned', 'withdrawn') AND OLD."status" NOT IN ('returned', 'withdrawn') THEN
    UPDATE "public"."EngineerInvoiceLine" SET "live" = false WHERE "invoiceId" = NEW."id";
  END IF;
  RETURN NULL;
END
$$;
DROP TRIGGER IF EXISTS "EngineerInvoice_release" ON "public"."EngineerInvoice";
CREATE TRIGGER "EngineerInvoice_release" AFTER UPDATE ON "public"."EngineerInvoice"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_invoice_release"();

-- A line is an amount we owe that engineer, exactly as recorded, and not an
-- expense: those are paid back from the claim.
CREATE OR REPLACE FUNCTION "public"."engineer_invoice_line_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An invoice line cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT NEW."live" OR NOT EXISTS (
      SELECT 1 FROM "public"."EngineerInvoice" i
      JOIN "public"."FieldJobEarning" e ON e."id" = NEW."earningId" AND e."profileId" = i."profileId"
      WHERE i."id" = NEW."invoiceId" AND i."status" = 'received' AND e."status" = 'owed' AND e."kind" <> 'expense'
        AND e."payPence" = NEW."payPence" AND e."travelPence" = NEW."travelPence"
    ) THEN
      RAISE EXCEPTION 'An invoice line must be an amount owed to that engineer for work.';
    END IF;
    RETURN NEW;
  END IF;
  IF ROW(NEW."id", NEW."invoiceId", NEW."earningId", NEW."description", NEW."suppliedOn", NEW."payPence", NEW."travelPence")
     IS DISTINCT FROM ROW(OLD."id", OLD."invoiceId", OLD."earningId", OLD."description", OLD."suppliedOn", OLD."payPence", OLD."travelPence")
     OR (NEW."live" AND NOT OLD."live")
     OR (OLD."live" AND NOT NEW."live" AND NOT EXISTS (
       SELECT 1 FROM "public"."EngineerInvoice" i WHERE i."id" = NEW."invoiceId" AND i."status" IN ('returned', 'withdrawn'))) THEN
    RAISE EXCEPTION 'An invoice line cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "EngineerInvoiceLine_guard" ON "public"."EngineerInvoiceLine";
CREATE TRIGGER "EngineerInvoiceLine_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."EngineerInvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_invoice_line_guard"();

-- The lines must add up to the invoice, checked when the transaction ends.
-- This also stops a line being added to an invoice already sent.
CREATE OR REPLACE FUNCTION "public"."engineer_invoice_sum"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  target TEXT := CASE WHEN TG_TABLE_NAME = 'EngineerInvoice' THEN to_jsonb(NEW) ->> 'id' ELSE to_jsonb(NEW) ->> 'invoiceId' END;
BEGIN
  IF (SELECT i."netPence" FROM "public"."EngineerInvoice" i WHERE i."id" = target)
     IS DISTINCT FROM
     (SELECT sum(l."payPence"::BIGINT + l."travelPence") FROM "public"."EngineerInvoiceLine" l WHERE l."invoiceId" = target) THEN
    RAISE EXCEPTION 'The lines of an invoice must add up to it.';
  END IF;
  RETURN NULL;
END
$$;
DROP TRIGGER IF EXISTS "EngineerInvoice_sum" ON "public"."EngineerInvoice";
CREATE CONSTRAINT TRIGGER "EngineerInvoice_sum" AFTER INSERT ON "public"."EngineerInvoice"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "public"."engineer_invoice_sum"();
DROP TRIGGER IF EXISTS "EngineerInvoiceLine_sum" ON "public"."EngineerInvoiceLine";
CREATE CONSTRAINT TRIGGER "EngineerInvoiceLine_sum" AFTER INSERT ON "public"."EngineerInvoiceLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "public"."engineer_invoice_sum"();

-- Server only.
DO $$
DECLARE
  tbl TEXT;
  fn TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['EngineerInvoice', 'EngineerInvoiceLine'] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['engineer_invoice_guard', 'engineer_invoice_release', 'engineer_invoice_line_guard', 'engineer_invoice_sum'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM PUBLIC', fn);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION "public".%I() FROM %I', fn, role_name);
      END IF;
    END LOOP;
  END LOOP;
END
$$;
