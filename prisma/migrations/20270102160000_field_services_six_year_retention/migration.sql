-- Field Services: extend the proposed management retention defaults for closed
-- applications, non-essential job photographs and routine location fields to
-- six years. Proposed management policy pending final legal and data
-- protection review; not a record of professional legal approval.

ALTER TABLE "public"."FieldRetentionSetting"
  ALTER COLUMN "photoMonths" SET DEFAULT 72,
  ALTER COLUMN "locationDays" SET DEFAULT 2192,
  ALTER COLUMN "applicationMonths" SET DEFAULT 72;

ALTER TABLE "public"."FieldRetentionSetting"
  DROP CONSTRAINT IF EXISTS "FieldRetentionSetting_location_check",
  DROP CONSTRAINT IF EXISTS "FieldRetentionSetting_application_check";

ALTER TABLE "public"."FieldRetentionSetting"
  ADD CONSTRAINT "FieldRetentionSetting_location_check" CHECK ("locationDays" BETWEEN 1 AND 2200),
  ADD CONSTRAINT "FieldRetentionSetting_application_check" CHECK ("applicationMonths" BETWEEN 1 AND 240);
