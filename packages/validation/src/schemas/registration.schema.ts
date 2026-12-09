import { z } from 'zod';
import {
  credentialDescriptorSchema,
  credentialSecretSchema,
  operationUuidSchema,
} from './credential.schema.js';
import { loginEmailSchema } from './email.schema.js';
import { installationTokenSchema } from './session.schema.js';

export const registrationRequestSchema = z.strictObject({
  email: loginEmailSchema,
  installationCommitment: credentialSecretSchema,
});

export const registrationPrepareSchema = z.strictObject({
  email: loginEmailSchema,
  token: z.string().min(1).max(128),
  installation: installationTokenSchema,
});

export const registrationReceiptSchema = registrationPrepareSchema.extend({
  descriptor: credentialDescriptorSchema,
  operationId: operationUuidSchema,
});

export const registrationCompleteSchema = registrationReceiptSchema.extend({
  credentialSecret: credentialSecretSchema,
});

export const registrationRequestResponseSchema = z.strictObject({ status: z.literal('accepted') });
export const registrationCompleteResponseSchema = z.strictObject({
  status: z.literal('account-created'),
});
export const registrationReceiptResponseSchema = registrationCompleteResponseSchema.or(
  z.strictObject({ status: z.enum(['missing', 'expired']) }),
);

export type RegistrationRequest = z.infer<typeof registrationRequestSchema>;
export type RegistrationPrepare = z.infer<typeof registrationPrepareSchema>;
export type RegistrationReceiptInput = z.infer<typeof registrationReceiptSchema>;
export type RegistrationComplete = z.infer<typeof registrationCompleteSchema>;
