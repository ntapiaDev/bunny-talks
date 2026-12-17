import { sha256 } from '@noble/hashes/sha2.js';
import type { SessionDto, VaultReadState } from '@bunny-talks/contracts';
import type { Argon2idProvider, CryptographicRandomSource } from '@bunny-talks/crypto-backup';
import { generateVaultId } from '@bunny-talks/crypto-backup';
import { rewrapAccountVaultWithCredential } from '@bunny-talks/crypto-backup';
import { decodeFixedBase64Url, encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import type { PasswordChange } from '@bunny-talks/validation';
import { passwordChangeSchema, vaultReadStateSchema } from '@bunny-talks/validation';
import { descriptorForSalt } from '../auth/credential';
import { acceptsNewPassword } from '../auth/password-policy';

/** Internal preparation. The existing protected store owner confirms the candidate before submission. */
export async function prepareMobilePasswordChange(
  state: VaultReadState,
  session: Readonly<SessionDto>,
  input: { operationId: string; currentPassword: string; newPassword: string },
  options: {
    approved(password: string): boolean;
    journal: {
      read(expectedPublicationDigest?: string): Promise<PasswordChange | null>;
      retain(candidate: PasswordChange): Promise<void>;
    };
    random: CryptographicRandomSource;
    argon2: Argon2idProvider;
  },
) {
  const vault = vaultReadStateSchema.parse(state);
  const { currentPassword, newPassword, operationId } = input;
  const current = session.credentialDescriptor;
  if (
    session.deviceState !== 'authorized' ||
    session.accountId !== vault.account ||
    session.credentialRevision !== vault.cas.credentialRevision ||
    vault.envelopeCredentialRevision !== session.credentialRevision ||
    !acceptsNewPassword(newPassword) ||
    !options.approved(newPassword)
  )
    throw new Error('PASSWORD_CHANGE_NOT_ELIGIBLE');
  const bytes = decodeFixedBase64Url(
    vault.publicationBase64Url,
    Math.floor((vault.publicationBase64Url.length * 3) / 4),
  );
  if (!bytes || encodeBase64Url(sha256(bytes)) !== vault.publicationDigest)
    throw new Error('PASSWORD_CHANGE_PUBLICATION_MISMATCH');
  if (await options.journal.read(vault.publicationDigest))
    throw new Error('PASSWORD_CHANGE_PENDING');
  const descriptor = descriptorForSalt(await generateVaultId(options.random));
  const { publication, currentSecret, newSecret } = await rewrapAccountVaultWithCredential(
    bytes,
    vault,
    currentPassword,
    newPassword,
    { current: JSON.stringify(current), next: JSON.stringify(descriptor) },
    options.random,
    options.argon2,
  );
  try {
    const change = passwordChangeSchema.parse({
      request: {
        transportVersion: 1,
        account: vault.account,
        vaultId: vault.vaultId,
        operationId,
        expected: vault.cas,
        publicationBase64Url: encodeBase64Url(publication),
      },
      expectedPublicationDigest: vault.publicationDigest,
      expectedGeneration: vault.revisions.generation,
      candidateDigest: encodeBase64Url(sha256(publication)),
      descriptor,
    });
    if (!options.approved(newPassword)) throw new Error('PASSWORD_CHECK_REQUIRED');
    await options.journal.retain(change);
    if (!options.approved(newPassword)) throw new Error('PASSWORD_CHECK_REQUIRED');
    return {
      ...change,
      currentSecret: encodeBase64Url(currentSecret),
      newSecret: encodeBase64Url(newSecret),
    };
  } finally {
    currentSecret.fill(0);
    newSecret.fill(0);
  }
}
