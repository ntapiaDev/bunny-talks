-- Legacy dates, millisecond timeouts, NULL hashes and revocations are preserved.
ALTER TABLE "Account" ADD COLUMN "authenticationEpoch" BIGINT NOT NULL DEFAULT 1
  CHECK ("authenticationEpoch" > 0);
ALTER TABLE "Device"
  ADD COLUMN "installationId" UUID,
  ADD COLUMN "installationHash" BYTEA,
  ADD COLUMN "pendingUntil" TIMESTAMPTZ(3),
  ADD CONSTRAINT "Device_installation_proof" CHECK (
    ("installationId" IS NULL AND "installationHash" IS NULL)
    OR ("installationId" IS NOT NULL AND "installationHash" IS NOT NULL
        AND octet_length("installationHash") = 32 AND "pendingUntil" IS NOT NULL)
  ),
  ADD CONSTRAINT "Device_pendingUntil_finite" CHECK ("pendingUntil" IS NULL OR isfinite("pendingUntil"));
CREATE UNIQUE INDEX "Device_installationId_key" ON "Device"("installationId");
CREATE INDEX "Device_pending_candidates_idx" ON "Device"("accountId", "pendingUntil")
  WHERE "revokedAt" IS NULL AND "authorizedAt" IS NULL;

ALTER TABLE "Session"
  ADD COLUMN "authenticationEpoch" BIGINT NOT NULL DEFAULT 1 CHECK ("authenticationEpoch" > 0),
  ADD COLUMN "idleTimeoutSeconds" INTEGER,
  ADD COLUMN "generation" INTEGER,
  ADD COLUMN "accessOperationId" UUID,
  ADD COLUMN "refreshHash" BYTEA,
  ADD COLUMN "logoutOperationId" UUID,
  ADD CONSTRAINT "Session_rotation_shape" CHECK (
    ("generation" IS NULL AND "accessOperationId" IS NULL AND "refreshHash" IS NULL
      AND "idleTimeoutSeconds" IS NULL AND "logoutOperationId" IS NULL)
    OR ("generation" IS NOT NULL AND "generation" > 0 AND "accessOperationId" IS NOT NULL
      AND "tokenHash" IS NOT NULL AND "refreshHash" IS NOT NULL AND octet_length("refreshHash") = 32
      AND "idleTimeoutMs" IS NULL AND "idleTimeoutSeconds" IS NOT NULL
      AND "idleTimeoutSeconds" BETWEEN 1 AND 2592000
      AND ("logoutOperationId" IS NULL OR "revokedAt" IS NOT NULL))
  );
CREATE UNIQUE INDEX "Session_accessOperationId_key" ON "Session"("accessOperationId");
CREATE UNIQUE INDEX "Session_logoutOperationId_key" ON "Session"("logoutOperationId");
CREATE UNIQUE INDEX "Session_one_rotating_per_device" ON "Session"("deviceId")
  WHERE "generation" IS NOT NULL AND "revokedAt" IS NULL;
CREATE INDEX "Session_deviceId_idx" ON "Session"("deviceId");

CREATE TABLE "SessionIssuance" (
  "id" UUID PRIMARY KEY,
  "accountId" VARCHAR(128) NOT NULL,
  "sessionId" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "generation" INTEGER NOT NULL CHECK ("generation" > 0),
  "accessHash" BYTEA NOT NULL CHECK (octet_length("accessHash") = 32),
  "refreshHash" BYTEA NOT NULL CHECK (octet_length("refreshHash") = 32),
  "preparedAt" TIMESTAMPTZ(3) NOT NULL CHECK (isfinite("preparedAt")),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL CHECK (isfinite("expiresAt")),
  FOREIGN KEY ("accountId", "sessionId", "deviceId")
    REFERENCES "Session"("accountId", "id", "deviceId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "SessionIssuance_expiresAt_idx" ON "SessionIssuance"("expiresAt");
CREATE UNIQUE INDEX "SessionIssuance_sessionId_generation_key" ON "SessionIssuance"("sessionId", "generation");

CREATE TABLE "SessionBudget" (
  "key" CHAR(64) PRIMARY KEY,
  "startedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "hits" INTEGER NOT NULL CHECK ("hits" > 0)
);
CREATE INDEX "SessionBudget_expiresAt_idx" ON "SessionBudget"("expiresAt");
CREATE TABLE "SessionRecoveryBudget" (LIKE "SessionBudget" INCLUDING ALL);
