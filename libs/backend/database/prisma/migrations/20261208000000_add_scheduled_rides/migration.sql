-- Add SCHEDULED status to RideStatus enum and scheduled trip columns to rides table
ALTER TYPE "RideStatus" ADD VALUE IF NOT EXISTS 'SCHEDULED';

ALTER TABLE "rides"
  ADD COLUMN IF NOT EXISTS "isScheduled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "scheduledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "scheduledReminderSentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dispatchAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "flightNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduledNotes" TEXT;

CREATE INDEX IF NOT EXISTS "rides_status_scheduledAt_idx" ON "rides"("status", "scheduledAt");
