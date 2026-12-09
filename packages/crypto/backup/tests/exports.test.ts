import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as base64url from '../src/base64url-encoding.js';
import * as root from '../src/index.js';

describe('backup package entry points', () => {
  it('keeps the root API and limits the dedicated Base64url entry to canonical encoding and fixed-length decoding', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { exports: Record<string, { types: string; import: string }> };

    expect(Object.keys(root).sort()).toEqual(
      [
        'ARGON2ID_V1',
        'nobleArgon2idProvider',
        'classifyVaultOperationReplay',
        'evaluateInitialVaultPublication',
        'evaluatePasswordVaultTransition',
        'KeyEnvelopeError',
        'AccountVaultError',
        'createAccountVault',
        'openAccountVaultWithPassword',
        'openAccountVaultWithRecoveryKey',
        'rewrapAccountVaultPassword',
        'validateAccountVault',
        'createPasswordKeyEnvelope',
        'createRecoveryKeyEnvelope',
        'deriveAuthenticationSecret',
        'derivePasswordWrappingKey',
        'deriveRecoveryWrappingKey',
        'encodeEnvelopePassword',
        'generateMasterKey',
        'generateRecoveryKey',
        'generateVaultId',
        'openPasswordKeyEnvelope',
        'openRecoveryKeyEnvelope',
        'validatePasswordKeyEnvelope',
        'validateRecoveryKeyEnvelope',
      ].sort(),
    );
    expect(manifest.exports).toEqual({
      '.': { types: './dist/index.d.ts', import: './dist/index.js' },
      './base64url': {
        types: './dist/base64url-encoding.d.ts',
        import: './dist/base64url-encoding.js',
      },
      './experimental': { types: './dist/experimental.d.ts', import: './dist/experimental.js' },
    });
    expect(Object.keys(base64url).sort()).toEqual(['decodeFixedBase64Url', 'encodeBase64Url']);
  });
});
