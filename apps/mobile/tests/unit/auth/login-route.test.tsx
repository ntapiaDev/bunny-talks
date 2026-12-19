import type { ReactElement } from 'react';
import { isValidElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SessionDto } from '@bunny-talks/contracts';
import Identity from '../../../src/app/identity';
import Login from '../../../src/app/login';
import { LoginScreen } from '../../../src/auth/LoginScreen';
import {
  authentication,
  resumeProductAuthentication,
  suspendProductAuthentication,
} from '../../../src/auth/product-authentication';
import { en } from '../../../src/localization/en';
import { ProfileScreen } from '../../../src/profile/ProfileScreen';
import { FirstDeviceAccessScreen } from '../../../src/vault/bootstrap/FirstDeviceAccessScreen';
import type { BootstrapDraft } from '../../../src/vault/bootstrap/product-bootstrap';

const fixture = vi.hoisted(() => ({
  slots: [] as unknown[],
  next: 0,
  blur: undefined as (() => void) | undefined,
  sessions: {
    validateCurrent: vi.fn(),
    waitForSessionOperation: vi.fn(),
    login: vi.fn(),
  },
  inspect: vi.fn(),
  prepare: vi.fn(),
  recover: vi.fn(),
  navigate: vi.fn(),
  profileOpen: vi.fn(),
  profileSubmit: vi.fn(),
  identityEffect: undefined as (() => void) | undefined,
  captureIdentityEffect: false,
}));

// Drive the product's handlers with the same focused hook doubles as the signup tests.
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => void) => {
    if (fixture.captureIdentityEffect) fixture.identityEffect = effect;
  },
  useRef: (initial: unknown) => (fixture.slots[fixture.next++] ??= { current: initial }),
  useState: (initial: unknown) => {
    const index = fixture.next++;
    const slots = fixture.slots;
    if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
    return [
      slots[index],
      (value: unknown) => {
        slots[index] = typeof value === 'function' ? value(slots[index]) : value;
      },
    ];
  },
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
}));
vi.mock('expo-router', () => ({
  useFocusEffect: (focus: () => () => void) => {
    fixture.blur ??= focus();
  },
  useRouter: () => ({ canGoBack: () => false, replace: vi.fn(), navigate: fixture.navigate }),
  useLocalSearchParams: () => ({ onboarding: '1' }),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Keyboard: { dismiss: vi.fn() },
  StyleSheet: { create: (styles: object) => styles },
  View: 'View',
  useWindowDimensions: () => ({ width: 390, height: 720, fontScale: 1 }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (select: (catalog: typeof en) => string) => select(en),
    i18n: { resolvedLanguage: 'en' },
  }),
}));
vi.mock('@bunny-talks/bunny-ui', () => ({
  Button: 'Button',
  Checkbox: 'Checkbox',
  FormLink: 'FormLink',
  PasswordField: 'PasswordField',
  Radio: 'Radio',
  spacing: { sm: 8, xs: 4 },
  Text: 'Text',
  TextField: 'TextField',
}));
vi.mock('../../../src/access/AccessFormScreen', () => ({ AccessFormScreen: 'AccessFormScreen' }));
vi.mock('../../../src/auth/sessions/expo-session-workflow', () => ({
  createExpoSessionWorkflow: () => ({ sessions: fixture.sessions }),
}));
vi.mock('../../../src/vault/bootstrap/product-bootstrap', async (original) => ({
  ...(await original<object>()),
  inspectProductDevice: fixture.inspect,
  prepareFirstDevice: fixture.prepare,
  openProductBootstrap: async () => ({ recoverReceipt: fixture.recover }),
}));

vi.mock('../../../src/profile/product-profile', () => ({
  profile: {
    open: fixture.profileOpen,
    getSnapshot: () => 'missing',
    subscribe: vi.fn(),
    submit: fixture.profileSubmit,
  },
}));

const identitySlots: unknown[] = [];
const profileSlots: unknown[] = [];
function identityRoute() {
  fixture.slots = identitySlots;
  fixture.next = 0;
  fixture.captureIdentityEffect = true;
  const view = Identity();
  fixture.captureIdentityEffect = false;
  fixture.identityEffect?.();
  fixture.identityEffect = undefined;
  return view;
}
function identityForm(view: ReturnType<typeof Identity>) {
  fixture.slots = profileSlots;
  fixture.next = 0;
  return ProfileScreen(view.props);
}

function blurRoute() {
  fixture.blur?.();
  fixture.blur = undefined;
}

const loginSlots: unknown[] = [];
const deviceSlots: unknown[] = [];
const formSlots: unknown[] = [];
function route() {
  fixture.slots = loginSlots;
  fixture.next = 0;
  return Login();
}
function loginForm() {
  const view = route();
  expect(view.type).toBe(LoginScreen);
  fixture.slots = formSlots;
  fixture.next = 0;
  return LoginScreen(view.props);
}
function firstDevice() {
  const view = route();
  expect(view.type).toBe(FirstDeviceAccessScreen);
  fixture.slots = deviceSlots;
  fixture.next = 0;
  return FirstDeviceAccessScreen(view.props);
}
function controls(tree: unknown): ReactElement<{
  label?: string;
  error?: string;
  value?: string;
  children?: unknown;
  onPress?: () => void;
  onChangeText?: (text: string) => void;
}>[] {
  if (Array.isArray(tree)) return tree.flatMap(controls);
  if (!isValidElement<{ children?: unknown }>(tree)) return [];
  return [tree, ...controls(tree.props.children)];
}

const credentials = { email: 'fixture@example.invalid', password: 'synthetic-password' };
const pending = {
  accountId: 'account',
  deviceId: 'device',
  sessionId: 'session',
  deviceState: 'pending',
  expiresAt: '2099-12-16T12:00:00.000Z',
  firstDeviceBootstrapEligible: true,
  credentialRevision: '17',
  credentialDescriptor: { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: 'A'.repeat(22) },
} satisfies SessionDto;
function loginResult(session: SessionDto) {
  fixture.sessions.validateCurrent.mockResolvedValueOnce({ status: 'active', session });
  fixture.sessions.login.mockImplementationOnce(async (_input, verified) => {
    if (session.firstDeviceBootstrapEligible)
      verified({ descriptor: session.credentialDescriptor, discard: vi.fn() });
    return { status: 'needs-validation', session };
  });
}
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv('EXPO_PUBLIC_BUNNY_API_ORIGIN', 'https://session-fixture.invalid');
  vi.stubEnv('EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION', undefined);
  fixture.sessions.validateCurrent.mockResolvedValue({ status: 'none' });
  route();
  await authentication.check();
});
afterEach(() => {
  fixture.blur?.();
  fixture.blur = undefined;
  loginSlots.length = 0;
  identitySlots.length = 0;
  profileSlots.length = 0;
  deviceSlots.length = 0;
  formSlots.length = 0;
  vi.unstubAllEnvs();
});

it('keeps ordinary sign-in independent of vault discovery and opens the 7/7 only on request', async () => {
  const authorized = {
    ...pending,
    deviceState: 'authorized',
    firstDeviceBootstrapEligible: false,
  } as const;
  loginResult(authorized);
  const fields = controls(loginForm());
  fields
    .find(({ props }) => props.label === en.access.email)
    ?.props.onChangeText?.(credentials.email);
  fields
    .find(({ props }) => props.label === en.access.password)
    ?.props.onChangeText?.(credentials.password);
  controls(loginForm())
    .find(({ props }) => props.label === en.welcome.signIn)
    ?.props.onPress?.();
  await vi.waitFor(() => {
    const current = controls(loginForm());
    expect(current.some(({ props }) => props.children === en.access.deviceState.authorized)).toBe(
      true,
    );
  });
  expect(fixture.sessions.validateCurrent).toHaveBeenCalledTimes(2);
  expect(fixture.inspect).not.toHaveBeenCalled();
  expect(fixture.prepare).not.toHaveBeenCalled();

  controls(loginForm())
    .find(({ props }) => props.label === en.profile.open)
    ?.props.onPress?.();
  expect(fixture.navigate).toHaveBeenCalledExactlyOnceWith('/identity');
  expect(fixture.inspect).not.toHaveBeenCalled();
  expect(fixture.sessions.validateCurrent).toHaveBeenCalledTimes(2);
});

it('binds the real identity route to the focused lifetime and keeps manual profile input', async () => {
  const authorized = {
    ...pending,
    deviceState: 'authorized',
    firstDeviceBootstrapEligible: false,
  } as const;
  loginResult(authorized);
  await route().props.onSignIn(credentials);
  blurRoute();

  identityRoute();
  const view = identityRoute();
  expect(view.type).toBe(ProfileScreen);
  const firstSignal = view.props.lifetime;
  expect(fixture.profileOpen).toHaveBeenCalledExactlyOnceWith(firstSignal);
  expect(fixture.sessions.validateCurrent).toHaveBeenCalledTimes(2);

  const field = (label: string) =>
    controls(identityForm(view)).find(({ props }) => props.label === label)!.props;
  field(en.access.continue).onPress?.();
  expect(field(en.profile.nickname).error).toBe(en.profile.nicknameError);
  expect(fixture.profileSubmit).not.toHaveBeenCalled();
  field(en.profile.nickname).onChangeText?.('Élodie');
  expect(field(en.profile.handle).value).toBe('@elodie');
  field(en.profile.handle).onChangeText?.('@mon-profil');
  field(en.profile.nickname).onChangeText?.('Autre');
  expect(field(en.profile.handle).value).toBe('@mon-profil');
  field(en.profile.visibilityOptions.private).onPress?.();
  field(en.access.continue).onPress?.();
  expect(fixture.profileSubmit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ handle: 'mon-profil', nickname: 'Autre', visibility: 'private' }),
    firstSignal,
  );
  await Promise.resolve();

  suspendProductAuthentication();
  expect(firstSignal.aborted).toBe(true);
  identityRoute();
  expect(fixture.profileOpen).toHaveBeenCalledOnce();
  fixture.sessions.validateCurrent.mockResolvedValueOnce({ status: 'active', session: authorized });
  resumeProductAuthentication();
  await authentication.check();
  const resumed = identityRoute().props.lifetime;
  expect(resumed.aborted).toBe(false);
  expect(fixture.profileOpen).toHaveBeenLastCalledWith(resumed);
  blurRoute();
  expect(resumed.aborted).toBe(true);
});

it('shows only a fresh eligible draft and discards late navigation after leaving the route', async () => {
  const draft: BootstrapDraft = { recoveryCode: () => 'synthetic-recovery-code', confirm: vi.fn() };
  loginResult(pending);
  fixture.prepare.mockResolvedValueOnce({ draft });
  await route().props.onSignIn(credentials);

  const first = firstDevice();
  expect(controls(first).some(({ props }) => props.children === draft.recoveryCode())).toBe(true);
  first.props.onBack();
  expect(route().type).toBe(LoginScreen);
  expect(fixture.sessions.validateCurrent).toHaveBeenCalledTimes(2);

  fixture.inspect.mockResolvedValueOnce({ local: { status: 'none' } });
  loginResult(pending);
  let finish!: (value: { draft: BootstrapDraft }) => void;
  fixture.prepare.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const submitted = route().props.onSignIn(credentials);
  await vi.waitFor(() => expect(fixture.prepare).toHaveBeenCalledTimes(2));
  fixture.blur?.();
  fixture.blur = undefined;
  finish({ draft });
  await submitted;
  expect(route().type).toBe(LoginScreen);
  await authentication.check();
  expect(fixture.sessions.login).toHaveBeenCalledTimes(2);
  expect(fixture.inspect).toHaveBeenCalledOnce();
});

it('keeps the receipt view on refusal and defers the foreground check behind protected work', async () => {
  loginResult(pending);
  fixture.prepare.mockResolvedValueOnce({
    local: {
      status: 'operation-prepared-or-uncertain',
      replayOnThisSession: true,
      context: { account: 'account', device: 'device', vaultId: 'vault' },
    },
  });
  await route().props.onSignIn(credentials);
  fixture.recover.mockImplementationOnce(async () => {
    authentication.requireSessionValidation();
    return { status: 'receipt-unavailable' };
  });
  controls(firstDevice())
    .find(({ props }) => props.label === en.bootstrap.checkReceipt)
    ?.props.onPress?.();
  await vi.waitFor(() => {
    const view = controls(firstDevice());
    expect(view.some(({ props }) => props.children === en.bootstrap['receipt-unavailable'])).toBe(
      true,
    );
    expect(view.some(({ props }) => props.children === en.access.accountAuthenticated)).toBe(false);
    expect(view.some(({ props }) => props.label === en.access.checkSession)).toBe(true);
  });
  expect(fixture.sessions.validateCurrent).toHaveBeenCalledTimes(2);
  let settled!: () => void;
  fixture.sessions.waitForSessionOperation.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      settled = resolve;
    }),
  );
  suspendProductAuthentication();
  resumeProductAuthentication();
  resumeProductAuthentication();
  const checking = authentication.check();
  await Promise.resolve();
  expect(fixture.sessions.validateCurrent).toHaveBeenCalledTimes(2);
  settled();
  await checking;
  expect(fixture.sessions.validateCurrent).toHaveBeenCalledTimes(3);
  expect(fixture.recover).toHaveBeenCalledOnce();
  expect(fixture.sessions.login).toHaveBeenCalledOnce();
  expect(fixture.inspect).not.toHaveBeenCalled();
});
