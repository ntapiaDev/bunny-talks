import { z } from 'zod';
import type { SessionDto, SessionIssueReceipt } from '@bunny-talks/contracts';
import { credentialDescriptorSchema } from './credential.schema.js';
import { databaseRevisionSchema } from './vault-publication.schema.js';

const accountId = z.string().regex(/^[!-~]{1,128}$/);
const sessionId = z
  .uuid()
  .refine(
    (value) =>
      value === value.toLowerCase() &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value),
  );
const deviceId = sessionId;
const expiresAt = z.iso.datetime({ offset: false });
const sessionIdentityDtoSchema = z.strictObject({
  accountId,
  sessionId,
  deviceId,
  deviceState: z.enum(['pending', 'authorized']),
  expiresAt,
});

export const sessionDtoSchema = sessionIdentityDtoSchema.extend({
  firstDeviceBootstrapEligible: z.boolean(),
  credentialRevision: databaseRevisionSchema,
  credentialDescriptor: credentialDescriptorSchema,
}) satisfies z.ZodType<SessionDto>;

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
function opaqueToken(version: string) {
  return z
    .string()
    .length(83)
    .regex(new RegExp(`^(?:${version})\\.${uuid}\\.[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$`));
}
export const sessionTokenSchema = opaqueToken('a1');
export const accessCandidateSchema = sessionTokenSchema;
export const refreshTokenSchema = opaqueToken('f1');
export const installationTokenSchema = opaqueToken('i1');
export const maxSessionGeneration = 2_147_483_647;
const generation = z.number().int().min(1).max(maxSessionGeneration);
export const sessionCandidatesSchema = z
  .strictObject({
    access: accessCandidateSchema,
    refresh: refreshTokenSchema,
    preparedAt: z.number().int().min(0).max(8_640_000_000_000_000),
  })
  .refine(
    (value) =>
      value.access.split('.')[1] === value.refresh.split('.')[1] &&
      value.access.slice(-43) !== value.refresh.slice(-43),
  );

export const installationSchema = z.strictObject({ installation: installationTokenSchema });
const sessionRotationProofSchema = installationSchema.extend({
  refresh: refreshTokenSchema,
  generation,
});
export const sessionRenewSchema = sessionRotationProofSchema.extend({
  candidates: sessionCandidatesSchema,
});
export const sessionRecoverSchema = installationSchema.extend({
  candidates: sessionCandidatesSchema,
  previous: sessionRotationProofSchema.omit({ installation: true }).optional(),
});
export const sessionLogoutSchema = sessionRotationProofSchema.extend({ operationId: sessionId });
export const sessionIssueReceiptSchema = z.strictObject({
  operationId: sessionId,
  generation,
  session: sessionIdentityDtoSchema,
}) satisfies z.ZodType<SessionIssueReceipt>;
export const sessionRecoveryResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('committed'), receipt: sessionIssueReceiptSchema }),
  z.strictObject({ status: z.literal('missing') }),
  z.strictObject({ status: z.literal('candidates-expired') }),
  z.strictObject({ status: z.literal('superseded') }),
]);
export const sessionLogoutResponseSchema = z.strictObject({
  status: z.enum(['committed', 'missing']),
});

export type SessionRenew = z.infer<typeof sessionRenewSchema>;
export type SessionRecover = z.infer<typeof sessionRecoverSchema>;
export type SessionLogout = z.infer<typeof sessionLogoutSchema>;
