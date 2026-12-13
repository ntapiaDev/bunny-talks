import { z } from 'zod';
import {
  credentialDescriptorSchema,
  credentialSecretSchema,
  operationUuidSchema,
} from './credential.schema.js';
import { installationTokenSchema } from './session.schema.js';
import {
  initialVaultPublicationSchema,
  publicationDigestSchema,
} from './vault-publication.schema.js';

const publication = z.strictObject({
  request: initialVaultPublicationSchema,
  candidateDigest: publicationDigestSchema,
});
const origin = {
  installation: installationTokenSchema,
  originSessionId: operationUuidSchema,
};

export const vaultBootstrapReceiptSchema = publication.extend(origin);

export const vaultBootstrapSchema = publication.extend({
  ...origin,
  descriptor: credentialDescriptorSchema,
  credentialSecret: credentialSecretSchema,
});

export type VaultBootstrapInput = z.infer<typeof vaultBootstrapSchema>;
export type VaultBootstrapReceiptInput = z.infer<typeof vaultBootstrapReceiptSchema>;
