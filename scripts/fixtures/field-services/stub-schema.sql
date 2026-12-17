-- Minimal stand-ins for the production objects the field services migration
-- references, so it can be tested on a throwaway local Postgres
-- (npm run test:field-services-db). Never run against Supabase.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
-- As Supabase does: the API roles get everything new unless a migration takes it away.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id TEXT PRIMARY KEY, name TEXT NOT NULL, public BOOLEAN DEFAULT false, file_size_limit BIGINT, allowed_mime_types TEXT[]);
CREATE TYPE public."UserRole" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'SUPPORT_AGENT', 'SALES_CRM_USER', 'CONTENT_MANAGER', 'FINANCE_VIEWER', 'CLIENT');
CREATE TABLE public."User" (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT, "passwordHash" TEXT NOT NULL, role public."UserRole" NOT NULL DEFAULT 'CLIENT',
  active BOOLEAN NOT NULL DEFAULT true, "emailVerified" TIMESTAMP(3), "twoFactorReady" BOOLEAN NOT NULL DEFAULT false, "twoFactorSecret" TEXT,
  "twoFactorEnrolledAt" TIMESTAMP(3), "twoFactorRecoveryCodes" JSONB, "twoFactorLastCounter" BIGINT, "sessionVersion" INTEGER NOT NULL DEFAULT 0,
  "clientCompanyId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE public."VerificationToken" (
  id TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "tokenHash" TEXT NOT NULL UNIQUE, email TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE public."UserSession" (
  id TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES public."User" (id) ON DELETE CASCADE, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL, "userAgent" TEXT, "ipAddress" TEXT,
  "revokedAt" TIMESTAMP(3), "revokedReason" TEXT
);
CREATE TABLE public."AuditLog" (
  id TEXT PRIMARY KEY, "userId" TEXT, action TEXT NOT NULL, "entityType" TEXT, "entityId" TEXT, "ipAddress" TEXT,
  metadata JSONB NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  seq BIGINT UNIQUE, "prevHash" TEXT, hash TEXT
);
