BEGIN;

ALTER TABLE "EmailRegistration"
ADD COLUMN "submissionState" VARCHAR(16) NOT NULL DEFAULT 'legacy',
ADD CONSTRAINT "EmailRegistration_submissionState_check" CHECK (
  "submissionState" IN ('legacy', 'submitting', 'accepted', 'uncertain', 'not_submitted')
);

CREATE OR REPLACE FUNCTION protect_email_registration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."completedAt" IS NOT NULL OR NEW."accountId" IS NOT NULL
      OR NEW."submissionState" NOT IN ('legacy', 'submitting') THEN
      RAISE EXCEPTION 'registration must start pending' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF (to_jsonb(NEW) - 'completedAt' - 'accountId' - 'submissionState')
          IS DISTINCT FROM (to_jsonb(OLD) - 'completedAt' - 'accountId' - 'submissionState')
      OR (OLD."completedAt" IS NOT NULL
          AND (to_jsonb(NEW) - 'submissionState') IS DISTINCT FROM (to_jsonb(OLD) - 'submissionState')) THEN
      RAISE EXCEPTION 'immutable registration' USING ERRCODE = '23514';
    END IF;
    IF NEW."submissionState" IS DISTINCT FROM OLD."submissionState" AND
      (OLD."submissionState" <> 'submitting' OR NEW."submissionState" NOT IN ('accepted', 'uncertain', 'not_submitted')
        OR (NEW."submissionState" = 'not_submitted' AND NEW."completedAt" IS NOT NULL)) THEN
      RAISE EXCEPTION 'invalid submission transition' USING ERRCODE = '23514';
    END IF;
    IF NEW."completedAt" IS NOT NULL AND OLD."completedAt" IS NULL THEN
      IF NEW."submissionState" = 'not_submitted'
        OR NOT EXISTS (SELECT 1 FROM "EmailIdentity" e JOIN "PasswordCredential" p ON p."accountId" = e."accountId"
          WHERE e."accountId" = NEW."accountId" AND e.canonical = NEW.canonical
            AND e."verifiedAt" = NEW."completedAt" AND p."verifierUpdatedAt" IS NOT NULL) THEN
        RAISE EXCEPTION 'incomplete registration' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE "RegistrationLease" DROP CONSTRAINT "RegistrationLease_kind_check",
ADD CONSTRAINT "RegistrationLease_kind_check" CHECK ("kind" IN ('request', 'policy', 'complete'));

CREATE TABLE "ReceiptBudget" (
  "key" CHAR(64) PRIMARY KEY,
  "startedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "hits" INTEGER NOT NULL,
  CONSTRAINT "ReceiptBudget_window_check" CHECK ("expiresAt" > "startedAt"),
  CONSTRAINT "ReceiptBudget_hits_check" CHECK ("hits" > 0)
);

CREATE INDEX "ReceiptBudget_expiresAt_idx" ON "ReceiptBudget" ("expiresAt");

ALTER TABLE "BootstrapLease" ADD COLUMN "kind" VARCHAR(10) NOT NULL DEFAULT 'activation',
ADD CONSTRAINT "BootstrapLease_kind_check" CHECK ("kind" IN ('activation', 'receipt'));

CREATE TABLE "ReauthenticationKdfLease" (
  "id" UUID PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE INDEX "ReauthenticationKdfLease_expiresAt_idx" ON "ReauthenticationKdfLease" ("expiresAt");

CREATE INDEX "ReauthenticationGrant_pending_expiry_idx"
ON "ReauthenticationGrant" ("expiresAt") WHERE "consumedAt" IS NULL;

CREATE INDEX "ReauthenticationGrant_pending_account_expiry_idx"
ON "ReauthenticationGrant" ("accountId", "expiresAt") WHERE "consumedAt" IS NULL;

COMMIT;
