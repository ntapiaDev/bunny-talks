import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { visit } from 'jsonc-parser';
import type { Argon2idProvider } from './argon2-provider.js';
import { ARGON2ID_V1 } from './argon2-provider.js';
import { decodeFixedBase64Url } from './base64url.js';
import { KeyEnvelopeError } from './key-envelope-error.js';

const encoder = new TextEncoder();
export const PASSWORD_WRAPPING_DOMAIN = 'bunny-talks/key-envelope/password/v1/wrapping-key';
const wrappingInfo = encoder.encode(PASSWORD_WRAPPING_DOMAIN);
const credentialInfo = encoder.encode('bunny-talks/authentication/v1/credential-secret');

export function encodeEnvelopePassword(password: string): Uint8Array {
  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    password.length > 1024 ||
    /[\uD800-\uDFFF]/u.test(password)
  )
    throw new KeyEnvelopeError('INVALID_INPUT');
  const bytes = encoder.encode(password);
  if (bytes.length > 1024) {
    bytes.fill(0);
    throw new KeyEnvelopeError('LIMIT_EXCEEDED');
  }
  return bytes;
}

/** Parses the credential descriptor itself, before JSON parsing could discard duplicate fields. */
export function credentialSaltV1(descriptor: string): Uint8Array {
  if (typeof descriptor !== 'string' || descriptor.length > 1024) {
    throw new KeyEnvelopeError('INVALID_INPUT');
  }
  const fields = new Set<string>();
  let objectStarted = false;
  const invalid = () => {
    throw new KeyEnvelopeError('INVALID_INPUT');
  };
  visit(
    descriptor,
    {
      onObjectBegin: () => {
        if (objectStarted) invalid();
        objectStarted = true;
      },
      onObjectProperty: (name) => {
        if (!['version', 'profile', 'salt'].includes(name) || fields.has(name)) invalid();
        fields.add(name);
      },
      onArrayBegin: invalid,
      onError: invalid,
    },
    { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false },
  );
  if (fields.size !== 3) throw new KeyEnvelopeError('INVALID_INPUT');
  let value: { version: unknown; profile: unknown; salt: unknown };
  try {
    value = JSON.parse(descriptor) as typeof value;
  } catch {
    throw new KeyEnvelopeError('INVALID_INPUT');
  }
  if (value.version !== 1 || value.profile !== 'argon2id-64m-t3-p4-v19') {
    throw new KeyEnvelopeError('UNSUPPORTED_FORMAT');
  }
  const salt = decodeFixedBase64Url(value.salt, 16);
  if (!salt) throw new KeyEnvelopeError('INVALID_INPUT');
  return salt;
}

/** A credential branch is requested only when the caller uses its validated salt for wrapping. */
export async function derivePasswordKeys(
  password: Uint8Array,
  salt: Uint8Array,
  provider: Argon2idProvider,
  includeCredential = false,
): Promise<{ wrappingKey: Uint8Array; credentialSecret: Uint8Array | undefined }> {
  let root: Uint8Array | undefined;
  let wrappingKey: Uint8Array | undefined;
  try {
    root = await provider.derive(password, salt, ARGON2ID_V1);
    if (
      !(root instanceof Uint8Array) ||
      root.length !== 32 ||
      root.buffer === password.buffer ||
      root.buffer === salt.buffer
    )
      throw new KeyEnvelopeError('CRYPTO_UNAVAILABLE');
    wrappingKey = hkdf(sha256, root, salt, wrappingInfo, 32);
    const credentialSecret = includeCredential
      ? hkdf(sha256, root, salt, credentialInfo, 32)
      : undefined;
    return { wrappingKey, credentialSecret };
  } catch {
    wrappingKey?.fill(0);
    throw new KeyEnvelopeError('CRYPTO_UNAVAILABLE');
  } finally {
    if (
      root instanceof Uint8Array &&
      root.buffer !== password.buffer &&
      root.buffer !== salt.buffer
    )
      root.fill(0);
  }
}
