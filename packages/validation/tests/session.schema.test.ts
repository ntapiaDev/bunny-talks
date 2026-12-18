import { describe, expect, it } from 'vitest';
import {
  sessionDtoSchema,
  sessionIssueReceiptSchema,
  sessionRenewSchema,
  sessionTokenSchema,
} from '../src/index.js';

const session = {
  accountId: 'account-fixture',
  sessionId: 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f',
  deviceId: 'd8c49125-e0fb-4a9e-bdc2-09c57ad4382a',
  deviceState: 'pending' as const,
  expiresAt: '2026-12-16T12:00:00.000Z',
};

const credentialDescriptor = {
  version: 1,
  profile: 'argon2id-64m-t3-p4-v19',
  salt: 'A'.repeat(22),
};

describe('shared login and session response contracts', () => {
  it('preserves a large PostgreSQL credential revision as a canonical decimal string', () => {
    const credentialRevision = '9007199254740993';
    expect(
      sessionDtoSchema.parse({
        ...session,
        firstDeviceBootstrapEligible: true,
        credentialRevision,
        credentialDescriptor,
      }),
    ).toEqual({
      ...session,
      firstDeviceBootstrapEligible: true,
      credentialRevision,
      credentialDescriptor,
    });
  });

  it.each(['0', '01', '-1', '9223372036854775808', 9007199254740992])(
    'rejects invalid or lossy credential revisions %#',
    (credentialRevision) => {
      expect(
        sessionDtoSchema.safeParse({
          ...session,
          firstDeviceBootstrapEligible: true,
          credentialRevision,
          credentialDescriptor,
        }).success,
      ).toBe(false);
    },
  );

  it('requires the current descriptor and an explicit bootstrap projection in the session snapshot', () => {
    expect(
      sessionDtoSchema.safeParse({
        ...session,
        credentialRevision: '1',
        firstDeviceBootstrapEligible: false,
      }).success,
    ).toBe(false);
    expect(
      sessionDtoSchema.safeParse({
        ...session,
        credentialRevision: '1',
        credentialDescriptor,
      }).success,
    ).toBe(false);
  });

  it('requires the strict public issuance receipt shape', () => {
    const receipt = { operationId: session.deviceId, generation: 1, session };
    expect(sessionIssueReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(
      sessionIssueReceiptSchema.safeParse({
        ...receipt,
        session: { ...session, firstDeviceBootstrapEligible: true },
      }).success,
    ).toBe(false);
    expect(
      sessionIssueReceiptSchema.safeParse({ ...receipt, sessionToken: 'fixture' }).success,
    ).toBe(false);
  });

  it('accepts the last PostgreSQL integer generation and rejects its successor', () => {
    const receipt = { operationId: session.deviceId, generation: 2_147_483_647, session };
    expect(sessionIssueReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(
      sessionIssueReceiptSchema.safeParse({ ...receipt, generation: receipt.generation + 1 })
        .success,
    ).toBe(false);
  });
});

it('separates installation, access and refresh roles and requires an exact operation pair', () => {
  const operation = session.sessionId;
  const access = `a1.${operation}.${'A'.repeat(43)}`;
  const refresh = `f1.${operation}.${'E'.repeat(43)}`;
  const installation = `i1.${session.deviceId}.${'I'.repeat(43)}`;
  const candidates = { access, refresh, preparedAt: 1 };
  expect(
    sessionRenewSchema.safeParse({ installation, refresh, generation: 1, candidates }).success,
  ).toBe(true);
  for (const invalid of [
    { ...candidates, access: refresh },
    { ...candidates, refresh: refresh.replace(operation, session.deviceId) },
    { ...candidates, refresh: refresh.slice(0, -1) + 'F' },
    { ...candidates, refresh: refresh.slice(0, -1) + '\n' },
    { ...candidates, refresh: refresh.replace(/E+$/, 'A'.repeat(43)) },
  ])
    expect(
      sessionRenewSchema.safeParse({ installation, refresh, generation: 1, candidates: invalid })
        .success,
    ).toBe(false);
  expect(sessionTokenSchema.safeParse(access).success).toBe(true);
  expect(sessionTokenSchema.safeParse(refresh).success).toBe(false);
  expect(sessionTokenSchema.safeParse(installation).success).toBe(false);
});
