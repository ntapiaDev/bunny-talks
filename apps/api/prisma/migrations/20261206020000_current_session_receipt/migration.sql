ALTER TABLE "Session" ADD COLUMN "accessPreparedAt" TIMESTAMPTZ(3);
ALTER TABLE "Session" ADD CONSTRAINT "Session_current_receipt_shape" CHECK (
  "accessPreparedAt" IS NULL OR ("generation" IS NOT NULL AND isfinite("accessPreparedAt"))
);

-- Preserve the exact prepared timestamp only where the historical receipt proves it.
UPDATE "Session" AS session
SET "accessPreparedAt" = receipt."preparedAt"
FROM "SessionIssuance" AS receipt
WHERE receipt."id" = session."accessOperationId"
  AND (receipt."accountId", receipt."sessionId", receipt."deviceId", receipt."generation")
    = (session."accountId", session."id", session."deviceId", session."generation")
  AND receipt."accessHash" = session."tokenHash"
  AND receipt."refreshHash" = session."refreshHash";
