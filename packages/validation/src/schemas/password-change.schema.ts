import { z } from 'zod';
import { credentialDescriptorSchema, credentialSecretSchema } from './credential.schema.js';
import {
  ordinaryPasswordChangeSchema,
  publicationDigestSchema,
  vaultCryptoRevisionsSchema,
} from './vault-publication.schema.js';

export const passwordChangeSchema = z.strictObject({
  request: ordinaryPasswordChangeSchema,
  candidateDigest: publicationDigestSchema,
  expectedPublicationDigest: publicationDigestSchema,
  expectedGeneration: vaultCryptoRevisionsSchema.shape.generation,
  descriptor: credentialDescriptorSchema,
});
export const preparePasswordChangeSchema = passwordChangeSchema.extend({
  currentSecret: credentialSecretSchema,
  newSecret: credentialSecretSchema,
});
export const reissuePasswordChangeSchema = passwordChangeSchema.extend({
  currentSecret: credentialSecretSchema,
});
export type PasswordChange = z.infer<typeof passwordChangeSchema>;
