import type * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({ states: [] as unknown[], index: 0 }));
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
  Button: 'Button',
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
vi.mock('expo', () => ({ requireNativeModule: vi.fn() }));
vi.mock('../qualification/crypto/composition/InitialDeviceQualificationApp', () => ({
  default: 'InitialDeviceQualificationApp',
}));
vi.mock('../qualification/crypto/diagnostics/initialization-diagnostics', () => ({
  initializationActions: [],
}));
vi.mock('../qualification/crypto/composition/initial-device-qualification-host', async () => {
  const { createInitialDeviceQualificationRuntime } =
    await import('../qualification/crypto/composition/initial-device-qualification-runtime');
  return {
    initialDeviceQualificationHost: createInitialDeviceQualificationRuntime(async () => {}),
  };
});
vi.hoisted(() => vi.stubGlobal('__DEV__', true));
import { initialDeviceQualificationHost } from '../qualification/crypto/composition/initial-device-qualification-host';
import InitializationApp from '../qualification/crypto/composition/InitializationApp';
import { DiagnosticsScreen } from '../qualification/crypto/diagnostics/DiagnosticsScreen';

beforeEach(() => {
  hooks.states = [];
  hooks.index = 0;
});

describe('diagnostic screen', () => {
  it('uses the shared screen for initialization-only actions', async () => {
    const run = vi.fn(async () => {});
    let active = false;
    const screen = DiagnosticsScreen({
      initializationActions: [{ label: 'Reprendre la qualification', run }],
      canStart: () => active,
    });
    expect(screen.type).toBe('View');
    const [heading, actions] = screen.props.children.props.children;
    expect(heading.props.children).toBe('Qualification synthétique de l’initialisation locale');
    expect(actions).toHaveLength(1);
    expect(actions[0].props.title).toBe('Reprendre la qualification');
    actions[0].props.onPress();
    expect(run).not.toHaveBeenCalled();
    active = true;
    actions[0].props.onPress();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
  });

  it('blocks a panel change from a stale button while the HTTPS action is reserved', async () => {
    const initialization = InitializationApp();
    expect(initialization.type).toBe('NativeSafeAreaView');
    const [switchPanel, bootstrap] = initialization.props.children;
    const diagnostic = initialDeviceQualificationHost.runHttpsDiagnostic(async () => {});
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
