ALTER TABLE "OraculoStudy"
  ADD COLUMN IF NOT EXISTS "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "exportedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "exportId" TEXT;
CREATE INDEX IF NOT EXISTS "OraculoStudy_provider_receivedAt_idx" ON "OraculoStudy" ("provider","receivedAt");
CREATE INDEX IF NOT EXISTS "OraculoStudy_provider_exportId_idx" ON "OraculoStudy" ("provider","exportId");
CREATE TABLE IF NOT EXISTS "OraculoStudyCleanup" ("provider" TEXT PRIMARY KEY, "lastRun" TIMESTAMP(3) NOT NULL);
