BEGIN;

ALTER TABLE "PasswordCredential"
ADD COLUMN "scheme" VARCHAR(24) NOT NULL DEFAULT 'legacy-password',
ADD COLUMN "descriptorVersion" INTEGER,
ADD COLUMN "descriptorProfile" VARCHAR(32),
ADD COLUMN "descriptorSalt" BYTEA,
ADD CONSTRAINT "Credential_scheme_shape" CHECK (
  ("scheme" = 'legacy-password' AND "descriptorVersion" IS NULL
    AND "descriptorProfile" IS NULL AND "descriptorSalt" IS NULL)
  OR ("scheme" = 'client-derived-v1' AND "descriptorVersion" IS NOT DISTINCT FROM 1
    AND "descriptorProfile" IS NOT DISTINCT FROM 'argon2id-64m-t3-p4-v19'
    AND "descriptorSalt" IS NOT NULL AND octet_length("descriptorSalt") = 16)
);

ALTER TABLE "EmailRegistration"
ADD COLUMN "intentVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "installationCommitment" BYTEA,
ADD COLUMN "installationId" UUID,
ADD COLUMN "descriptorSalt" BYTEA,
ADD COLUMN "operationId" UUID,
ADD COLUMN "bootstrapDeviceId" UUID,
ADD COLUMN "bootstrapSessionId" UUID,
ADD CONSTRAINT "Registration_bootstrap_device_fkey"
  FOREIGN KEY ("accountId", "bootstrapDeviceId") REFERENCES "Device"("accountId", "id")
  ON DELETE RESTRICT ON UPDATE RESTRICT,
ADD CONSTRAINT "Registration_bootstrap_session_fkey"
  FOREIGN KEY ("accountId", "bootstrapSessionId", "bootstrapDeviceId")
  REFERENCES "Session"("accountId", "id", "deviceId") ON DELETE RESTRICT ON UPDATE RESTRICT,
ADD CONSTRAINT "Registration_intent_shape" CHECK (
  ("intentVersion" = 1 AND "installationCommitment" IS NULL AND "descriptorSalt" IS NULL AND "installationId" IS NULL
    AND "operationId" IS NULL AND "bootstrapDeviceId" IS NULL AND "bootstrapSessionId" IS NULL)
  OR ("intentVersion" = 2 AND "installationCommitment" IS NOT NULL
    AND octet_length("installationCommitment") = 32
    AND (("descriptorSalt" IS NULL AND "installationId" IS NULL)
      OR ("descriptorSalt" IS NOT NULL AND octet_length("descriptorSalt") = 16 AND "installationId" IS NOT NULL))
    AND (("completedAt" IS NULL AND "operationId" IS NULL
          AND "bootstrapDeviceId" IS NULL AND "bootstrapSessionId" IS NULL)
      OR ("completedAt" IS NOT NULL AND "descriptorSalt" IS NOT NULL
          AND "operationId" IS NOT NULL AND "bootstrapDeviceId" IS NOT NULL)))
);
CREATE UNIQUE INDEX "EmailRegistration_operationId_key" ON "EmailRegistration"("operationId");

CREATE OR REPLACE FUNCTION protect_email_registration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."completedAt" IS NOT NULL OR NEW."accountId" IS NOT NULL OR NEW."descriptorSalt" IS NOT NULL
      OR NEW."submissionState" NOT IN ('legacy', 'submitting')
      OR (NEW."intentVersion" = 2 AND NEW."submissionState" <> 'submitting') THEN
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
        AND e."verifiedAt" = NEW."completedAt" AND p."verifierUpdatedAt" IS NOT NULL
        AND (NEW."intentVersion" = 1 OR (
          OLD."descriptorSalt" IS NOT NULL AND p."scheme" = 'client-derived-v1'
          AND p."revision" = 1 AND p."descriptorSalt" = NEW."descriptorSalt"
          AND NEW."bootstrapSessionId" IS NULL AND EXISTS (
            SELECT 1 FROM "Device" d WHERE d."accountId" = NEW."accountId"
             AND d."id" = NEW."bootstrapDeviceId" AND d."installationId" = NEW."installationId"
             AND d."installationHash" IS NOT NULL
             AND d."pendingUntil" > NEW."completedAt" AND d."authorizedAt" IS NULL
             AND d."revokedAt" IS NULL
          )
        ))
    ) THEN
      RAISE EXCEPTION 'incomplete registration' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE "VaultOperation"
ADD COLUMN "fingerprintVersion" INTEGER NOT NULL DEFAULT 1,
ADD CONSTRAINT "VaultOperation_fingerprint_version" CHECK ("fingerprintVersion" IN (1, 2));
ALTER TABLE "InitialBootstrapOperation"
ADD COLUMN "originSessionId" UUID,
ADD CONSTRAINT "Bootstrap_origin_session_fkey"
  FOREIGN KEY ("accountId", "originSessionId", "deviceId")
  REFERENCES "Session"("accountId", "id", "deviceId") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE OR REPLACE FUNCTION protect_initial_bootstrap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  receipt "VaultOperation"%ROWTYPE;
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
  IF (receipt."fingerprintVersion" = 1 AND NEW."originSessionId" IS NOT NULL)
    OR (receipt."fingerprintVersion" = 2 AND NOT EXISTS (
      SELECT 1 FROM "EmailRegistration" r WHERE r."accountId" = NEW."accountId"
       AND r."bootstrapDeviceId" = NEW."deviceId" AND r."bootstrapSessionId" = NEW."originSessionId"
    )) THEN
    RAISE EXCEPTION 'invalid bootstrap origin' USING ERRCODE = '23514';
  END IF;
  IF receipt.status = 'COMMITTED' AND EXISTS (
    SELECT 1 FROM "InitialBootstrapOperation" b JOIN "VaultOperation" o
      USING ("accountId", "operationId")
    WHERE b."accountId" = NEW."accountId" AND o.status = 'COMMITTED'
  ) THEN
    RAISE EXCEPTION 'bootstrap already committed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
