import { createHmac, createSecretKey, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  equalFingerprints,
  fingerprintRequest,
  requireFingerprintKey,
} from '../../../src/vault/vault-request-fingerprint.js';

describe('protected repository request identity', () => {
  const key = createSecretKey(randomBytes(32));
  const keys = {
    activeKeyId: 'test-1',
    getKey: (id: string) => (id === 'test-1' ? key : undefined),
  };

  it.each(['initial-publication', 'ordinary-password-change'] as const)(
    'uses Node HMAC-SHA-256 over the %s V1 domain and exact tuple',
    (kind) => {
      const fields = ['operation', 'account', null, '1', 'candidate commitment'];
      const actual = fingerprintRequest(keys, 'test-1', kind, fields);
      expect(actual).toEqual(
        createHmac('sha256', key)
          .update(
            JSON.stringify([
              `bunny-talks/vault-operation/${kind}/fingerprint/v1`,
              'test-1',
              ...fields,
            ]),
          )
          .digest(),
      );
      expect(equalFingerprints(actual, fingerprintRequest(keys, 'test-1', kind, fields))).toBe(
        true,
      );
      expect(
        equalFingerprints(
          actual,
          fingerprintRequest(
            keys,
            'test-1',
            kind === 'initial-publication' ? 'ordinary-password-change' : 'initial-publication',
            fields,
          ),
        ),
      ).toBe(false);
      for (let index = 0; index < fields.length; index++) {
        const changed = [...fields];
        changed[index] = 'different';
        expect(equalFingerprints(actual, fingerprintRequest(keys, 'test-1', kind, changed))).toBe(
          false,
        );
      }
      expect(
        equalFingerprints(
          fingerprintRequest(keys, 'test-1', kind, ['a', 'bc']),
          fingerprintRequest(keys, 'test-1', kind, ['ab', 'c']),
        ),
      ).toBe(false);
      expect(equalFingerprints(actual, new Uint8Array(31))).toBe(false);
    },
  );

  it('fails closed on missing, short or invalid keys without including input in the error', () => {
    expect(() => requireFingerprintKey(keys, 'missing')).toThrow('KEY_UNAVAILABLE');
    expect(() =>
      fingerprintRequest(
        {
          activeKeyId: 'short',
          getKey: () => createSecretKey(randomBytes(31)),
        },
        'short',
        'ordinary-password-change',
        ['private-input'],
      ),
    ).toThrow(/^KEY_UNAVAILABLE$/);
    expect(() => requireFingerprintKey(keys, '')).toThrow('KEY_UNAVAILABLE');
    expect(() =>
      requireFingerprintKey(
        {
          activeKeyId: 'test-1',
          getKey: () => {
            throw new Error('private-provider-value');
          },
        },
        'test-1',
      ),
    ).toThrow(/^KEY_UNAVAILABLE$/);
  });
});
