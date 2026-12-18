ALTER TABLE "Account"
  ADD COLUMN "birthDate" DATE,
  ADD COLUMN "termsVersion" VARCHAR(64),
  ADD COLUMN "termsAcceptedAt" TIMESTAMPTZ(3),
  ADD CONSTRAINT "Account_registration_details_check" CHECK (
    ("birthDate" IS NULL AND "termsVersion" IS NULL AND "termsAcceptedAt" IS NULL)
    OR
    ("birthDate" IS NOT NULL AND "termsVersion" IS NOT NULL AND "termsAcceptedAt" IS NOT NULL)
  );
