import { describe, expect, it } from 'vitest';
import {
  initialDeviceQualificationReducer,
  initialDeviceQualificationState,
} from '../../../qualification/android/initialization/initial-device-qualification-state';
import {
  codeOf,
  failureLabel,
  storeCloseFailure,
} from '../../../qualification/initialization/initial-device-qualification-diagnostics';
import { SessionWorkflowError } from '../../../src/auth/sessions/session-workflow';
import { ApplicationHttpError } from '../../../src/shared/http/application-http';
import { validBootstrapVaultId } from '../../../src/vault/bootstrap/bootstrap-store-context';
import { InitialDeviceStoreCloseError } from '../../../src/vault/bootstrap/local-store-close-error';

const identity = {
  accountId: 'synthetic-account',
  deviceId: 'synthetic-device',
  sessionId: 'synthetic-session',
  deviceState: 'pending' as const,
  firstDeviceBootstrapEligible: true,
  credentialRevision: '1',
  credentialDescriptor: {
    version: 1,
    profile: 'argon2id-64m-t3-p4-v19',
    salt: 'A'.repeat(22),
  } as const,
  expiresAt: '2099-12-16T12:00:00.000Z',
};
const localContext = {
  account: identity.accountId,
  device: identity.deviceId,
  vaultId: 'AQEBAQEBAQEBAQEBAQEBAQ',
};

describe('initial-device qualification diagnostics', () => {
  it('renders only the nine HTTP categories and the explicitly displayable status codes', () => {
    const categories = [
      ['configuration', 'HTTP_CONFIGURATION'],
      ['request', 'HTTP_REQUEST'],
      ['cancelled', 'HTTP_CANCELLED'],
      ['network', 'HTTP_NETWORK'],
      ['timeout', 'HTTP_TIMEOUT'],
      ['redirect', 'HTTP_REDIRECT'],
      ['response', 'HTTP_RESPONSE'],
      ['size', 'HTTP_SIZE'],
    ] as const;
    for (const [kind, label] of categories) {
      expect(codeOf(new ApplicationHttpError(kind, 503))).toBe(label);
    }
    for (const status of [400, 401, 403, 404, 405, 413, 415, 422, 429, 500, 503]) {
      expect(codeOf(new ApplicationHttpError('status', status))).toBe(`HTTP_STATUS ${status}`);
    }
    for (const status of [undefined, 200, 307, 408, 418, 501, 503.5, 600, NaN]) {
      expect(codeOf(new ApplicationHttpError('status', status))).toBe('HTTP_STATUS');
    }
    const spoofedStatus = Object.assign(new ApplicationHttpError('status'), { status: '503' });
    expect(codeOf(spoofedStatus)).toBe('HTTP_STATUS');
  });

  it('rejects unknown codes, lookalikes, arbitrary strings and untrusted close failures', () => {
    const foreign = [
      'SESSION_MISMATCH',
      new Error('SESSION_MISMATCH'),
      { code: 'SESSION_MISMATCH' },
      { kind: 'network' },
      Object.assign(new Error(), { code: 'SESSION_MISMATCH_EXTRA' }),
      Object.assign(new Error(), { code: 'UNLISTED_SYNTHETIC_VALUE' }),
      Object.assign(new Error(), { code: storeCloseFailure }),
      Object.assign(new ApplicationHttpError('status', 503), { kind: 'constructor' }),
    ];
    for (const value of foreign) expect(codeOf(value)).toBe('QUALIFICATION_ACTION_FAILED');
    expect(codeOf(new SessionWorkflowError('SESSION_MISMATCH'))).toBe('SESSION_MISMATCH');
    expect(codeOf(new SessionWorkflowError('LOGIN_REFUSED'))).toBe('LOGIN_REFUSED');
    expect(codeOf(new SessionWorkflowError('LOGIN_REPLAY_MISMATCH'))).toBe('LOGIN_REPLAY_MISMATCH');
    expect(codeOf(new SessionWorkflowError('LOGIN_REPLAY_REFUSED'))).toBe('LOGIN_REPLAY_REFUSED');
  });

  it('distinguishes a failed validation from later failures and gives uncertain closure priority', () => {
    const validation = {
      step: 'session-validation',
      sessionStep: 'authenticated-request',
    } as const;
    expect(failureLabel('HTTP_NETWORK', validation)).toBe(
      'Requête HTTP authentifiée · HTTP_NETWORK',
    );
    expect(failureLabel('UNAVAILABLE', { step: 'local-crypto' })).toBe(
      'Initialisation cryptographique locale · UNAVAILABLE',
    );
    expect(failureLabel('ACCESS', { step: 'local-crypto' })).toBe(
      'Initialisation cryptographique locale · ACCESS',
    );
    expect(failureLabel(codeOf(new InitialDeviceStoreCloseError()), validation)).toBe(
      storeCloseFailure,
    );
  });
});

function stateWithLocalContext() {
  return {
    ...initialDeviceQualificationState,
    account: identity.accountId,
    device: identity.deviceId,
    vaultId: localContext.vaultId,
    sessionStatus: 'active' as const,
    discoveryStatus: 'ready-without-operation' as const,
  };
}

describe('initial-device qualification screen state', () => {
  it('restores account and device from explicit persisted-session validation after a remount', () => {
    const remounted = { ...initialDeviceQualificationState };
    const active = initialDeviceQualificationReducer(remounted, {
      type: 'session-validation-result',
      value: { status: 'active', session: { ...identity } },
    });
    expect(active).toMatchObject({
      account: identity.accountId,
      device: identity.deviceId,
      sessionStatus: 'active',
    });
    expect(active.vaultId).toBe('');
  });

  it.each(['none', 'issuance-pending', 'logout-pending', 'invalid'] as const)(
    'clears old account, device and vault after session result %s',
    (status) => {
      const updated = initialDeviceQualificationReducer(stateWithLocalContext(), {
        type: 'session-validation-result',
        value:
          status === 'invalid'
            ? { status, session: identity }
            : status === 'issuance-pending'
              ? { status, operation: 'login' }
              : { status },
      });
      expect(updated).toMatchObject({
        account: '',
        device: '',
        vaultId: '',
        sessionStatus: status,
        discoveryStatus: undefined,
      });
    },
  );

  it('clears persisted identity when explicit validation fails unexpectedly', () => {
    const updated = initialDeviceQualificationReducer(stateWithLocalContext(), {
      type: 'session-validation-failed',
    });
    expect(updated).toMatchObject({
      account: '',
      device: '',
      vaultId: '',
      sessionStatus: 'unavailable',
      discoveryStatus: undefined,
    });
  });

  it('populates all context fields from discovery and preserves a matching context on validation', () => {
    const discovered = initialDeviceQualificationReducer(initialDeviceQualificationState, {
      type: 'discovery-result',
      value: { status: 'ready-without-operation', context: localContext },
    });
    expect(discovered).toMatchObject({ ...localContext, sessionStatus: 'not-checked' });

    const validated = initialDeviceQualificationReducer(discovered, {
      type: 'session-validation-result',
      value: { status: 'active', session: { ...identity } },
    });
    expect(validated).toMatchObject({ ...localContext, sessionStatus: 'active' });
  });

  it.each(['none', 'partial', 'divergent', 'unavailable'] as const)(
    'clears a stale vault after discovery reports %s while retaining a validated session identity',
    (status) => {
      const updated = initialDeviceQualificationReducer(stateWithLocalContext(), {
        type: 'discovery-result',
        value: { status },
      });
      expect(updated).toMatchObject({
        account: identity.accountId,
        device: identity.deviceId,
        vaultId: '',
        sessionStatus: 'active',
        discoveryStatus: status,
      });
    },
  );

  it('does not keep a validated session after discovery reveals a different account/device context', () => {
    const updated = initialDeviceQualificationReducer(stateWithLocalContext(), {
      type: 'discovery-result',
      value: {
        status: 'ready-without-operation',
        context: {
          account: 'different-account',
          device: 'different-device',
          vaultId: localContext.vaultId,
        },
      },
    });
    expect(updated).toMatchObject({
      account: 'different-account',
      device: 'different-device',
      vaultId: '',
      sessionStatus: 'divergent',
    });
  });

  it('distinguishes generated-key presentation from masked manual input and clears secrets at lifecycle boundaries', () => {
    const generated = initialDeviceQualificationReducer(initialDeviceQualificationState, {
      type: 'recovery-key-generated',
      value: 'aa'.repeat(32),
    });
    expect(generated.generatedKeyVisible).toBe(true);

    const typed = initialDeviceQualificationReducer(generated, {
      type: 'recovery-key-input',
      value: 'bb'.repeat(32),
    });
    expect(typed).toMatchObject({ recoveryKey: 'bb'.repeat(32), generatedKeyVisible: false });

    const sensitive = {
      ...typed,
      password: 'synthetic-password',
      verificationToken: 'synthetic-token',
    };
    expect(initialDeviceQualificationReducer(sensitive, { type: 'clear-secrets' })).toMatchObject({
      password: '',
      verificationToken: '',
      recoveryKey: '',
      generatedKeyVisible: false,
    });
  });

  it('accepts only the existing 16-byte unpadded base64url vault identifier format', () => {
    expect(validBootstrapVaultId('AQEBAQEBAQEBAQEBAQEBAQ')).toBe(true);
    expect(validBootstrapVaultId('AAAAAAAAAAAAAAAAAAAAAA')).toBe(true);
    expect(validBootstrapVaultId('short-id')).toBe(false);
    expect(validBootstrapVaultId('AQEBAQEBAQEBAQEBAQEBA+')).toBe(false);
  });
});
