import { describe, expect, it } from 'vitest';
import {
  installationLoginSchema,
  registrationAgeStatus,
  registrationCompleteSchema,
  registrationReceiptSchema,
  registrationRequestSchema,
  requireUniqueJsonKeys,
  syntheticRegistrationTermsVersion,
} from '../src/index.js';

const operationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const secret = 'A'.repeat(43);
const installation = `i1.${operationId}.${secret}`;
const descriptor = {
  version: 1,
  profile: 'argon2id-64m-t3-p4-v19',
  salt: 'A'.repeat(22),
};
const proof = { email: 'AlIcE@example.com', token: 'email-proof', installation };
const receipt = { ...proof, operationId, descriptor };
const complete = {
  ...receipt,
  credentialSecret: secret,
  birthDate: '2000-02-29',
  termsVersion: syntheticRegistrationTermsVersion,
};

describe('client-derived authentication DTOs', () => {
  it('accepts distinct request, mutation, and read DTOs without accepting the old bodies', () => {
    expect(
      registrationRequestSchema.parse({ email: proof.email, installationCommitment: secret }),
    ).toEqual({ email: proof.email, installationCommitment: secret });
    expect(registrationRequestSchema.safeParse({ email: proof.email }).success).toBe(false);
    expect(registrationCompleteSchema.parse(complete)).toEqual(complete);
    expect(registrationReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(registrationReceiptSchema.safeParse(complete).success).toBe(false);
    expect(
      registrationCompleteSchema.safeParse({
        email: proof.email,
        token: proof.token,
        password: 'old password',
      }).success,
    ).toBe(false);
  });

  it.each([
    { credentialSecret: secret + '=' },
    { credentialSecret: 'A'.repeat(42) + 'B' },
    { descriptor: { ...descriptor, version: 2 } },
    { descriptor: { ...descriptor, salt: 'A'.repeat(21) + 'B' } },
    { descriptor: { ...descriptor, parameter: 'unknown' } },
    { operationId: operationId.toUpperCase() },
    { installation: null },
    { password: 'old structure' },
  ])('refuses noncanonical or ambiguous inputs %#', (override) => {
    expect(registrationCompleteSchema.safeParse({ ...complete, ...override }).success).toBe(false);
  });

  it('compares civil dates using March 1 for a February 29 birth in a non-leap year', () => {
    expect(registrationAgeStatus('2008-02-29', '2026-02-28')).toBe('underage');
    expect(registrationAgeStatus('2008-02-29', '2026-03-01')).toBe('valid');
    expect(registrationAgeStatus('2008-12-18', '2026-12-18')).toBe('valid');
    expect(registrationAgeStatus('2008-12-19', '2026-12-18')).toBe('underage');
    expect(registrationAgeStatus('1900-02-29', '2026-12-18')).toBe('invalid');
    expect(registrationAgeStatus('2000-04-31', '2026-12-18')).toBe('invalid');
    expect(registrationAgeStatus('2026-12-19', '2026-12-18')).toBe('invalid');
  });

  it('requires a canonical installation proof for login', () => {
    const input = {
      email: proof.email,
      descriptor,
      credentialSecret: secret,
      candidates: {
        access: `a1.${operationId}.${secret}`,
        refresh: `f1.${operationId}.${'E'.repeat(43)}`,
        preparedAt: 1,
      },
    };
    expect(installationLoginSchema.safeParse(input).success).toBe(false);
    expect(installationLoginSchema.safeParse({ ...input, installation }).success).toBe(true);
    expect(
      installationLoginSchema.safeParse({ ...input, installation: installation + '\n' }).success,
    ).toBe(false);
  });
});

describe('strict JSON before deserialization', () => {
  it.each([
    '{"email":1,"email":1}',
    '{"descriptor":{"salt":"a","\\u0073alt":"b"}}',
    '{"list":[{"x":true,"x":false}]}',
    '{"descriptor":{"salt":"a",}}',
    '{"x":true} /* comment */',
  ])('refuses %s', (json) => {
    expect(() => requireUniqueJsonKeys(json)).toThrow('Invalid JSON body');
  });
  it('allows the same key in independent objects', () => {
    expect(() => requireUniqueJsonKeys('{"first":{"x":1},"second":{"x":2}}')).not.toThrow();
  });
});
