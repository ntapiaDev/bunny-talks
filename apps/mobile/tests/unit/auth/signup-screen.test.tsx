import type { ReactElement } from 'react';
import { isValidElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { RegistrationOutcome } from '../../../src/auth/authentication';
import { en } from '../../../src/localization/en';
import { SignupScreen } from '../../../src/registration/SignupScreen';

const fixture = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  blur: undefined as (() => void) | undefined,
  stage: 'prepared' as 'prepared' | 'historical',
  receipt: vi.fn<() => Promise<RegistrationOutcome>>(),
  retry: vi.fn<() => Promise<RegistrationOutcome | undefined>>(),
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useRef: (initial: unknown) => (fixture.slots[fixture.index++] ??= { current: initial }),
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.slots))
      fixture.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [fixture.slots[index], (value: unknown) => (fixture.slots[index] = value)];
  },
  useCallback: (callback: unknown) => callback,
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));
vi.mock('expo-router', () => ({
  useFocusEffect: (focus: () => () => void) => {
    fixture.blur ??= focus();
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (select: (catalog: typeof en) => string) => select(en) }),
}));
vi.mock('react-native', () => ({ Keyboard: { dismiss: vi.fn() } }));
vi.mock('@bunny-talks/bunny-ui', () => ({
  Button: 'Button',
  FormLink: 'FormLink',
  Inline: 'Inline',
  PasswordField: 'PasswordField',
  Text: 'Text',
  TextField: 'TextField',
  spacing: { xs: 4 },
}));
vi.mock('../../../src/access/AccessFormScreen', () => ({ AccessFormScreen: 'AccessFormScreen' }));
vi.mock('../../../src/registration/SignupDetails', () => ({ SignupDetails: 'SignupDetails' }));
vi.mock('../../../src/auth/product-authentication', () => ({
  qualificationRegistrationAvailable: true,
  isAuthenticationForeground: () => true,
  createSignupPasswordCheck: () => ({ cancel: vi.fn() }),
  authentication: {
    observeSession: () => () => {},
    getSnapshot: () => ({
      session: {
        status: 'registrationPending',
        stage: fixture.stage,
        preparationId: 'preparation',
        email: 'fixture@example.invalid',
      },
    }),
    checkRegistrationReceipt: fixture.receipt,
    retryRegistration: fixture.retry,
  },
}));

type Control = {
  label?: string;
  children?: unknown;
  variant?: string;
  disabled?: boolean;
  onChangeText?: (value: string) => void;
  onPress?: () => void;
};

function find(tree: unknown, match: (node: ReactElement<Control>) => boolean): Control | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const result = find(child, match);
      if (result) return result;
    }
  }
  if (isValidElement<Control>(tree))
    return match(tree) ? tree.props : find(tree.props.children, match);
  return;
}

function render() {
  fixture.index = 0;
  const screen = SignupScreen({ onBack: vi.fn(), onLogin: vi.fn() });
  return {
    primary: () => find(screen, ({ props }) => props.variant === 'primary')!,
    field: (label: string) => find(screen, ({ props }) => props.label === label)!,
    shows: (message: string) => find(screen, ({ props }) => props.children === message),
  };
}

beforeEach(() => {
  fixture.slots = [];
  fixture.blur = undefined;
  fixture.stage = 'prepared';
  vi.resetAllMocks();
});

it('preserves the full pasted proof and refuses a value over the shared bound', () => {
  const token = `e1.${'A'.repeat(125)}`;
  fixture.receipt.mockResolvedValueOnce({ status: 'missing', preparationId: 'preparation' });
  render().field(en.registration.proof).onChangeText!(`${token}A`);
  expect(render().primary().disabled).toBe(true);
  render().primary().onPress!();
  expect(fixture.receipt).not.toHaveBeenCalled();

  render().field(en.registration.proof).onChangeText!(token);
  expect(render().primary().disabled).toBe(false);
  render().primary().onPress!();
  expect(fixture.receipt).toHaveBeenCalledExactlyOnceWith({ token });
});

it.each(['prepared', 'historical'] as const)(
  'uses the receipt and gates replay for %s',
  async (stage) => {
    fixture.stage = stage;
    fixture.receipt.mockResolvedValueOnce({ status: 'missing', preparationId: 'preparation' });
    expect(render().primary()).toMatchObject({ label: en.registration.receipt, disabled: true });
    render().field(en.registration.proof).onChangeText!('synthetic-proof');
    expect(render().primary()).toMatchObject({ label: en.registration.receipt, disabled: false });
    render().primary().onPress!();
    expect(fixture.receipt).toHaveBeenCalledWith({ token: 'synthetic-proof' });
    await Promise.resolve();
    if (stage === 'historical') {
      expect(render().primary().label).toBe(en.registration.receipt);
    } else {
      expect(render().primary().label).toBe(en.registration.retryFinalization);
      fixture.retry.mockResolvedValueOnce(undefined);
      render().field(en.access.password).onChangeText!('Example_Password42');
      render().primary().onPress!();
      expect(fixture.retry).toHaveBeenCalledWith(
        { token: 'synthetic-proof', password: 'Example_Password42' },
        expect.any(Object),
        'preparation',
      );
    }
  },
);

it.each(['invalidVerification', 'unavailable'] as const)(
  'only displays %s for the active proof',
  async (status) => {
    const submit = (leave?: () => void) => {
      fixture.receipt.mockResolvedValueOnce({ status });
      render().primary().onPress!();
      leave?.();
    };
    const proof = () => render().field(en.registration.proof);
    const message = () => render().shows(en.registration[status]);
    proof().onChangeText!('synthetic-proof');
    submit();
    await Promise.resolve();
    expect(message()).toBeDefined();
    submit(() => proof().onChangeText!('other-proof'));
    await Promise.resolve();
    expect(message()).toBeUndefined();
    submit(() => fixture.blur!());
    await Promise.resolve();
    expect(message()).toBeUndefined();
    expect(render().primary().disabled).toBe(true);
  },
);
