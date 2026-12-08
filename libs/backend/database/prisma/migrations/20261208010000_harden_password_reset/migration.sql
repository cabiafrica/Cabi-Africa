-- Harden password reset: add OTP hash, brute-force attempt counter, global session revocation timestamp, and token lookup index
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "resetPasswordOtpHash" TEXT,
  ADD COLUMN IF NOT EXISTS "resetPasswordAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "users_resetPasswordToken_idx" ON "users"("resetPasswordToken");
