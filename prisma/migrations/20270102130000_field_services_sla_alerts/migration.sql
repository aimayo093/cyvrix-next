-- Field Services Phase 5 gap: configured staff recipients for external SLA
-- warning and breach emails. Additive: one array column on the singleton
-- matching settings row. The outbox row dedupe key prevents repeats.

ALTER TABLE "public"."FieldMatchingSetting"
  ADD COLUMN IF NOT EXISTS "slaAlertUserIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "public"."FieldMatchingSetting"
  DROP CONSTRAINT IF EXISTS "FieldMatchingSetting_slaAlertUserIds_check";
ALTER TABLE "public"."FieldMatchingSetting"
  ADD CONSTRAINT "FieldMatchingSetting_slaAlertUserIds_check" CHECK (cardinality("slaAlertUserIds") <= 20);
