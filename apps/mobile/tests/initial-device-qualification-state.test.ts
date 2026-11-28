import { describe, expect, it } from 'vitest';
import {
  initialDeviceQualificationReducer,
  initialDeviceQualificationState,
  isValidQualificationVaultId,
} from '../qualification/crypto/composition/initial-device-qualification-state';

const identity = {
  accountId: 'synthetic-account',
  deviceId: 'synthetic-device',
  sessionId: 'synthetic-session',
  deviceState: 'pending' as const,
  credentialRevision: '1',
  expiresAt: '2099-12-16T12:00:00.000Z',
};
const localContext = {
  account: identity.accountId,
  device: identity.deviceId,
  vaultId: 'AQEBAQEBAQEBAQEBAQEBAQ',
};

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

  it.each(['none', 'expired', 'invalid', 'partial'] as const)(
    'clears old account, device and vault after session result %s',
    (status) => {
      const updated = initialDeviceQualificationReducer(stateWithLocalContext(), {
        type: 'session-validation-result',
        value:
          status === 'expired' || status === 'invalid' ? { status, session: identity } : { status },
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
    expect(isValidQualificationVaultId('AQEBAQEBAQEBAQEBAQEBAQ')).toBe(true);
    expect(isValidQualificationVaultId('AAAAAAAAAAAAAAAAAAAAAA')).toBe(true);
    expect(isValidQualificationVaultId('short-id')).toBe(false);
    expect(isValidQualificationVaultId('AQEBAQEBAQEBAQEBAQEBA+')).toBe(false);
  });
});
