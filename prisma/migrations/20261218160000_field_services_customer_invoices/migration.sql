-- Field Services Phase 7: customer invoices, receipts, disputes and payment terms.
--
-- Adds default payment terms to partner organisations and creates customer
-- billing tables. Additive and idempotent. Server-only: RLS on, no policies,
-- API roles revoked.

ALTER TABLE "public"."PartnerOrganisation"
  ADD COLUMN IF NOT EXISTS "paymentTermsDays" INTEGER NOT NULL DEFAULT 30;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'PartnerOrganisation_paymentTermsDays_check'
      AND conrelid = '"public"."PartnerOrganisation"'::regclass
  ) THEN
    ALTER TABLE "public"."PartnerOrganisation"
      ADD CONSTRAINT "PartnerOrganisation_paymentTermsDays_check"
      CHECK ("paymentTermsDays" BETWEEN 0 AND 120);
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "public"."CustomerInvoice" (
  "id"                     TEXT NOT NULL,
  "number"                 SERIAL NOT NULL,
  "organisationId"         TEXT,
  "workOrderId"            TEXT,
  "jobId"                  TEXT,
  "quotationId"            TEXT,
  "status"                 TEXT NOT NULL DEFAULT 'draft',
  "currency"               TEXT NOT NULL DEFAULT 'GBP',
  "billToName"             TEXT NOT NULL,
  "billToAddress"          TEXT NOT NULL,
  "billToEmail"            TEXT,
  "purchaseOrderReference" TEXT,
  "notes"                  TEXT,
  "paymentTermsDays"       INTEGER NOT NULL DEFAULT 30,
  "netPence"               INTEGER NOT NULL,
  "vatRateBp"              INTEGER NOT NULL DEFAULT 2000,
  "vatPence"               INTEGER NOT NULL,
  "totalPence"             INTEGER NOT NULL,
  "issuerDetails"          TEXT,
  "paymentDetails"         TEXT,
  "issuedOn"               DATE,
  "dueOn"                  DATE,
  "voidedAt"               TIMESTAMP(3),
  "voidReason"             TEXT,
  "voidedById"             TEXT,
  "createdById"            TEXT NOT NULL,
  "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerInvoice_number_key" UNIQUE ("number"),
  CONSTRAINT "CustomerInvoice_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "public"."PartnerOrganisation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoice_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "public"."PartnerWorkOrder" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoice_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoice_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "public"."WorkOrderQuotation" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoice_status_check" CHECK ("status" IN ('draft', 'issued', 'void')),
  CONSTRAINT "CustomerInvoice_currency_check" CHECK (char_length("currency") = 3),
  CONSTRAINT "CustomerInvoice_terms_check" CHECK ("paymentTermsDays" BETWEEN 0 AND 120),
  CONSTRAINT "CustomerInvoice_amount_check" CHECK (
    "vatRateBp" IN (0, 2000)
    AND "netPence" > 0
    AND "vatPence" = ("netPence"::BIGINT * "vatRateBp" + 5000) / 10000
    AND "totalPence" = "netPence" + "vatPence"
  ),
  CONSTRAINT "CustomerInvoice_dates_check" CHECK (
    (("issuedOn" IS NULL) = ("dueOn" IS NULL))
    AND ("issuedOn" IS NULL OR "dueOn" = ("issuedOn" + "paymentTermsDays"))
    AND (("status" = 'draft' AND "issuedOn" IS NULL) OR "status" <> 'draft')
    AND (("status" = 'issued' AND "issuedOn" IS NOT NULL AND "issuerDetails" IS NOT NULL AND btrim("issuerDetails") <> '') OR "status" <> 'issued')
    AND (
      ("status" = 'void' AND "voidedAt" IS NOT NULL AND "voidReason" IS NOT NULL AND btrim("voidReason") <> '' AND "voidedById" IS NOT NULL)
      OR ("status" <> 'void' AND "voidedAt" IS NULL AND "voidReason" IS NULL AND "voidedById" IS NULL)
    )
  )
);

CREATE INDEX IF NOT EXISTS "CustomerInvoice_organisationId_status_idx" ON "public"."CustomerInvoice" ("organisationId", "status");
CREATE INDEX IF NOT EXISTS "CustomerInvoice_status_dueOn_idx" ON "public"."CustomerInvoice" ("status", "dueOn");
CREATE INDEX IF NOT EXISTS "CustomerInvoice_workOrderId_idx" ON "public"."CustomerInvoice" ("workOrderId");
CREATE INDEX IF NOT EXISTS "CustomerInvoice_jobId_idx" ON "public"."CustomerInvoice" ("jobId");
CREATE INDEX IF NOT EXISTS "CustomerInvoice_createdAt_idx" ON "public"."CustomerInvoice" ("createdAt");
-- One active invoice per source unless the earlier one was voided.
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerInvoice_workOrderId_active_key" ON "public"."CustomerInvoice" ("workOrderId")
  WHERE "workOrderId" IS NOT NULL AND "status" <> 'void';
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerInvoice_jobId_active_key" ON "public"."CustomerInvoice" ("jobId")
  WHERE "jobId" IS NOT NULL AND "status" <> 'void';

CREATE TABLE IF NOT EXISTS "public"."CustomerInvoiceLine" (
  "id"          TEXT NOT NULL,
  "invoiceId"   TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "quantity"    INTEGER NOT NULL DEFAULT 1,
  "unitPence"   INTEGER NOT NULL,
  "totalPence"  INTEGER NOT NULL,
  "sortOrder"   INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CustomerInvoiceLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."CustomerInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoiceLine_amount_check" CHECK ("quantity" > 0 AND "unitPence" >= 0 AND "totalPence" = "quantity" * "unitPence")
);
CREATE INDEX IF NOT EXISTS "CustomerInvoiceLine_invoiceId_idx" ON "public"."CustomerInvoiceLine" ("invoiceId");

CREATE TABLE IF NOT EXISTS "public"."CustomerInvoicePayment" (
  "id"            TEXT NOT NULL,
  "invoiceId"     TEXT NOT NULL,
  "amountPence"   INTEGER NOT NULL,
  "paidOn"        DATE NOT NULL,
  "reference"     TEXT NOT NULL,
  "recordedById"  TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reversedAt"    TIMESTAMP(3),
  "reversedById"  TEXT,
  "reverseReason" TEXT,
  CONSTRAINT "CustomerInvoicePayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerInvoicePayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."CustomerInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoicePayment_amount_check" CHECK ("amountPence" > 0 AND btrim("reference") <> ''),
  CONSTRAINT "CustomerInvoicePayment_reversal_check" CHECK (
    ("reversedAt" IS NULL AND "reversedById" IS NULL AND "reverseReason" IS NULL)
    OR ("reversedAt" IS NOT NULL AND "reversedById" IS NOT NULL AND "reverseReason" IS NOT NULL AND btrim("reverseReason") <> '')
  )
);
CREATE INDEX IF NOT EXISTS "CustomerInvoicePayment_invoiceId_paidOn_idx" ON "public"."CustomerInvoicePayment" ("invoiceId", "paidOn");
CREATE INDEX IF NOT EXISTS "CustomerInvoicePayment_invoiceId_idx" ON "public"."CustomerInvoicePayment" ("invoiceId");

CREATE TABLE IF NOT EXISTS "public"."CustomerInvoiceDispute" (
  "id"             TEXT NOT NULL,
  "invoiceId"      TEXT NOT NULL,
  "status"         TEXT NOT NULL DEFAULT 'open',
  "reason"         TEXT NOT NULL,
  "openedByKind"   TEXT NOT NULL,
  "openedById"     TEXT NOT NULL,
  "openedByName"   TEXT NOT NULL,
  "openedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt"     TIMESTAMP(3),
  "resolvedById"   TEXT,
  "resolutionNote" TEXT,
  CONSTRAINT "CustomerInvoiceDispute_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerInvoiceDispute_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."CustomerInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoiceDispute_status_check" CHECK ("status" IN ('open', 'resolved', 'withdrawn')),
  CONSTRAINT "CustomerInvoiceDispute_opener_check" CHECK ("openedByKind" IN ('partner', 'staff') AND btrim("reason") <> ''),
  CONSTRAINT "CustomerInvoiceDispute_closed_check" CHECK (
    ("status" = 'open' AND "resolvedAt" IS NULL AND "resolvedById" IS NULL AND "resolutionNote" IS NULL)
    OR ("status" = 'withdrawn' AND "resolvedAt" IS NOT NULL AND "resolvedById" IS NOT NULL AND "resolutionNote" IS NULL)
    OR ("status" = 'resolved' AND "resolvedAt" IS NOT NULL AND "resolvedById" IS NOT NULL AND "resolutionNote" IS NOT NULL AND btrim("resolutionNote") <> '')
  )
);
CREATE INDEX IF NOT EXISTS "CustomerInvoiceDispute_invoiceId_status_idx" ON "public"."CustomerInvoiceDispute" ("invoiceId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerInvoiceDispute_invoiceId_open_key" ON "public"."CustomerInvoiceDispute" ("invoiceId") WHERE "status" = 'open';

CREATE TABLE IF NOT EXISTS "public"."CustomerInvoiceEvent" (
  "id"        TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "kind"      TEXT NOT NULL,
  "note"      TEXT,
  "actorId"   TEXT,
  "actorKind" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerInvoiceEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerInvoiceEvent_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."CustomerInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerInvoiceEvent_actor_check" CHECK ("actorKind" IN ('partner', 'staff', 'system'))
);
CREATE INDEX IF NOT EXISTS "CustomerInvoiceEvent_invoiceId_createdAt_idx" ON "public"."CustomerInvoiceEvent" ("invoiceId", "createdAt");

-- Invoice lines are fixed once written.
CREATE OR REPLACE FUNCTION "public"."customer_invoice_line_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A customer invoice line cannot be changed.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "public"."CustomerInvoice" i
    WHERE i."id" = NEW."invoiceId" AND i."status" = 'draft'
  ) THEN
    RAISE EXCEPTION 'Invoice lines can only be added to a draft invoice.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "CustomerInvoiceLine_guard" ON "public"."CustomerInvoiceLine";
CREATE TRIGGER "CustomerInvoiceLine_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."CustomerInvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_line_guard"();

-- The lines must add up to the invoice, checked when the transaction ends.
CREATE OR REPLACE FUNCTION "public"."customer_invoice_sum"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  target TEXT := CASE WHEN TG_TABLE_NAME = 'CustomerInvoice' THEN to_jsonb(NEW) ->> 'id' ELSE to_jsonb(NEW) ->> 'invoiceId' END;
BEGIN
  IF (SELECT i."netPence" FROM "public"."CustomerInvoice" i WHERE i."id" = target)
     IS DISTINCT FROM
     (SELECT sum(l."totalPence"::BIGINT) FROM "public"."CustomerInvoiceLine" l WHERE l."invoiceId" = target) THEN
    RAISE EXCEPTION 'The lines of a customer invoice must add up to it.';
  END IF;
  RETURN NULL;
END
$$;
DROP TRIGGER IF EXISTS "CustomerInvoice_sum" ON "public"."CustomerInvoice";
CREATE CONSTRAINT TRIGGER "CustomerInvoice_sum" AFTER INSERT ON "public"."CustomerInvoice"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_sum"();
DROP TRIGGER IF EXISTS "CustomerInvoiceLine_sum" ON "public"."CustomerInvoiceLine";
CREATE CONSTRAINT TRIGGER "CustomerInvoiceLine_sum" AFTER INSERT ON "public"."CustomerInvoiceLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_sum"();

-- Drafts may be edited while draft. Issued invoices are frozen; voiding is the
-- only correction path and is refused while a payment remains recorded.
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
DROP TRIGGER IF EXISTS "CustomerInvoice_guard" ON "public"."CustomerInvoice";
CREATE TRIGGER "CustomerInvoice_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."CustomerInvoice"
  FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_guard"();

-- Payments are append-only; a reversal is the only allowed update.
CREATE OR REPLACE FUNCTION "public"."customer_invoice_payment_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  inv "public"."CustomerInvoice"%ROWTYPE;
  paid BIGINT;
  open_disputes INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A customer invoice payment cannot be deleted.';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."reversedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'A customer invoice payment cannot be changed.';
    END IF;
    IF ROW(NEW."id", NEW."invoiceId", NEW."amountPence", NEW."paidOn", NEW."reference", NEW."recordedById", NEW."createdAt")
       IS DISTINCT FROM
       ROW(OLD."id", OLD."invoiceId", OLD."amountPence", OLD."paidOn", OLD."reference", OLD."recordedById", OLD."createdAt") THEN
      RAISE EXCEPTION 'A customer invoice payment cannot be changed.';
    END IF;
    IF NEW."reversedAt" IS NULL OR NEW."reversedById" IS NULL OR NEW."reverseReason" IS NULL OR btrim(NEW."reverseReason") = '' THEN
      RAISE EXCEPTION 'A payment reversal needs who reversed it and why.';
    END IF;
    RETURN NEW;
  END IF;

  SELECT * INTO inv FROM "public"."CustomerInvoice" WHERE "id" = NEW."invoiceId";
  IF NOT FOUND OR inv."status" <> 'issued' THEN
    RAISE EXCEPTION 'Payments can only be recorded on an issued invoice.';
  END IF;
  SELECT count(*) INTO open_disputes FROM "public"."CustomerInvoiceDispute"
   WHERE "invoiceId" = NEW."invoiceId" AND "status" = 'open';
  IF open_disputes > 0 THEN
    RAISE EXCEPTION 'Resolve the open dispute before recording a payment.';
  END IF;
  SELECT coalesce(sum("amountPence"), 0) INTO paid FROM "public"."CustomerInvoicePayment"
   WHERE "invoiceId" = NEW."invoiceId" AND "reversedAt" IS NULL;
  IF NEW."amountPence" <= 0 OR paid + NEW."amountPence" > inv."totalPence" THEN
    RAISE EXCEPTION 'The payment must be more than zero and no more than the outstanding balance.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "CustomerInvoicePayment_guard" ON "public"."CustomerInvoicePayment";
CREATE TRIGGER "CustomerInvoicePayment_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."CustomerInvoicePayment"
  FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_payment_guard"();

-- Disputes start open and close once.
CREATE OR REPLACE FUNCTION "public"."customer_invoice_dispute_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  inv "public"."CustomerInvoice"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A customer invoice dispute cannot be deleted.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'open' THEN
      RAISE EXCEPTION 'A dispute starts open.';
    END IF;
    IF NEW."resolvedAt" IS NOT NULL OR NEW."resolvedById" IS NOT NULL OR NEW."resolutionNote" IS NOT NULL THEN
      RAISE EXCEPTION 'An open dispute cannot have resolution details.';
    END IF;
    SELECT * INTO inv FROM "public"."CustomerInvoice" WHERE "id" = NEW."invoiceId";
    IF NOT FOUND OR inv."status" <> 'issued' THEN
      RAISE EXCEPTION 'A dispute can only be raised on an issued invoice.';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."status" <> 'open' THEN
    RAISE EXCEPTION 'A closed dispute cannot be changed.';
  END IF;
  IF NEW."status" NOT IN ('resolved', 'withdrawn') THEN
    RAISE EXCEPTION 'That dispute status is not allowed.';
  END IF;
  IF ROW(NEW."id", NEW."invoiceId", NEW."reason", NEW."openedByKind", NEW."openedById", NEW."openedByName", NEW."openedAt")
     IS DISTINCT FROM
     ROW(OLD."id", OLD."invoiceId", OLD."reason", OLD."openedByKind", OLD."openedById", OLD."openedByName", OLD."openedAt") THEN
    RAISE EXCEPTION 'A dispute cannot be rewritten.';
  END IF;
  IF NEW."resolvedAt" IS NULL OR NEW."resolvedById" IS NULL THEN
    RAISE EXCEPTION 'Record who closed the dispute and when.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "CustomerInvoiceDispute_guard" ON "public"."CustomerInvoiceDispute";
CREATE TRIGGER "CustomerInvoiceDispute_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."CustomerInvoiceDispute"
  FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_dispute_guard"();

-- Invoice events are append-only.
CREATE OR REPLACE FUNCTION "public"."customer_invoice_event_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A customer invoice event cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "CustomerInvoiceEvent_guard" ON "public"."CustomerInvoiceEvent";
CREATE TRIGGER "CustomerInvoiceEvent_guard" BEFORE INSERT OR UPDATE OR DELETE ON "public"."CustomerInvoiceEvent"
  FOR EACH ROW EXECUTE FUNCTION "public"."customer_invoice_event_guard"();

-- Server only.
DO $$
DECLARE
  tbl TEXT;
  fn TEXT;
  role_name TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['CustomerInvoice', 'CustomerInvoiceLine', 'CustomerInvoicePayment', 'CustomerInvoiceDispute', 'CustomerInvoiceEvent'] LOOP
    EXECUTE format('ALTER TABLE "public".%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM %I', tbl, role_name);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH fn IN ARRAY ARRAY[
    'customer_invoice_guard', 'customer_invoice_line_guard', 'customer_invoice_sum',
    'customer_invoice_payment_guard', 'customer_invoice_dispute_guard', 'customer_invoice_event_guard'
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
