-- Field Services: phones and browsers that asked for notifications (docs/field-services).
--
-- Additive only: one new table. Server-only: RLS on, no policies, API roles revoked.

CREATE TABLE IF NOT EXISTS "public"."EngineerPushDevice" (
  "id"        TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  -- The sign-in it was turned on from. Signing out, or ending that session, stops notifications;
  -- the row goes when the session record does. Being signed out by time alone does not stop them.
  "sessionId" TEXT NOT NULL,
  -- Where the browser's maker accepts messages for this device. It identifies the device, so it never leaves the server.
  "endpoint"  TEXT NOT NULL,
  "p256dh"    TEXT NOT NULL,
  "auth"      TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerPushDevice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerPushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerPushDevice_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "public"."UserSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- One row per browser: if someone else signs in on it and asks, it becomes theirs.
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerPushDevice_endpoint_key" ON "public"."EngineerPushDevice" ("endpoint");
CREATE INDEX IF NOT EXISTS "EngineerPushDevice_userId_idx" ON "public"."EngineerPushDevice" ("userId");
CREATE INDEX IF NOT EXISTS "EngineerPushDevice_sessionId_idx" ON "public"."EngineerPushDevice" ("sessionId");

-- Server only.
ALTER TABLE "public"."EngineerPushDevice" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "public"."EngineerPushDevice" FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
