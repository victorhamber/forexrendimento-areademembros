ALTER TABLE "OraculoNotification" ADD COLUMN IF NOT EXISTS "buttonText" TEXT NOT NULL DEFAULT '';
ALTER TABLE "OraculoNotification" ADD COLUMN IF NOT EXISTS "provider" TEXT NOT NULL DEFAULT 'forexrendimento';
