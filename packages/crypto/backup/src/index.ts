export {
  createRecoveryKeyEnvelope,
  deriveRecoveryWrappingKey,
  encodeEnvelopePassword,
  generateMasterKey,
  generateRecoveryKey,
  generateVaultId,
  KeyEnvelopeError,
  openPasswordKeyEnvelope,
  openRecoveryKeyEnvelope,
  validatePasswordKeyEnvelope,
  validateRecoveryKeyEnvelope,
} from './key-envelopes.js';
export type {
  KeyEnvelopeContext,
  KeyEnvelopeErrorCode,
  KeyEnvelopeMetadata,
  KeyEnvelopeValidation,
  OpenKeyEnvelopeResult,
  StructuralKeyEnvelope,
} from './key-envelopes.js';
export type { CryptographicRandomSource } from './random-source.js';
export { AccountVaultError, validateAccountVault } from './account-vault-format.js';
export type {
  AccountVaultErrorCode,
  AccountVaultRevisions,
  ValidateAccountVaultResult,
} from './account-vault-format.js';
export {
  createAccountVault,
  openAccountVaultForAuthentication,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
  rewrapAccountVaultPassword,
  rewrapAccountVaultWithCredential,
} from './account-vault.js';
export type { AccountVaultAccess, OpenAccountVaultResult } from './account-vault.js';

export type { Argon2idParameters, Argon2idProvider } from './argon2-provider.js';
export { ARGON2ID_V1, nobleArgon2idProvider } from './argon2-provider.js';
export {
  evaluateInitialVaultPublication,
  evaluatePasswordVaultTransition,
} from './vault-publication-transition.js';
export { classifyVaultOperationReplay } from './vault-publication-transition.js';
export { deriveAuthenticationSecret } from './password-derivation.js';
export { decodeRecoveryPayloadV1, serializeRecoveryPayloadV1 } from './recovery-payload-v1.js';
export type { RecoveryPayloadV1 } from './recovery-payload-v1.js';
