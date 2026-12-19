import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import type { AuthenticatedContext } from '../../auth/authentication';
import type { authentication } from '../../auth/product-authentication';
import { openProductAuthentication } from '../../auth/product-authentication';
import type { BootstrapStoreContext } from './bootstrap-store-context';
import type {
  createInitialDeviceApplication,
  LocalBootstrapDiscovery,
} from './initial-device-application';

type ProductBootstrap = Pick<
  ReturnType<typeof createInitialDeviceApplication>,
  | 'inspectCurrentDevice'
  | 'initializeLocal'
  | 'activate'
  | 'abandonLocalAttempt'
  | 'recoverReceipt'
  | 'replayActivation'
>;
let application: Promise<ProductBootstrap> | undefined;

export function openProductBootstrap() {
  application ??= Promise.all([openProductAuthentication(), import('./initial-device-application')])
    .then(([auth, { createInitialDeviceApplication }]) => {
      if (!auth) throw new Error('First-device bootstrap is unavailable');
      return createInitialDeviceApplication(auth);
    })
    .catch((error: unknown) => {
      application = undefined;
      throw error;
    });
  return application;
}

async function generateProductBackup(account: string, device: string) {
  const [{ generateRecoveryKey, generateVaultId }, { expoCryptographicRandomSource }] =
    await Promise.all([
      import('@bunny-talks/crypto-backup'),
      import('../../shared/crypto/random-provider'),
    ]);
  const vaultId = await generateVaultId(expoCryptographicRandomSource);
  const key = await generateRecoveryKey(expoCryptographicRandomSource);
  return { context: { account, device, vaultId }, key };
}

type Verification = NonNullable<Awaited<ReturnType<typeof authentication.login>>>;
export type BootstrapDraft = {
  recoveryCode(): string | undefined;
  confirm(): ReturnType<typeof provisionProductDevice>;
};

type Discovery = Extract<LocalBootstrapDiscovery, { context: BootstrapStoreContext }>;
export type FirstDevicePhase = { draft: BootstrapDraft } | { discovery: Discovery };
export type DeviceAccess =
  | FirstDevicePhase
  | { notice: 'freshRequired' | 'ineligible' | 'localIdentityMissing' | 'unavailable' };

export function accessAfterDiscovery(
  local: LocalBootstrapDiscovery,
  session: ReturnType<typeof authentication.getSnapshot>['session'],
): DeviceAccess | undefined {
  if (session.status !== 'active') return;
  if (
    local.status === 'operation-prepared-or-uncertain' ||
    local.status === 'terminal-historical' ||
    ('context' in local && session.firstDeviceBootstrapEligible)
  )
    return { discovery: local };
  if (local.status === 'none') {
    if (session.deviceState === 'authorized') return { notice: 'localIdentityMissing' };
    return { notice: session.firstDeviceBootstrapEligible ? 'freshRequired' : 'ineligible' };
  }
  if (local.status === 'ready-without-operation' && session.deviceState === 'authorized') return;
  return { notice: 'unavailable' };
}

export async function inspectProductDevice(signal: AbortSignal) {
  const app = await openProductBootstrap();
  if (signal.aborted) return;
  return app.inspectCurrentDevice(false, () => {
    if (signal.aborted) throw new Error('Device inspection cancelled');
  });
}

export async function verifyProductLocalIdentity(
  expected: AuthenticatedContext,
  signal: AbortSignal,
  assertNeeded: () => void,
) {
  assertNeeded();
  const app = await openProductBootstrap();
  if (signal.aborted) return false;
  assertNeeded();
  const { local, accountId, deviceId, sessionId } = await app.inspectCurrentDevice(
    true,
    assertNeeded,
  );
  return (
    !signal.aborted &&
    accountId === expected.accountId &&
    deviceId === expected.deviceId &&
    sessionId === expected.sessionId &&
    (local.status === 'ready-without-operation' || local.status === 'terminal-historical')
  );
}

export async function prepareFirstDevice(
  verification: Verification,
  signal: AbortSignal,
  previous?: Awaited<ReturnType<typeof inspectProductDevice>>,
) {
  let retained = false;
  try {
    if (signal.aborted) return;
    const { accountId, deviceId } = verification.session;
    const observed =
      previous?.accountId === accountId && previous.deviceId === deviceId
        ? previous
        : await inspectProductDevice(signal);
    if (!observed || signal.aborted) return;
    if (observed.accountId !== accountId || observed.deviceId !== deviceId)
      throw new Error('First-device session changed during inspection');
    if (observed.local.status !== 'none') return { local: observed.local };

    const { context, key } = await generateProductBackup(accountId, deviceId);
    if (signal.aborted) {
      key.fill(0);
      return;
    }
    let submission: Verification | undefined = verification;
    function discard() {
      signal.removeEventListener('abort', discard);
      submission?.proof.discard();
      submission = undefined;
      key.fill(0);
    }
    signal.addEventListener('abort', discard, { once: true });
    retained = true;
    return {
      draft: {
        recoveryCode: () => submission && encodeBase64Url(key),
        async confirm() {
          const checked = submission;
          if (!checked || signal.aborted) return;
          const recoveryKey = Uint8Array.from(key);
          submission = undefined;
          discard();
          return provisionProductDevice({ verification: checked, context, recoveryKey, signal });
        },
      } satisfies BootstrapDraft,
    };
  } finally {
    if (!retained) verification.proof.discard();
  }
}

export function resumeProductDevice(
  context: BootstrapStoreContext,
  password: string,
  recoveryKey: Uint8Array,
  signal: AbortSignal,
) {
  return provisionProductDevice({ context, password, recoveryKey, signal });
}

/** Takes ownership of the recovery bytes. A new vault also needs the exact verified login. */
async function provisionProductDevice(
  input: {
    context: BootstrapStoreContext;
    recoveryKey: Uint8Array;
    signal: AbortSignal;
  } & (
    { password: string; verification?: never } | { verification: Verification; password?: never }
  ),
) {
  const { context, password, recoveryKey, signal, verification } = input;
  try {
    const app = await openProductBootstrap();
    if (signal.aborted) return;
    const opening = await app.initializeLocal(
      verification
        ? {
            context,
            signal,
            mode: 'create',
            recoveryKey: Uint8Array.from(recoveryKey),
            verifiedLogin: verification.proof,
          }
        : { context, signal, mode: 'resume-recovery', recoveryKey: Uint8Array.from(recoveryKey) },
    );
    try {
      if (signal.aborted) return;
      if (opening.activate) return await opening.activate(recoveryKey, context);
      if (password === undefined) throw new Error('Verified vault activation unavailable');
      return await app.activate({ password, recoveryKey, confirmedContext: context, signal });
    } finally {
      await app.abandonLocalAttempt();
    }
  } finally {
    verification?.proof.discard();
    recoveryKey.fill(0);
  }
}
