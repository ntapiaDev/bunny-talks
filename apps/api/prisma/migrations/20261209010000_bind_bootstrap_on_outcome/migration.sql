BEGIN;

-- Only old login bindings with no durable V2 outcome are provisional.
ALTER TABLE "EmailRegistration" DISABLE TRIGGER "EmailRegistration_lifecycle";
UPDATE "EmailRegistration" r SET "bootstrapSessionId" = NULL
WHERE r."bootstrapSessionId" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "VaultOperation" o
  WHERE o."accountId" = r."accountId" AND o.kind = 'initial-publication'
    AND o."fingerprintVersion" = 2
);
ALTER TABLE "EmailRegistration" ENABLE TRIGGER "EmailRegistration_lifecycle";

CREATE FUNCTION require_bootstrap_outcome_for_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."bootstrapSessionId" IS NOT NULL
    AND NEW."bootstrapSessionId" IS DISTINCT FROM OLD."bootstrapSessionId"
    AND NOT EXISTS (
      SELECT 1 FROM "InitialBootstrapOperation" b
      WHERE (b."accountId", b."deviceId", b."originSessionId") =
        (NEW."accountId", NEW."bootstrapDeviceId", NEW."bootstrapSessionId")
    ) THEN
    RAISE EXCEPTION 'bootstrap session requires a durable outcome' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "Registration_bootstrap_session_requires_outcome"
BEFORE UPDATE OF "bootstrapSessionId" ON "EmailRegistration"
FOR EACH ROW EXECUTE FUNCTION require_bootstrap_outcome_for_session();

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
  IF receipt."fingerprintVersion" = 1 THEN
    IF NEW."originSessionId" IS NOT NULL THEN
      RAISE EXCEPTION 'invalid bootstrap origin' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT * INTO registration FROM "EmailRegistration" r
      WHERE r."accountId" = NEW."accountId" AND r."bootstrapDeviceId" = NEW."deviceId"
        AND r."intentVersion" = 2;
    IF NOT FOUND OR NEW."originSessionId" IS NULL
      OR (registration."bootstrapSessionId" IS NOT NULL
        AND registration."bootstrapSessionId" <> NEW."originSessionId") THEN
      RAISE EXCEPTION 'invalid bootstrap origin' USING ERRCODE = '23514';
    END IF;
    IF registration."bootstrapSessionId" IS NULL THEN
      UPDATE "EmailRegistration" SET "bootstrapSessionId" = NEW."originSessionId"
        WHERE id = registration.id;
    END IF;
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

DROP TRIGGER "Bootstrap_immutable" ON "InitialBootstrapOperation";
CREATE TRIGGER "Bootstrap_immutable" BEFORE UPDATE OR DELETE ON "InitialBootstrapOperation"
FOR EACH ROW EXECUTE FUNCTION protect_initial_bootstrap();
CREATE TRIGGER "Bootstrap_bind_session" AFTER INSERT ON "InitialBootstrapOperation"
FOR EACH ROW EXECUTE FUNCTION protect_initial_bootstrap();

COMMIT;
