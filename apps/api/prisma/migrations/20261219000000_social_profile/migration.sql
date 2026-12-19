CREATE TABLE "SocialProfile" (
  "accountId" VARCHAR(128) PRIMARY KEY REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "nickname" VARCHAR(40) NOT NULL,
  "handle" VARCHAR(24) NOT NULL UNIQUE,
  "visibility" VARCHAR(7) NOT NULL CHECK ("visibility" IN ('public', 'private')),
  "gender" VARCHAR(10),
  "country" CHAR(2),
  "city" VARCHAR(80),
  CONSTRAINT "SocialProfile_handle_check" CHECK (
    char_length("handle") >= 3 AND "handle" COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  )
);

CREATE TABLE "ProfileAvailabilityBudget" (
  "key" CHAR(64) PRIMARY KEY,
  "startedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "hits" INTEGER NOT NULL CHECK ("hits" > 0)
);
CREATE INDEX "ProfileAvailabilityBudget_expiresAt_idx" ON "ProfileAvailabilityBudget"("expiresAt");
