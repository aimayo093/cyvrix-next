-- Field Services: conversations between an engineer and CYVRIX (docs/field-services).
--
-- Additive only: two new tables. Nothing existing is changed.
-- Server-only like the other engineer tables: RLS on, no policies, API roles revoked.

-- One general conversation for each engineer, and one for each job they ask or are asked about.
CREATE TABLE IF NOT EXISTS "public"."EngineerConversation" (
  "id"            TEXT NOT NULL,
  "profileId"     TEXT NOT NULL,
  -- Null for the general conversation.
  "jobId"         TEXT,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Since when the engineer has been waiting for an answer. Reading a message does not clear it: answering does, or saying none is needed.
  "waitingSince"  TIMESTAMP(3),
  "urgent"        BOOLEAN NOT NULL DEFAULT false,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EngineerConversation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerConversation_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."EngineerProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerConversation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."FieldJob" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EngineerConversation_urgent_check" CHECK (NOT "urgent" OR ("jobId" IS NOT NULL AND "waitingSince" IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerConversation_profileId_jobId_key" ON "public"."EngineerConversation" ("profileId", "jobId");
-- Postgres counts two nulls as different, so the general one needs its own rule.
CREATE UNIQUE INDEX IF NOT EXISTS "EngineerConversation_general_key" ON "public"."EngineerConversation" ("profileId") WHERE "jobId" IS NULL;
CREATE INDEX IF NOT EXISTS "EngineerConversation_jobId_idx" ON "public"."EngineerConversation" ("jobId");
CREATE INDEX IF NOT EXISTS "EngineerConversation_waitingSince_idx" ON "public"."EngineerConversation" ("waitingSince");
CREATE INDEX IF NOT EXISTS "EngineerConversation_lastMessageAt_idx" ON "public"."EngineerConversation" ("lastMessageAt");

CREATE TABLE IF NOT EXISTS "public"."EngineerMessage" (
  -- Made by the sender's browser, so a message sent again after a lost connection is the same message.
  "id"             TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "fromStaff"      BOOLEAN NOT NULL,
  "authorId"       TEXT NOT NULL,
  "body"           TEXT NOT NULL,
  "urgent"         BOOLEAN NOT NULL DEFAULT false,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- When the other side first had it on screen.
  "readAt"         TIMESTAMP(3),
  CONSTRAINT "EngineerMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EngineerMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "public"."EngineerConversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "EngineerMessage_body_check" CHECK (btrim("body") <> '' AND char_length("body") <= 2000),
  CONSTRAINT "EngineerMessage_urgent_check" CHECK (NOT ("urgent" AND "fromStaff"))
);
CREATE INDEX IF NOT EXISTS "EngineerMessage_conversationId_createdAt_idx" ON "public"."EngineerMessage" ("conversationId", "createdAt");

-- What was said stays as it was said. Messages go only when the engineer's account does.
CREATE OR REPLACE FUNCTION "public"."engineer_message_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "public"."EngineerConversation" c WHERE c."id" = OLD."conversationId") THEN
      RAISE EXCEPTION 'A message cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  IF ROW(NEW."id", NEW."conversationId", NEW."fromStaff", NEW."authorId", NEW."body", NEW."urgent", NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."id", OLD."conversationId", OLD."fromStaff", OLD."authorId", OLD."body", OLD."urgent", OLD."createdAt")
     OR (OLD."readAt" IS NOT NULL AND NEW."readAt" IS DISTINCT FROM OLD."readAt") THEN
    RAISE EXCEPTION 'A message cannot be changed.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "EngineerMessage_guard" ON "public"."EngineerMessage";
CREATE TRIGGER "EngineerMessage_guard" BEFORE UPDATE OR DELETE ON "public"."EngineerMessage"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_message_guard"();

-- A conversation never moves to another engineer or job.
CREATE OR REPLACE FUNCTION "public"."engineer_conversation_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "public"."EngineerProfile" p WHERE p."id" = OLD."profileId") THEN
      RAISE EXCEPTION 'A conversation cannot be deleted.';
    END IF;
    RETURN OLD;
  END IF;
  IF ROW(NEW."id", NEW."profileId", NEW."jobId") IS DISTINCT FROM ROW(OLD."id", OLD."profileId", OLD."jobId") THEN
    RAISE EXCEPTION 'A conversation cannot be moved.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS "EngineerConversation_guard" ON "public"."EngineerConversation";
CREATE TRIGGER "EngineerConversation_guard" BEFORE UPDATE OR DELETE ON "public"."EngineerConversation"
  FOR EACH ROW EXECUTE FUNCTION "public"."engineer_conversation_guard"();

-- Server only.
ALTER TABLE "public"."EngineerConversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."EngineerMessage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION "public"."engineer_message_guard"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."engineer_conversation_guard"() FROM PUBLIC;
DO $$
DECLARE
  role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "public"."EngineerConversation", "public"."EngineerMessage" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON FUNCTION "public"."engineer_message_guard"(), "public"."engineer_conversation_guard"() FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
