BEGIN;

-- Accounts own the dependent state. Pending registration can exist before an account.
LOCK TABLE "Account", "EmailRegistration" IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Account") OR EXISTS (SELECT 1 FROM "EmailRegistration") THEN
    RAISE EXCEPTION 'J1 V1 requires empty account and registration tables'
      USING ERRCODE = '23514';
  END IF;
END;
$$;

ALTER TABLE "PasswordCredential"
  DROP CONSTRAINT "Credential_scheme_shape",
  DROP CONSTRAINT "Credential_timestamp_finite",
  DROP COLUMN "scheme",
  ALTER COLUMN "descriptorVersion" SET NOT NULL,
  ALTER COLUMN "descriptorProfile" SET NOT NULL,
  ALTER COLUMN "descriptorSalt" SET NOT NULL,
  ALTER COLUMN "verifierUpdatedAt" SET NOT NULL,
  ADD CONSTRAINT "Credential_timestamp_finite" CHECK (isfinite("verifierUpdatedAt")),
  ADD CONSTRAINT "Credential_descriptor_shape" CHECK (
    "descriptorVersion" = 1 AND "descriptorProfile" = 'argon2id-64m-t3-p4-v19'
    AND octet_length("descriptorSalt") = 16
  );

ALTER TABLE "Device"
  DROP CONSTRAINT "Device_installation_proof",
  DROP CONSTRAINT "Device_pendingUntil_finite",
  ALTER COLUMN "installationId" SET NOT NULL,
  ALTER COLUMN "installationHash" SET NOT NULL,
  ALTER COLUMN "pendingUntil" SET NOT NULL,
  ADD CONSTRAINT "Device_installation_proof" CHECK (octet_length("installationHash") = 32 AND isfinite("pendingUntil"));

ALTER TABLE "Session"
  DROP CONSTRAINT "Session_rotation_shape",
  DROP CONSTRAINT "Session_lifecycle",
  DROP CONSTRAINT "Session_current_receipt_shape",
  DROP COLUMN "idleTimeoutMs",
  ALTER COLUMN "createdAt" DROP DEFAULT,
  ALTER COLUMN "expiresAt" DROP DEFAULT,
  ALTER COLUMN "lastSeenAt" DROP DEFAULT,
  ALTER COLUMN "tokenHash" SET NOT NULL,
  ALTER COLUMN "refreshHash" SET NOT NULL,
  ALTER COLUMN "accessOperationId" SET NOT NULL,
  ALTER COLUMN "accessPreparedAt" SET NOT NULL,
  ALTER COLUMN "generation" SET NOT NULL,
  ALTER COLUMN "idleTimeoutSeconds" SET NOT NULL,
  ADD CONSTRAINT "Session_lifecycle" CHECK (
    octet_length("tokenHash") = 32 AND octet_length("refreshHash") = 32
    AND isfinite("createdAt") AND isfinite("expiresAt") AND isfinite("lastSeenAt")
    AND "expiresAt" > "createdAt" AND "lastSeenAt" >= "createdAt" AND "lastSeenAt" < "expiresAt"
    AND ("revokedAt" IS NULL OR (isfinite("revokedAt") AND "revokedAt" >= "createdAt"))
    AND "generation" > 0 AND isfinite("accessPreparedAt")
    AND "idleTimeoutSeconds" BETWEEN 1 AND 2592000
    AND ("logoutOperationId" IS NULL OR "revokedAt" IS NOT NULL)
  );
DROP INDEX "Session_one_rotating_per_device";
CREATE UNIQUE INDEX "Session_one_current_per_device" ON "Session"("deviceId") WHERE "revokedAt" IS NULL;

ALTER TABLE "EmailRegistration"
  DROP CONSTRAINT "Registration_intent_shape",
  DROP CONSTRAINT "EmailRegistration_submissionState_check",
  DROP COLUMN "intentVersion",
  ALTER COLUMN "installationCommitment" SET NOT NULL,
  ALTER COLUMN "submissionState" DROP DEFAULT,
  ADD CONSTRAINT "Registration_intent_shape" CHECK (
    octet_length("installationCommitment") = 32
    AND (("descriptorSalt" IS NULL AND "installationId" IS NULL)
      OR ("descriptorSalt" IS NOT NULL AND octet_length("descriptorSalt") = 16 AND "installationId" IS NOT NULL))
    AND (("completedAt" IS NULL AND "operationId" IS NULL
          AND "bootstrapDeviceId" IS NULL AND "bootstrapSessionId" IS NULL)
      OR ("completedAt" IS NOT NULL AND "descriptorSalt" IS NOT NULL
          AND "operationId" IS NOT NULL AND "bootstrapDeviceId" IS NOT NULL))
  ),
  ADD CONSTRAINT "EmailRegistration_submissionState_check"
    CHECK ("submissionState" IN ('submitting', 'accepted', 'uncertain', 'not_submitted'));

ALTER TABLE "VaultOperation"
  DROP CONSTRAINT "VaultOperation_fingerprint_version",
  ADD CONSTRAINT "VaultOperation_fingerprint_version" CHECK ("fingerprintVersion" = 1);
ALTER TABLE "InitialBootstrapOperation" ALTER COLUMN "originSessionId" SET NOT NULL;

ALTER TABLE "ReauthenticationGrant"
  DROP CONSTRAINT "Grant_preparation_shape",
  DROP CONSTRAINT "Grant_values",
  DROP COLUMN kind,
  ALTER COLUMN "authenticationEpoch" SET NOT NULL,
  ALTER COLUMN "requestHash" SET NOT NULL,
  ALTER COLUMN "credentialHash" SET NOT NULL,
  ALTER COLUMN "descriptorSalt" SET NOT NULL,
  ADD CONSTRAINT "Grant_preparation_shape" CHECK (
    "authenticationEpoch" > 0 AND octet_length("requestHash") = 32
    AND octet_length("credentialHash") = 32 AND octet_length("descriptorSalt") = 16
    AND ("consumedAt" IS NULL OR "preparedVerifier" IS NULL)
  ),
  ADD CONSTRAINT "Grant_values" CHECK (
    octet_length("tokenHash") = 32 AND octet_length("intentHash") = 32
    AND "credentialRevision" > 0 AND isfinite("createdAt") AND isfinite("expiresAt")
    AND "expiresAt" = "createdAt" + interval '5 minutes'
    AND ("consumedAt" IS NULL OR (isfinite("consumedAt") AND "consumedAt" >= "createdAt" AND "consumedAt" < "expiresAt"))
  );
DROP INDEX "Grant_v3_operation_key";
CREATE UNIQUE INDEX "ReauthenticationGrant_accountId_operationId_key"
  ON "ReauthenticationGrant" ("accountId", "operationId");

CREATE OR REPLACE FUNCTION protect_email_registration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."completedAt" IS NOT NULL OR NEW."accountId" IS NOT NULL OR NEW."descriptorSalt" IS NOT NULL
      OR NEW."submissionState" <> 'submitting' THEN
      RAISE EXCEPTION 'registration must start pending' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['completedAt','accountId','submissionState','descriptorSalt',
        'operationId','bootstrapDeviceId','bootstrapSessionId','installationId'])
      IS DISTINCT FROM
      (to_jsonb(OLD) - ARRAY['completedAt','accountId','submissionState','descriptorSalt',
        'operationId','bootstrapDeviceId','bootstrapSessionId','installationId'])
    OR (OLD."descriptorSalt" IS NOT NULL AND NEW."descriptorSalt" IS DISTINCT FROM OLD."descriptorSalt")
    OR (OLD."installationId" IS NOT NULL AND NEW."installationId" IS DISTINCT FROM OLD."installationId")
    OR (OLD."bootstrapSessionId" IS NOT NULL AND NEW."bootstrapSessionId" IS DISTINCT FROM OLD."bootstrapSessionId")
    OR (OLD."completedAt" IS NOT NULL AND
      (to_jsonb(NEW) - ARRAY['submissionState','bootstrapSessionId'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['submissionState','bootstrapSessionId'])) THEN
    RAISE EXCEPTION 'immutable registration' USING ERRCODE = '23514';
  END IF;
  IF NEW."submissionState" IS DISTINCT FROM OLD."submissionState" AND
    (OLD."submissionState" <> 'submitting' OR NEW."submissionState" NOT IN ('accepted','uncertain','not_submitted')
      OR (NEW."submissionState" = 'not_submitted' AND NEW."completedAt" IS NOT NULL)) THEN
    RAISE EXCEPTION 'invalid submission transition' USING ERRCODE = '23514';
  END IF;
  IF NEW."completedAt" IS NOT NULL AND OLD."completedAt" IS NULL THEN
    IF NEW."submissionState" = 'not_submitted' OR NOT EXISTS (
      SELECT 1 FROM "EmailIdentity" e JOIN "PasswordCredential" p ON p."accountId" = e."accountId"
      WHERE e."accountId" = NEW."accountId" AND e.canonical = NEW.canonical
        AND e."verifiedAt" = NEW."completedAt"
        AND OLD."descriptorSalt" IS NOT NULL AND p."revision" = 1
        AND p."descriptorSalt" = NEW."descriptorSalt" AND NEW."bootstrapSessionId" IS NULL
        AND EXISTS (
          SELECT 1 FROM "Device" d WHERE d."accountId" = NEW."accountId"
           AND d."id" = NEW."bootstrapDeviceId" AND d."installationId" = NEW."installationId"
           AND d."pendingUntil" > NEW."completedAt" AND d."authorizedAt" IS NULL
           AND d."revokedAt" IS NULL
        )
    ) THEN
      RAISE EXCEPTION 'incomplete registration' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION protect_initial_bootstrap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  receipt "VaultOperation"%ROWTYPE;
  registration "EmailRegistration"%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'immutable bootstrap binding' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM "Account" WHERE id = NEW."accountId" FOR UPDATE;
  SELECT * INTO receipt FROM "VaultOperation"
    WHERE "accountId" = NEW."accountId" AND "operationId" = NEW."operationId";
  IF receipt.kind IS DISTINCT FROM 'initial-publication' THEN
    RAISE EXCEPTION 'bootstrap requires initial receipt' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO registration FROM "EmailRegistration" r
    WHERE r."accountId" = NEW."accountId" AND r."bootstrapDeviceId" = NEW."deviceId";
  IF NOT FOUND OR (registration."bootstrapSessionId" IS NOT NULL
      AND registration."bootstrapSessionId" <> NEW."originSessionId") THEN
    RAISE EXCEPTION 'invalid bootstrap origin' USING ERRCODE = '23514';
  END IF;
  IF registration."bootstrapSessionId" IS NULL THEN
    UPDATE "EmailRegistration" SET "bootstrapSessionId" = NEW."originSessionId"
      WHERE id = registration.id;
  END IF;
  IF receipt.status = 'COMMITTED' AND EXISTS (
    SELECT 1 FROM "InitialBootstrapOperation" b JOIN "VaultOperation" o
      USING ("accountId", "operationId")
    WHERE b."accountId" = NEW."accountId" AND b."operationId" <> NEW."operationId"
      AND o.status = 'COMMITTED'
  ) THEN
    RAISE EXCEPTION 'bootstrap already committed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_grant_reassignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."preparedVerifier" IS NULL OR NEW."reissued" OR NEW."consumedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'missing initial grant preparation' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['consumedAt','preparedVerifier','reissued','tokenHash'])
    IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['consumedAt','preparedVerifier','reissued','tokenHash'])
    OR (OLD."consumedAt" IS NOT NULL AND NEW."consumedAt" IS DISTINCT FROM OLD."consumedAt")
    OR (NEW."preparedVerifier" IS NOT NULL AND NEW."preparedVerifier" IS DISTINCT FROM OLD."preparedVerifier")
    OR (OLD."preparedVerifier" IS NOT NULL AND NEW."preparedVerifier" IS NULL
      AND NEW."consumedAt" IS NULL AND OLD."expiresAt" > clock_timestamp())
    OR ((NEW."tokenHash", NEW."reissued") IS DISTINCT FROM (OLD."tokenHash", OLD."reissued")
      AND NOT (OLD."preparedVerifier" IS NOT NULL AND NEW."preparedVerifier" IS NOT NULL
        AND OLD."consumedAt" IS NULL AND NEW."consumedAt" IS NULL
        AND NOT OLD."reissued" AND NEW."reissued" AND OLD."tokenHash" <> NEW."tokenHash"))
  THEN
    RAISE EXCEPTION 'immutable grant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
COMMIT;
