import { z } from 'zod';

export const credentialDescriptorSchema = z.strictObject({
  version: z.literal(1),
  profile: z.literal('argon2id-64m-t3-p4-v19'),
  salt: z
    .string()
    .length(22)
    .regex(/^[A-Za-z0-9_-]{21}[AQgw]$/),
});
export type CredentialDescriptor = z.infer<typeof credentialDescriptorSchema>;

export const credentialSecretSchema = z
  .string()
  .length(43)
  .regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/);
export const operationUuidSchema = z
  .string()
  .length(36)
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
