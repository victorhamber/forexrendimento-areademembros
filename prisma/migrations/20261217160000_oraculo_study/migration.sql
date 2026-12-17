CREATE TABLE IF NOT EXISTS "OraculoStudy" ("id" TEXT PRIMARY KEY, "provider" TEXT NOT NULL, "payload" JSONB NOT NULL);
CREATE INDEX IF NOT EXISTS "OraculoStudy_provider_id_idx" ON "OraculoStudy" ("provider", "id");
