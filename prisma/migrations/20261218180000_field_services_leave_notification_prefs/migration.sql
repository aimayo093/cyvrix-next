-- Field Services Phase 2 gaps: engineer notification category preferences.
--
-- Leave periods live in EngineerProfile.availability JSON alongside the usual
-- weekly schedule, so no table is added for them. This adds the per-category
-- phone notification preference object; omitted categories default to on.

ALTER TABLE "public"."EngineerProfile"
  ADD COLUMN IF NOT EXISTS "pushPrefs" JSONB NOT NULL DEFAULT '{}'::jsonb;
