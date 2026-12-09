BEGIN;

ALTER TABLE "ReauthenticationGrant"
  ADD COLUMN "authenticationEpoch" BIGINT,
  ADD COLUMN "requestHash" BYTEA,
  ADD COLUMN "credentialHash" BYTEA,
  ADD COLUMN "preparedVerifier" VARCHAR(128),
  ADD COLUMN "descriptorSalt" BYTEA,
  ADD COLUMN "reissued" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "Grant_preparation_shape" CHECK (
    ("authenticationEpoch" IS NULL AND "requestHash" IS NULL AND "credentialHash" IS NULL
      AND "preparedVerifier" IS NULL AND "descriptorSalt" IS NULL AND NOT "reissued")
    OR ("authenticationEpoch" IS NOT NULL AND "authenticationEpoch" > 0
      AND "requestHash" IS NOT NULL AND octet_length("requestHash") = 32
      AND "credentialHash" IS NOT NULL AND octet_length("credentialHash") = 32
      AND "descriptorSalt" IS NOT NULL AND octet_length("descriptorSalt") = 16
      AND ("consumedAt" IS NULL OR "preparedVerifier" IS NULL))
  );
CREATE UNIQUE INDEX "Grant_v3_operation_key"
  ON "ReauthenticationGrant" ("accountId", "operationId") WHERE "authenticationEpoch" IS NOT NULL;
CREATE INDEX "Grant_preparation_expiry_idx"
  ON "ReauthenticationGrant" ("expiresAt") WHERE "preparedVerifier" IS NOT NULL;

CREATE OR REPLACE FUNCTION prevent_grant_reassignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."authenticationEpoch" IS NOT NULL AND
      (NEW."preparedVerifier" IS NULL OR NEW."reissued" OR NEW."consumedAt" IS NOT NULL) THEN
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
CREATE TRIGGER "Grant_initial_preparation" BEFORE INSERT ON "ReauthenticationGrant"
FOR EACH ROW EXECUTE FUNCTION prevent_grant_reassignment();

ALTER TABLE "VaultOperation" DROP CONSTRAINT "VaultOperation_fingerprint_version";
ALTER TABLE "VaultOperation" ADD CONSTRAINT "VaultOperation_fingerprint_version"
  CHECK ("fingerprintVersion" IN (1, 2)
    OR ("fingerprintVersion" = 3 AND kind = 'ordinary-password-change'));

COMMIT;
