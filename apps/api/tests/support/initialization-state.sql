SELECT json_build_object(
  'publications', (SELECT count(*) FROM "VaultPublication"),
  'operations', (SELECT count(*) FROM "VaultOperation"),
  'bindings', (SELECT count(*) FROM "InitialBootstrapOperation"),
  'vaults', (SELECT count(*) FROM "VaultState"),
  'devices', (SELECT count(*) FROM "Device" WHERE "authorizedAt" IS NOT NULL AND "revokedAt" IS NULL),
  'exact', (SELECT row_to_json(witness) FROM (
    SELECT o."accountId", o."operationId", o.kind, o.status,
           o."expectedStorageRevision"::text, o."expectedCredentialRevision"::text,
           o."resultStorageRevision"::text, o."resultCredentialRevision"::text,
           b."originSessionId", p."vaultId",
           translate(rtrim(encode(sha256(p.bytes), 'base64'), '='), '+/', '-_') AS digest,
           o."publicationDigest" = p.digest AND p.digest = sha256(p.bytes)
           AND v."storageRevision" = o."resultStorageRevision"
           AND r."bootstrapSessionId" = b."originSessionId" AND r."bootstrapDeviceId" = b."deviceId"
           AND r."installationId" = d."installationId" AND d."authorizedAt" IS NOT NULL AS bound
    FROM "VaultOperation" o JOIN "InitialBootstrapOperation" b USING ("accountId", "operationId")
    JOIN "EmailRegistration" r USING ("accountId")
    JOIN "Device" d ON d.id = b."deviceId" AND d."accountId" = o."accountId"
    JOIN "VaultState" v ON v."accountId" = o."accountId"
    JOIN "VaultPublication" p ON p.id = v."activePublicationId"
  ) witness)
);
