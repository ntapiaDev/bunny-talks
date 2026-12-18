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
  emailLanguage: z.enum(['fr', 'en']).optional(),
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

const civilDateSchema = z
  .string()
  .length(10)
  .refine((value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
    if (!match) return false;
    const [, y, m, d] = match;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return (
      year >= 1 &&
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  });

export function registrationAgeStatus(
  birthDate: string,
  referenceDay: string,
): 'valid' | 'invalid' | 'underage' {
  if (
    !civilDateSchema.safeParse(birthDate).success ||
    !civilDateSchema.safeParse(referenceDay).success ||
    birthDate > referenceDay
  )
    return 'invalid';
  const elapsedYears = Number(referenceDay.slice(0, 4)) - Number(birthDate.slice(0, 4));
  // In a non-leap year the first valid day after February 28 is March 1.
  const anniversaryReached = referenceDay.slice(5) >= birthDate.slice(5);
  return elapsedYears - (anniversaryReached ? 0 : 1) >= 18 ? 'valid' : 'underage';
}

export const syntheticRegistrationTermsVersion = 'qualification-1';

export const registrationDetailsFields = {
  birthDate: civilDateSchema,
  termsVersion: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(?![\s\S])/u),
};

export const registrationCompleteSchema = registrationReceiptSchema.extend({
  ...registrationDetailsFields,
  credentialSecret: credentialSecretSchema,
});

export const registrationRequestInputSchema = registrationRequestSchema.omit({
  installationCommitment: true,
});
export const registrationProofInputSchema = registrationPrepareSchema.pick({ token: true });
export const registrationRetryInputSchema = registrationProofInputSchema.extend({
  password: z.string(),
});
export const registrationCompleteInputSchema =
  registrationRetryInputSchema.extend(registrationDetailsFields);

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
