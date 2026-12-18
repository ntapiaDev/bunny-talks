import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { SessionDto, VaultReadState } from '@bunny-talks/contracts';
import {
  createAccountVault,
  deriveAuthenticationSecret,
  openAccountVaultWithPassword,
  openAccountVaultWithRecoveryKey,
} from '@bunny-talks/crypto-backup';
import { descriptorForSalt } from '../../../src/auth/credential';
import { passwordChangeMetadataKey } from '../../../src/vault/bootstrap/bootstrap-metadata-keys';
import {
  createPasswordChangeJournal,
  initializeLocalCryptoForQualification,
} from '../../../src/vault/bootstrap/local-crypto-initialization';
import { prepareMobilePasswordChange } from '../../../src/vault/prepare-password-change';
import { createNodeInitializationScenario } from './fixtures/local-initialization-scenario';
import { context as baseContext, password } from './fixtures/node-local-initialization';

async function exercisePasswordChange(
  scenario: Awaited<ReturnType<typeof createNodeInitializationScenario>>,
) {
  const { fixture, recoveryKey } = scenario;
  const context = { ...baseContext, device: randomUUID() };
  const descriptor = descriptorForSalt('AAAAAAAAAAAAAAAAAAAAAA');
  const ready = await initializeLocalCryptoForQualification(
    context,
    {
      mode: 'create',
      credentialDescriptor: JSON.stringify(descriptor),
      password,
      recoveryKey,
    },
    fixture,
  );
  const { publication } = ready.bootstrap;
  await expect(ready.storage.getMetadata(passwordChangeMetadataKey)).rejects.toThrow();
  await expect(ready.storage.setMetadata(passwordChangeMetadataKey, 'override')).rejects.toThrow();
  await ready.close();
  const originalRecovery = await openAccountVaultWithRecoveryKey(publication, recoveryKey, context);
  if (!originalRecovery.ok) throw new Error('Expected the original publication to open');
  const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('base64url');
  const state: VaultReadState = {
    transportVersion: 1,
    account: context.account,
    vaultId: context.vaultId,
    cryptographicFormatVersion: 1,
    publicationBase64Url: Buffer.from(publication).toString('base64url'),
    publicationDigest: digest(publication),
    revisions: { generation: 1, contentRevision: 1, passwordRevision: 1, recoveryRevision: 1 },
    cas: { storageRevision: '1', credentialRevision: '1' },
    envelopeCredentialRevision: '1',
  };
  const session: SessionDto = {
    accountId: context.account,
    sessionId: randomUUID(),
    deviceId: context.device,
    deviceState: 'authorized',
    expiresAt: '2099-12-16T12:00:00.000Z',
    firstDeviceBootstrapEligible: false,
    credentialRevision: '1',
    credentialDescriptor: descriptor,
  };
  const newPassword = 'Synthetic replacement 42 🔐';
  const input = { operationId: randomUUID(), currentPassword: password, newPassword };
  const journal = createPasswordChangeJournal(context, session, fixture);
  const derive = vi.fn(fixture.argon2.derive);
  const options = {
    journal,
    approved: (value: string) => value === newPassword,
    random: fixture.random,
    argon2: { derive },
  };
  await expect(
    prepareMobilePasswordChange(
      { ...state, cas: { ...state.cas, credentialRevision: '2' } },
      { ...session, credentialRevision: '2' },
      input,
      options,
    ),
  ).rejects.toThrow('PASSWORD_CHANGE_NOT_ELIGIBLE');
  // A separate publication for the same context and password can authenticate
  // on its own. It still cannot replace the publication witnessed by this device.
  const substitute = await createAccountVault(
    context,
    password,
    JSON.stringify(descriptor),
    recoveryKey,
    originalRecovery.plaintext,
    fixture.random,
    fixture.argon2,
  );
  const examined = await openAccountVaultWithRecoveryKey(substitute, recoveryKey, context);
  try {
    expect(examined).toMatchObject({ ok: true, plaintext: originalRecovery.plaintext });
    expect(digest(substitute)).not.toBe(state.publicationDigest);
    const original = JSON.parse(new TextDecoder().decode(publication));
    const other = JSON.parse(new TextDecoder().decode(substitute));
    expect(JSON.parse(other.content).nonce).not.toBe(JSON.parse(original.content).nonce);
    await expect(
      prepareMobilePasswordChange(
        {
          ...state,
          publicationBase64Url: Buffer.from(substitute).toString('base64url'),
          publicationDigest: digest(substitute),
        },
        session,
        input,
        options,
      ),
    ).rejects.toMatchObject({ code: 'STATE' });
  } finally {
    if (examined.ok) examined.plaintext.fill(0);
  }
  expect(derive).not.toHaveBeenCalled();
  expect(await journal.read()).toBeNull();
  const changed = await prepareMobilePasswordChange(state, session, input, options);
  const { currentSecret, newSecret, ...candidate } = changed;
  await expect(prepareMobilePasswordChange(state, session, input, options)).rejects.toThrow(
    'PASSWORD_CHANGE_PENDING',
  );
  const coldJournal = createPasswordChangeJournal(
    context,
    { ...session, credentialRevision: '2' },
    fixture,
  );
  expect(await coldJournal.read()).toEqual(candidate);
  await expect(
    journal.retain({ ...candidate, request: { ...candidate.request, operationId: randomUUID() } }),
  ).rejects.toThrow('STATE');
  await expect(
    createPasswordChangeJournal(context, { ...session, sessionId: randomUUID() }, fixture).read(),
  ).rejects.toThrow('STATE');
  const store = await fixture.openExistingStore();
  try {
    const raw = await store.getMetadata(passwordChangeMetadataKey);
    for (const secret of [password, newPassword, currentSecret, newSecret])
      expect(raw).not.toContain(secret);
  } finally {
    await store.close();
  }
  const credentialSecret = await deriveAuthenticationSecret(
    password,
    JSON.stringify(descriptor),
    fixture.argon2,
  );
  expect(currentSecret).toBe(Buffer.from(credentialSecret).toString('base64url'));
  credentialSecret.fill(0);
  const expected = await deriveAuthenticationSecret(
    newPassword,
    JSON.stringify(candidate.descriptor),
    fixture.argon2,
  );
  expect(newSecret).toBe(Buffer.from(expected).toString('base64url'));
  expected.fill(0);
  const next = Buffer.from(candidate.request.publicationBase64Url, 'base64url');
  expect(candidate.candidateDigest).toBe(digest(next));
  const original = JSON.parse(new TextDecoder().decode(publication));
  expect(JSON.parse(next.toString())).toMatchObject({
    header: original.header,
    content: original.content,
    recoveryEnvelope: original.recoveryEnvelope,
    manifest: { generation: 2 },
  });
  for (const opened of [
    await openAccountVaultWithPassword(next, newPassword, context, fixture.argon2),
    await openAccountVaultWithRecoveryKey(next, recoveryKey, context),
  ]) {
    expect(opened).toMatchObject({ ok: true, plaintext: originalRecovery.plaintext });
    if (opened.ok) opened.plaintext.fill(0);
  }
  originalRecovery.plaintext.fill(0);
}

it('retains the exact encrypted candidate in SQLCipher and preserves the recovery path', async () => {
  const scenario = await createNodeInitializationScenario();
  try {
    await exercisePasswordChange(scenario);
  } finally {
    await scenario.dispose();
  }
});
