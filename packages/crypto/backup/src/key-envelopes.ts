import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { equalBytes } from '@noble/ciphers/utils.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import canonicalize from 'canonicalize';
import { visit } from 'jsonc-parser';
import type { Argon2idProvider } from './argon2-provider.js';
import { ARGON2ID_V1, nobleArgon2idProvider } from './argon2-provider.js';
import { decodeFixedBase64Url, encodeBase64Url as encode } from './base64url.js';
import type { KeyEnvelopeErrorCode } from './key-envelope-error.js';
import { KeyEnvelopeError } from './key-envelope-error.js';
import {
  derivePasswordKeys,
  encodeEnvelopePassword,
  PASSWORD_WRAPPING_DOMAIN,
} from './password-derivation.js';
import type { CryptographicRandomSource } from './random-source.js';

export type { KeyEnvelopeErrorCode } from './key-envelope-error.js';
export { KeyEnvelopeError } from './key-envelope-error.js';
export { encodeEnvelopePassword } from './password-derivation.js';
export interface KeyEnvelopeContext {
  readonly account: string;
  readonly vaultId: string;
}
export interface KeyEnvelopeMetadata extends KeyEnvelopeContext {
  readonly revision: number;
}
type Access = 'password' | 'recovery';
type Header = Readonly<
  KeyEnvelopeMetadata & {
    format: string;
    version: 1;
    access: Access;
    profile: string;
    domain: string;
    salt: string;
    nonce: string;
    outputBytes: 32;
    memoryKiB?: number;
    passes?: number;
    parallelism?: number;
    kdfVersion?: number;
  }
>;
export interface StructuralKeyEnvelope {
  readonly status: 'structural-only-unauthenticated';
  readonly header: Header;
  readonly ciphertext: string;
}
export type KeyEnvelopeValidation =
  | { readonly ok: true; readonly envelope: StructuralKeyEnvelope }
  | { readonly ok: false; readonly code: KeyEnvelopeErrorCode };
export type OpenKeyEnvelopeResult =
  | { readonly ok: true; readonly masterKey: Uint8Array }
  | { readonly ok: false; readonly code: KeyEnvelopeErrorCode };

const encoder = new TextEncoder();
const maximumBytes = 2048;
const commonFields = [
  'account',
  'vaultId',
  'revision',
  'format',
  'version',
  'access',
  'profile',
  'domain',
  'salt',
  'nonce',
  'outputBytes',
];
const passwordFields = ['memoryKiB', 'passes', 'parallelism', 'kdfVersion'];
const recoveryDomain = 'bunny-talks/key-envelope/recovery/v1/wrapping-key';
const domain = (access: Access) =>
  access === 'password' ? PASSWORD_WRAPPING_DOMAIN : recoveryDomain;
const passwordParameters = {
  memoryKiB: ARGON2ID_V1.memoryKiB,
  passes: ARGON2ID_V1.passes,
  parallelism: ARGON2ID_V1.parallelism,
  kdfVersion: ARGON2ID_V1.version,
};
const profile = (access: Access) =>
  access === 'password'
    ? 'argon2id-64m-t3-p4-hkdf-sha256-xchacha20poly1305-v1'
    : 'hkdf-sha256-xchacha20poly1305-v1';
const fail = (code: KeyEnvelopeErrorCode): never => {
  throw new KeyEnvelopeError(code);
};

function canonical(value: unknown): string {
  let result: string | undefined;
  try {
    result = canonicalize(value);
  } catch {
    return fail('CRYPTO_UNAVAILABLE');
  }
  if (typeof result !== 'string') return fail('CRYPTO_UNAVAILABLE');
  return result;
}
function decode(value: unknown, length: number): Uint8Array {
  return decodeFixedBase64Url(value, length) ?? fail('INVALID_INPUT');
}
function copy(bytes: Uint8Array, length: number): Uint8Array {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== length) return fail('INVALID_INPUT');
  return Uint8Array.from(bytes);
}
export function snapshotKeyEnvelopeContext(value: KeyEnvelopeContext): KeyEnvelopeContext {
  if (!value || typeof value !== 'object') return fail('INVALID_INPUT');
  const account = value.account;
  const vaultId = value.vaultId;
  // Account references are opaque printable ASCII, never trimmed or normalized.
  if (typeof account !== 'string' || !/^[!-~]{1,128}$/.test(account)) return fail('INVALID_INPUT');
  decode(vaultId, 16);
  return { account, vaultId };
}
export async function fillRandomBytes(
  length: number,
  random: CryptographicRandomSource,
): Promise<Uint8Array> {
  const bytes = new Uint8Array(length);
  try {
    if (!random || typeof random.fill !== 'function') return fail('CRYPTO_UNAVAILABLE');
    await random.fill(bytes);
    if (bytes.byteLength !== length) return fail('CRYPTO_UNAVAILABLE');
    return bytes.slice();
  } catch {
    return fail('CRYPTO_UNAVAILABLE');
  } finally {
    if (bytes.byteLength > 0) bytes.fill(0);
  }
}
export const generateMasterKey = (random: CryptographicRandomSource): Promise<Uint8Array> =>
  fillRandomBytes(32, random);
export const generateRecoveryKey = (random: CryptographicRandomSource): Promise<Uint8Array> =>
  fillRandomBytes(32, random);
export async function generateVaultId(random: CryptographicRandomSource): Promise<string> {
  return encode(await fillRandomBytes(16, random));
}
/** Returned key is sensitive and belongs to the caller. No input buffer is mutated. */
export async function derivePasswordWrappingKey(
  password: string,
  salt: Uint8Array,
  provider: Argon2idProvider = nobleArgon2idProvider,
): Promise<Uint8Array> {
  const bytes = encodeEnvelopePassword(password);
  let snapshot: Uint8Array | undefined;
  try {
    snapshot = copy(salt, 16);
    return (await derivePasswordKeys(bytes, snapshot, provider)).wrappingKey;
  } finally {
    bytes.fill(0);
    snapshot?.fill(0);
  }
}
export function deriveRecoveryWrappingKey(recoveryKey: Uint8Array, salt: Uint8Array): Uint8Array {
  const key = copy(recoveryKey, 32);
  let snapshot: Uint8Array | undefined;
  try {
    snapshot = copy(salt, 16);
    return hkdf(sha256, key, snapshot, encoder.encode(recoveryDomain), 32);
  } catch (error) {
    if (error instanceof KeyEnvelopeError) throw error;
    return fail('CRYPTO_UNAVAILABLE');
  } finally {
    key.fill(0);
    snapshot?.fill(0);
  }
}
function aad(header: Header): Uint8Array {
  return encoder.encode(`bunny-talks/key-envelope/${header.access}/v1/aad\n${canonical(header)}`);
}
async function create(
  access: Access,
  masterKey: Uint8Array,
  secret: string | Uint8Array,
  metadata: KeyEnvelopeMetadata,
  random: CryptographicRandomSource,
  provider: Argon2idProvider = nobleArgon2idProvider,
  verification?: { credentialSalt: Uint8Array | undefined },
): Promise<{ envelope: Uint8Array; credentialSecret: Uint8Array | undefined }> {
  const master = copy(masterKey, 32);
  let secretBytes: Uint8Array | undefined;
  let key: Uint8Array | undefined;
  let credentialSecret: Uint8Array | undefined;
  try {
    const expected = snapshotKeyEnvelopeContext(metadata);
    const revision = metadata.revision;
    if (!Number.isSafeInteger(revision) || revision < 1) return fail('INVALID_INPUT');
    secretBytes =
      access === 'password'
        ? encodeEnvelopePassword(secret as string)
        : copy(secret as Uint8Array, 32);
    const salt = verification?.credentialSalt ?? (await fillRandomBytes(16, random));
    const nonce = await fillRandomBytes(24, random);
    const header: Header = {
      ...expected,
      revision,
      format: `bunny-${access}-key-envelope`,
      version: 1,
      access,
      profile: profile(access),
      domain: domain(access),
      salt: encode(salt),
      nonce: encode(nonce),
      outputBytes: 32,
      ...(access === 'password' ? passwordParameters : {}),
    };
    if (access === 'password') {
      ({ wrappingKey: key, credentialSecret } = await derivePasswordKeys(
        secretBytes,
        salt,
        provider,
        verification?.credentialSalt !== undefined,
      ));
    } else {
      key = deriveRecoveryWrappingKey(secretBytes, salt);
    }
    const ciphertext = xchacha20poly1305(key, nonce, aad(header)).encrypt(master);
    const envelope = encoder.encode(canonical({ ciphertext: encode(ciphertext), header }));
    if (verification) {
      const validated = validatePasswordKeyEnvelope(envelope);
      if (!validated.ok) return fail(validated.code);
      const serialized = validated.envelope;
      if (
        serialized.header.account !== expected.account ||
        serialized.header.vaultId !== expected.vaultId ||
        serialized.header.revision !== revision ||
        serialized.header.salt !== encode(salt)
      )
        return fail('CONTEXT_MISMATCH');
      const recovered = decrypt(serialized, key);
      try {
        if (!equalBytes(recovered, master)) return fail('AUTHENTICATION_FAILED');
      } finally {
        recovered.fill(0);
      }
    }
    return { envelope, credentialSecret };
  } catch (error) {
    credentialSecret?.fill(0);
    if (error instanceof KeyEnvelopeError) throw error;
    return fail('CRYPTO_UNAVAILABLE');
  } finally {
    master.fill(0);
    secretBytes?.fill(0);
    key?.fill(0);
  }
}
export async function createPasswordKeyEnvelope(
  masterKey: Uint8Array,
  password: string,
  metadata: KeyEnvelopeMetadata,
  random: CryptographicRandomSource,
  provider: Argon2idProvider = nobleArgon2idProvider,
): Promise<Uint8Array> {
  return (await create('password', masterKey, password, metadata, random, provider)).envelope;
}

/** Reopens the serialized envelope immediately using the same operation's wrapping key. */
export function createVerifiedPasswordKeyEnvelope(
  masterKey: Uint8Array,
  password: string,
  metadata: KeyEnvelopeMetadata,
  random: CryptographicRandomSource,
  provider: Argon2idProvider,
  credentialSalt?: Uint8Array,
) {
  return create('password', masterKey, password, metadata, random, provider, { credentialSalt });
}

export async function createRecoveryKeyEnvelope(
  masterKey: Uint8Array,
  recoveryKey: Uint8Array,
  metadata: KeyEnvelopeMetadata,
  random: CryptographicRandomSource,
): Promise<Uint8Array> {
  return (await create('recovery', masterKey, recoveryKey, metadata, random)).envelope;
}
function validate(input: Uint8Array, access: Access): KeyEnvelopeValidation {
  try {
    if (!(input instanceof Uint8Array)) return fail('INVALID_ENVELOPE');
    if (input.length > maximumBytes) return fail('LIMIT_EXCEEDED');
    const snapshot = input.slice();
    if (snapshot[0] === 239 && snapshot[1] === 187 && snapshot[2] === 191)
      return fail('INVALID_ENVELOPE');
    if (typeof TextDecoder !== 'function') return fail('CRYPTO_UNAVAILABLE');
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(snapshot);
    const stack: Set<string>[] = [];
    const allowedHeader = new Set([
      ...commonFields,
      ...(access === 'password' ? passwordFields : []),
    ]);
    visit(
      text,
      {
        onObjectBegin: () => {
          if (stack.length >= 2) fail('LIMIT_EXCEEDED');
          stack.push(new Set());
        },
        onObjectEnd: () => {
          stack.pop();
        },
        onObjectProperty: (name) => {
          const names = stack[stack.length - 1];
          if (
            !names ||
            names.has(name) ||
            !(stack.length === 1
              ? ['header', 'ciphertext'].includes(name)
              : allowedHeader.has(name))
          )
            fail('INVALID_ENVELOPE');
          names!.add(name);
        },
        onArrayBegin: () => fail('INVALID_ENVELOPE'),
        onError: () => fail('INVALID_ENVELOPE'),
      },
      { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false },
    );
    const value = JSON.parse(text) as { header?: Header; ciphertext?: unknown };
    if (
      !value ||
      typeof value !== 'object' ||
      Object.keys(value).length !== 2 ||
      !value.header ||
      typeof value.header !== 'object' ||
      Array.isArray(value.header)
    )
      return fail('INVALID_ENVELOPE');
    const header = value.header;
    if (Object.keys(header).length !== allowedHeader.size) return fail('INVALID_ENVELOPE');
    if (
      header.version !== 1 ||
      header.format !== `bunny-${access}-key-envelope` ||
      header.access !== access ||
      header.profile !== profile(access) ||
      header.domain !== domain(access)
    )
      return fail('UNSUPPORTED_FORMAT');
    snapshotKeyEnvelopeContext(header);
    if (!Number.isSafeInteger(header.revision) || header.revision < 1 || header.outputBytes !== 32)
      return fail('INVALID_ENVELOPE');
    if (
      access === 'password' &&
      (header.memoryKiB !== passwordParameters.memoryKiB ||
        header.passes !== passwordParameters.passes ||
        header.parallelism !== passwordParameters.parallelism ||
        header.kdfVersion !== passwordParameters.kdfVersion)
    )
      return fail('INVALID_ENVELOPE');
    decode(header.salt, 16);
    decode(header.nonce, 24);
    decode(value.ciphertext, 48);
    if (canonical(value) !== text) return fail('INVALID_ENVELOPE');
    return {
      ok: true,
      envelope: Object.freeze({
        status: 'structural-only-unauthenticated',
        header: Object.freeze({ ...header }),
        ciphertext: value.ciphertext as string,
      }),
    };
  } catch (error) {
    if (error instanceof KeyEnvelopeError)
      return { ok: false, code: error.code === 'INVALID_INPUT' ? 'INVALID_ENVELOPE' : error.code };
    if (error instanceof SyntaxError || error instanceof TypeError)
      return { ok: false, code: 'INVALID_ENVELOPE' };
    return { ok: false, code: 'CRYPTO_UNAVAILABLE' };
  }
}
export const validatePasswordKeyEnvelope = (input: Uint8Array): KeyEnvelopeValidation =>
  validate(input, 'password');
export const validateRecoveryKeyEnvelope = (input: Uint8Array): KeyEnvelopeValidation =>
  validate(input, 'recovery');

function decrypt({ header, ciphertext }: StructuralKeyEnvelope, key: Uint8Array): Uint8Array {
  try {
    return xchacha20poly1305(key, decode(header.nonce, 24), aad(header)).decrypt(
      decode(ciphertext, 48),
    );
  } catch (error) {
    // Version-pinned Noble 2.4.0 exposes no typed authentication failure.
    if (error instanceof Error && error.message === 'invalid tag')
      return fail('AUTHENTICATION_FAILED');
    return fail('CRYPTO_UNAVAILABLE');
  }
}
async function open(
  access: Access,
  input: Uint8Array,
  secret: string | Uint8Array,
  expectedContext: KeyEnvelopeContext,
  provider: Argon2idProvider = nobleArgon2idProvider,
  credential?: { salt: string; secret?: Uint8Array },
): Promise<OpenKeyEnvelopeResult> {
  let secretBytes: Uint8Array | undefined;
  let key: Uint8Array | undefined;
  let credentialSecret: Uint8Array | undefined;
  try {
    const validation = validate(input, access);
    if (!validation.ok) return validation;
    const expected = snapshotKeyEnvelopeContext(expectedContext);
    const { header } = validation.envelope;
    if (expected.account !== header.account || expected.vaultId !== header.vaultId)
      return fail('CONTEXT_MISMATCH');
    if (credential && (access !== 'password' || header.salt !== credential.salt))
      return fail('CONTEXT_MISMATCH');
    secretBytes =
      access === 'password'
        ? encodeEnvelopePassword(secret as string)
        : copy(secret as Uint8Array, 32);
    const salt = decode(header.salt, 16);
    if (access === 'password') {
      ({ wrappingKey: key, credentialSecret } = await derivePasswordKeys(
        secretBytes,
        salt,
        provider,
        credential !== undefined,
      ));
    } else {
      key = deriveRecoveryWrappingKey(secretBytes, salt);
    }
    const masterKey = decrypt(validation.envelope, key);
    if (credential && credentialSecret) {
      credential.secret = credentialSecret;
      credentialSecret = undefined;
    }
    return { ok: true, masterKey };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof KeyEnvelopeError ? error.code : 'CRYPTO_UNAVAILABLE',
    };
  } finally {
    key?.fill(0);
    credentialSecret?.fill(0);
    secretBytes?.fill(0);
  }
}
export function openPasswordKeyEnvelope(
  input: Uint8Array,
  password: string,
  expectedContext: KeyEnvelopeContext,
  provider: Argon2idProvider = nobleArgon2idProvider,
): Promise<OpenKeyEnvelopeResult> {
  return open('password', input, password, expectedContext, provider);
}
/** Internal handoff of the authentication branch from the verified envelope salt. */
export function openPasswordKeyEnvelopeForAuthentication(
  input: Uint8Array,
  password: string,
  expectedContext: KeyEnvelopeContext,
  provider: Argon2idProvider,
  credential: { salt: string; secret?: Uint8Array },
): Promise<OpenKeyEnvelopeResult> {
  return open('password', input, password, expectedContext, provider, credential);
}
export function openRecoveryKeyEnvelope(
  input: Uint8Array,
  recoveryKey: Uint8Array,
  expectedContext: KeyEnvelopeContext,
): Promise<OpenKeyEnvelopeResult> {
  return open('recovery', input, recoveryKey, expectedContext);
}
