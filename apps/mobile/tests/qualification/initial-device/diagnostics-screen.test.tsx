import type * as React from 'react';
import { isValidElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { initialDeviceQualificationHost } from '../../../qualification/crypto/composition/initial-device-qualification-host';
import type FirstDeviceQualificationApp from '../../../qualification/crypto/composition/InitialDeviceQualificationApp';
import type QualificationApp from '../../../qualification/crypto/composition/InitializationApp';
import type { createInitialDeviceApplication } from '../../../src/vault/bootstrap/initial-device-application';

const hooks = vi.hoisted(() => ({
  states: [] as unknown[],
  index: 0,
  effects: new Map<number, (() => void) | void>(),
  pendingEffects: [] as (() => void)[],
}));
const nativeState = vi.hoisted(() => ({
  change: undefined as ((state: string) => void) | undefined,
  remove: vi.fn(),
}));
const application = vi.hoisted(() => ({
  close: vi.fn(),
  cancelPasswordCheck: vi.fn(),
  validateOriginalSession: vi.fn(),
  discoverLocalContext: vi.fn(),
  recoverReceipt: vi.fn(),
  activate: vi.fn(),
  replayActivation: vi.fn(),
  initializeLocal: vi.fn(),
}));
type ApplicationConfig = Parameters<typeof createInitialDeviceApplication>[0];
const createApplication = vi.hoisted(() =>
  vi.fn<(config: ApplicationConfig) => typeof application>(() => application),
);
vi.mock('react', async (importOriginal) => {
  const original = await importOriginal<typeof React>();
  return {
    ...original,
    useState: (initial: unknown) => {
      const index = hooks.index++;
      if (!(index in hooks.states))
        hooks.states[index] =
          typeof initial === 'function' ? (initial as () => unknown)() : initial;
      return [
        hooks.states[index],
        (value: unknown) => {
          hooks.states[index] =
            typeof value === 'function'
              ? (value as (previous: unknown) => unknown)(hooks.states[index])
              : value;
        },
      ];
    },
    useCallback: (callback: unknown) => callback,
    useReducer: (reducer: (state: unknown, action: unknown) => unknown, initial: unknown) => {
      const index = hooks.index++;
      if (!(index in hooks.states)) hooks.states[index] = initial;
      return [
        hooks.states[index],
        (action: unknown) => {
          hooks.states[index] = reducer(hooks.states[index], action);
        },
      ];
    },
    useEffect: (effect: () => (() => void) | void) => {
      const index = hooks.index++;
      // The exercised effects have stable dependencies for the lifetime of a screen mount.
      if (!hooks.effects.has(index))
        hooks.pendingEffects.push(() => {
          hooks.effects.set(index, effect());
        });
    },
    useRef: (initial: unknown) => {
      const index = hooks.index++;
      return (hooks.states[index] ??= { current: initial });
    },
    useSyncExternalStore: (
      subscribe: (listener: () => void) => () => void,
      getSnapshot: () => unknown,
    ) => {
      subscribe(() => {})();
      return getSnapshot();
    },
  };
});
vi.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener(_event: string, callback: (state: string) => void) {
      nativeState.change = callback;
      return { remove: nativeState.remove };
    },
  },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  Button: 'Button',
  TextInput: 'TextInput',
  Platform: { OS: 'android' },
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  Text: 'Text',
  View: 'View',
}));
vi.mock(
  'react-native/src/private/specs_DEPRECATED/components/RCTSafeAreaViewNativeComponent',
  () => ({
    default: 'NativeSafeAreaView',
  }),
);
vi.mock('expo', () => ({ reloadAppAsync: vi.fn(), requireNativeModule: vi.fn() }));
vi.mock('../../../src/vault/bootstrap/initial-device-application', () => ({
  createInitialDeviceApplication: createApplication,
}));
vi.mock('../../../src/shared/crypto/random-provider', () => ({
  expoCryptographicRandomSource: {},
}));
vi.mock('../../../qualification/crypto/diagnostics/initialization-diagnostics', () => ({
  initializationActions: [],
}));
vi.mock('../../../qualification/crypto/diagnostics/native-vault-diagnostics', () => ({
  createNativeVaultDiagnostics: vi.fn(),
}));
import { DiagnosticsScreen } from '../../../qualification/crypto/diagnostics/DiagnosticsScreen';

let host: typeof initialDeviceQualificationHost;
let InitializationApp: typeof QualificationApp;
let FirstDeviceScreen: typeof FirstDeviceQualificationApp;

function unmount() {
  for (const cleanup of hooks.effects.values()) cleanup?.();
  hooks.effects.clear();
  hooks.states = [];
  hooks.index = 0;
}

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubGlobal('__DEV__', true);
  vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', 'initialization');
  vi.stubEnv('EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN', 'https://10.0.2.2:30443');
  ({ initialDeviceQualificationHost: host } =
    await import('../../../qualification/crypto/composition/initial-device-qualification-host'));
  ({ default: InitializationApp } =
    await import('../../../qualification/crypto/composition/InitializationApp'));
  ({ default: FirstDeviceScreen } =
    await import('../../../qualification/crypto/composition/InitialDeviceQualificationApp'));
});
afterEach(() => {
  unmount();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('diagnostic screen', () => {
  it('uses the shared screen for initialization-only actions', async () => {
    const run = vi.fn(async () => {});
    const next = vi.fn(async () => {});
    const reopen = vi.fn(async () => {});
    const createNativeVaultDiagnostics = vi.fn(() => ({
      label: () => 'Étape du coffre',
      next,
      reopen,
    }));
    let active = false;
    const props = {
      initializationActions: [{ label: 'Reprendre la qualification', run }],
      createNativeVaultDiagnostics,
      observeNativeLifecycle: async () => {},
      reloadNativeLifecycle: async () => {},
      canStart: () => active,
    };
    const screen = DiagnosticsScreen(props);
    expect(screen.type).toBe('View');
    const [heading, , , vaultActions, actions] = screen.props.children.props.children;
    expect(heading.props.children).toBe('Qualification synthétique de l’initialisation locale');
    expect(actions).toHaveLength(1);
    expect(actions[0].props.title).toBe('Reprendre la qualification');
    actions[0].props.onPress();
    expect(run).not.toHaveBeenCalled();
    active = true;
    actions[0].props.onPress();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const [step, persisted] = vaultActions.props.children;
    expect(step.props.title).toBe('Étape du coffre');
    step.props.onPress();
    await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
    persisted.props.onPress();
    await vi.waitFor(() => expect(reopen).toHaveBeenCalledTimes(1));
    hooks.index = 0;
    DiagnosticsScreen(props);
    expect(createNativeVaultDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('blocks a panel change from a stale button while the HTTPS action is reserved', async () => {
    const initialization = InitializationApp();
    expect(initialization.type).toBe('NativeSafeAreaView');
    const [switchPanel, bootstrap] = initialization.props.children;
    const diagnostic = host.runHttpsDiagnostic(async () => {});
    switchPanel.props.onPress();
    expect(bootstrap.props.isActivePanel()).toBe(true);
    await diagnostic;
    switchPanel.props.onPress();
    expect(bootstrap.props.isActivePanel()).toBe(false);

    hooks.index = 0;
    const [switchBack, legacy] = InitializationApp().props.children;
    expect(legacy.props.canStart()).toBe(true);
    legacy.props.onActivityChange(true);
    switchBack.props.onPress();
    expect(legacy.props.canStart()).toBe(true);
    legacy.props.onActivityChange(false);
    switchBack.props.onPress();
    expect(legacy.props.canStart()).toBe(false);
  });

  it('only offers a reload during the observed derivation and consumes the action once', async () => {
    let finish!: () => void;
    const reloadNativeLifecycle = vi.fn(async () => {});
    const props = {
      initializationActions: [],
      createNativeVaultDiagnostics: () => ({
        label: () => 'Étape du coffre',
        next: async () => {},
        reopen: async () => {},
      }),
      canStart: () => true,
      observeNativeLifecycle: () => new Promise<void>((resolve) => (finish = resolve)),
      reloadNativeLifecycle,
    };
    const render = () => {
      hooks.index = 0;
      return DiagnosticsScreen(props).props.children.props.children;
    };
    const [, start, inactive] = render();
    expect(inactive).toBeUndefined();
    start.props.onPress();
    const [, , controls] = render();
    const [, reload] = controls.props.children;
    reload.props.onPress();
    reload.props.onPress();
    expect(reloadNativeLifecycle).toHaveBeenCalledTimes(1);
    finish();
    await vi.waitFor(() => expect(render()[1].props.disabled).toBe(false));
  });

  it('disables the API button and prevents concurrent invocations before a rerender', async () => {
    let finish!: () => void;
    const action = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const props = {
      createNativeVaultDiagnostics: () => ({
        label: () => 'vault',
        next: async () => {},
        reopen: async () => {},
      }),
      runDiagnostics: async () => {},
      runVaultDiagnostics: async () => {},
      observeNativeAdmission: async () => {},
      runApiDiagnostic: action,
    };
    const render = () => {
      hooks.index = 0;
      const screen = DiagnosticsScreen(props);
      const scroll = screen.props.children;
      return scroll.props.children.find(
        (child: { props?: { title?: string } }) => child?.props?.title === 'Tester connexion API',
      );
    };
    const button = render();
    button.props.onPress();
    button.props.onPress();
    expect(action).toHaveBeenCalledTimes(1);
    expect(render().props.disabled).toBe(true);
    finish();
    await vi.waitFor(() => expect(render().props.disabled).toBe(false));
  });
});

type ScreenElement = React.ReactElement<{
  testID?: string;
  children?: React.ReactNode;
  onPress?: () => unknown;
  onChangeText?: (value: string) => void;
  disabled?: boolean;
  editable?: boolean;
  secureTextEntry?: boolean;
  value?: string;
}>;

function screenElements(node: React.ReactNode): ScreenElement[] {
  if (Array.isArray(node)) return node.flatMap(screenElements);
  if (!isValidElement<ScreenElement['props']>(node)) return [];
  // Section is the only function component below this screen and has no hooks.
  if (typeof node.type === 'function')
    return screenElements(
      (node.type as (props: ScreenElement['props']) => React.ReactNode)(node.props),
    );
  return [node, ...screenElements(node.props.children)];
}

function renderFirstDevice(active = true) {
  hooks.index = 0;
  const screen = FirstDeviceScreen({
    isActivePanel: () => active,
    runHttpsDiagnostic: async () => {},
  });
  for (const effect of hooks.pendingEffects.splice(0)) effect();
  const elements = screenElements(screen);
  return {
    field(id: string) {
      const matches = elements.filter((element) => element.props.testID === id);
      expect(matches, id).toHaveLength(1);
      return matches[0]!.props;
    },
    secrets: elements.filter((element) => element.props.secureTextEntry),
    hasConfirmation: elements.some((element) => element.props.testID === 'cancel-activation'),
  };
}

const vaultId = 'AQEBAQEBAQEBAQEBAQEBAQ';
const context = { account: 'account-fixture', device: 'device-fixture', vaultId };
const password = 'synthetic password';
const recoveryKey = '07'.repeat(32);

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

describe('first-device qualification screen', () => {
  it('recovers the receipt without form input and applies session and discovery results', async () => {
    application.recoverReceipt.mockResolvedValue({ status: 'committed' });
    application.validateOriginalSession.mockResolvedValue({
      status: 'active',
      session: { accountId: context.account, deviceId: context.device },
    });
    application.discoverLocalContext.mockResolvedValue({
      status: 'ready-without-operation',
      context,
    });
    const initial = renderFirstDevice();
    expect(initial.field('vault-id').value).toBe('');
    expect(initial.secrets.every(({ props }) => props.value === '')).toBe(true);
    expect(initial.field('initialize-local').disabled).toBe(true);
    const receipt = initial.field('recover-receipt');
    expect(receipt.disabled).toBe(false);
    receipt.onPress!();
    expect(application.recoverReceipt).toHaveBeenCalledExactlyOnceWith();
    await vi.waitFor(() => expect(host.operationInProgress).toBe(false));

    renderFirstDevice().field('validate-session').onPress!();
    expect(application.validateOriginalSession).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function),
    );
    await vi.waitFor(() =>
      expect(renderFirstDevice().field('session-status').children).toContain('active'),
    );
    renderFirstDevice().field('discover-local-context').onPress!();
    expect(application.discoverLocalContext).toHaveBeenCalledExactlyOnceWith();
    await vi.waitFor(() => expect(renderFirstDevice().field('vault-id').value).toBe(vaultId));
    expect(renderFirstDevice().field('initialize-local').disabled).toBe(false);
  });

  it('locks sensitive inputs and guards stale activation and replay buttons during an operation', async () => {
    const receipt = deferred();
    application.recoverReceipt.mockReturnValue(receipt.promise);
    const ready = renderFirstDevice();
    expect(ready.secrets).toHaveLength(5);
    expect(ready.secrets.every(({ props }) => props.editable === true)).toBe(true);
    ready.field('recovery-key').onChangeText!(recoveryKey);
    const before = renderFirstDevice();
    before.field('recover-receipt').onPress!();

    try {
      const busy = renderFirstDevice();
      expect(busy.secrets).toHaveLength(5);
      expect(busy.secrets.every(({ props }) => props.editable === false)).toBe(true);
      for (const id of ['activate-device', 'recover-receipt', 'replay-activation']) {
        expect(busy.field(id).disabled).toBe(true);
        before.field(id).onPress!();
      }
      expect(application.activate).not.toHaveBeenCalled();
      expect(application.replayActivation).not.toHaveBeenCalled();
      expect(application.recoverReceipt).toHaveBeenCalledOnce();
    } finally {
      receipt.resolve();
    }
    await vi.waitFor(() => expect(host.operationInProgress).toBe(false));
    const unlocked = renderFirstDevice();
    expect(unlocked.secrets.every(({ props }) => props.editable === true)).toBe(true);
    unlocked.field('activation-password').onChangeText!(password);
    renderFirstDevice().field('replay-activation').onPress!();
    expect(application.replayActivation).toHaveBeenCalledExactlyOnceWith({ password });
  });

  it('passes cancellation to the real preparation guard and prepares only after explicit consent', async () => {
    const { prepareInitialBootstrap } =
      await import('../../../src/vault/bootstrap/initial-device-bootstrap');
    const { recoveryBackupConfirmation } = createApplication.mock.calls[0]![0];
    const prepared = vi.fn();
    const publicationDigest = 'V8thZSVE1sag7nQf4uL-YmjJUmMrlIVShrgmNZdAfq4';
    const signal = new AbortController().signal;
    application.activate.mockImplementation(({ recoveryKey }) =>
      prepareInitialBootstrap({
        account: context.account,
        vaultId,
        operationId: 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f',
        expectedCredentialRevision: '17',
        publicationBytes: new TextEncoder().encode('{"fixture":"exact local publication"}'),
        recoveryKey,
        recoveryVerifier: {
          async verifyRecoveryKey(input) {
            return {
              method: 'account-vault-v1-recovery-open',
              account: input.account,
              vaultId: input.vaultId,
              publicationDigest,
              recoveryRevision: 1,
            };
          },
        },
        recoveryBackupConfirmation: {
          confirmRecoveryBackup: (input) =>
            recoveryBackupConfirmation.confirmRecoveryBackup({ ...input, signal }),
        },
      }).then(prepared),
    );

    const start = () => {
      const screen = renderFirstDevice();
      screen.field('activation-password').onChangeText!(password);
      screen.field('recovery-key').onChangeText!(recoveryKey);
      renderFirstDevice().field('activate-device').onPress!();
    };
    start();
    expect(application.activate).toHaveBeenCalledExactlyOnceWith({
      password,
      recoveryKey: new Uint8Array(32).fill(7),
    });
    await vi.waitFor(() => expect(renderFirstDevice().hasConfirmation).toBe(true));
    renderFirstDevice().field('cancel-activation').onPress!();
    await expect(application.activate.mock.results[0]!.value).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(prepared).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(host.operationInProgress).toBe(false));
    expect(renderFirstDevice().hasConfirmation).toBe(false);

    start();
    await vi.waitFor(() => expect(renderFirstDevice().hasConfirmation).toBe(true));
    renderFirstDevice().field('confirm-recovery-backup').onPress!();
    await application.activate.mock.results[1]!.value;
    expect(prepared).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        candidateDigest: publicationDigest,
      }),
    );
  });

  it('clears entered secrets on backgrounding and releases confirmation on unmount', async () => {
    const initial = renderFirstDevice();
    for (const { props } of initial.secrets) props.onChangeText!('synthetic secret');
    expect(renderFirstDevice().secrets.every(({ props }) => props.value !== '')).toBe(true);
    nativeState.change!('background');
    expect(renderFirstDevice().secrets.every(({ props }) => props.value === '')).toBe(true);
    const pending = host.presentRecoveryConfirmation({
      account: context.account,
      vaultId,
      publicationDigest: 'synthetic-digest',
      signal: new AbortController().signal,
    });
    expect(renderFirstDevice().hasConfirmation).toBe(true);
    unmount();
    await expect(pending).resolves.toBeNull();
    expect(nativeState.remove).toHaveBeenCalledOnce();
    expect(application.close).not.toHaveBeenCalled();
  });

  it('leaves the façade owned by the runtime and makes stop terminal across remounts', async () => {
    const closed = deferred();
    application.close.mockReturnValue(closed.promise);
    const stale = renderFirstDevice().field('recover-receipt');
    renderFirstDevice(false).field('stop-application').onPress!();
    expect(host.stopped).toBe(false);
    unmount();
    expect(application.close).not.toHaveBeenCalled();
    renderFirstDevice().field('stop-application').onPress!();
    try {
      expect(host.stopped).toBe(true);
      stale.onPress!();
      expect(application.recoverReceipt).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(application.close).toHaveBeenCalledOnce());
    } finally {
      closed.resolve();
    }
    await host.stop();
    unmount();
    expect(renderFirstDevice().field('recover-receipt').disabled).toBe(true);
    expect(renderFirstDevice().field('stop-application').disabled).toBe(true);
    expect(createApplication).toHaveBeenCalledOnce();
    expect(application.close).toHaveBeenCalledOnce();
  });
});
