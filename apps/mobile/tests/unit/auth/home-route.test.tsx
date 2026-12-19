import type { ReactElement } from 'react';
import { isValidElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import Index from '../../../src/app/index';
import Preferences from '../../../src/app/preferences';
import type { authentication } from '../../../src/auth/product-authentication';
import { HomeScreen } from '../../../src/home/HomeScreen';
import { en } from '../../../src/localization/en';
import type { ProfileAccess } from '../../../src/profile/profile-access';

const fixture = vi.hoisted(() => ({
  auth: vi.fn<typeof authentication.getSnapshot>(),
  profile: vi.fn<ProfileAccess['getSnapshot']>(),
  open: vi.fn(),
  check: vi.fn().mockResolvedValue(undefined),
  observeSession: vi.fn(),
  focus: undefined as (() => (() => void) | undefined) | undefined,
  push: vi.fn(),
  lifetime: new AbortController().signal,
  foreground: true,
}));

vi.mock('expo-router', () => ({
  Redirect: 'Redirect',
  useFocusEffect: (focus: typeof fixture.focus) => {
    fixture.focus = focus;
  },
  useRouter: () => ({ push: fixture.push }),
}));
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useCallback: (callback: unknown) => callback,
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  useEffect: (effect: () => void) => effect(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (select: (catalog: typeof en) => string) => select(en) }),
}));
vi.mock('@bunny-talks/bunny-ui', () => ({
  Button: 'Button',
  Screen: 'Screen',
  Text: 'Text',
  spacing: { md: 12 },
}));
vi.mock('../../../src/access/use-access-lifetime', () => ({
  useAccessLifetime: () => ({ signal: fixture.lifetime }),
}));
vi.mock('../../../src/auth/authentication', () => ({ reportAuthenticationFailure: vi.fn() }));
vi.mock('../../../src/auth/product-authentication', () => ({
  authentication: {
    getSnapshot: fixture.auth,
    subscribe: vi.fn(),
    check: fixture.check,
    observeSession: fixture.observeSession,
  },
  isAuthenticationForeground: () => fixture.foreground,
}));
vi.mock('../../../src/profile/product-profile', () => ({
  profile: { getSnapshot: fixture.profile, subscribe: vi.fn(), open: fixture.open },
}));
vi.mock('../../../src/home/HomeScreen', () => ({ HomeScreen: vi.fn() }));
vi.mock('../../../src/preferences/AppearanceSettings', () => ({ AppearanceSettings: vi.fn() }));
vi.mock('../../../src/preferences/LanguageSettings', () => ({ LanguageSettings: vi.fn() }));

const authorized = {
  status: 'active',
  context: { accountId: 'account', deviceId: 'device', sessionId: 'session' },
  deviceState: 'authorized',
  firstDeviceBootstrapEligible: false,
} as const;
const profile = {
  nickname: 'Élodie',
  handle: 'elodie',
  visibility: 'private',
  gender: null,
  city: null,
  country: null,
} as const;

function children(view: ReactElement<{ children: unknown }>) {
  const content = view.props.children;
  return (Array.isArray(content) ? content : [content]).filter(
    isValidElement<{ children?: unknown; label?: string; onPress?: () => void }>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  fixture.foreground = true;
  fixture.auth.mockReturnValue({ session: { status: 'unverified' }, operation: 'check' });
  fixture.profile.mockReturnValue('unobserved');
});

it('distinguishes initial verification, signed-out access and the interrupted access paths', () => {
  expect(children(Index()).map(({ props }) => props.children)).toContain(en.access.checkingSession);
  expect(fixture.open).not.toHaveBeenCalled();

  fixture.auth.mockReturnValue({ session: { status: 'signedOut' } });
  expect(Index().props.href).toBe('/welcome');
  fixture.auth.mockReturnValue({
    session: { status: 'registrationPending', stage: 'email-proof', email: 'user@example.invalid' },
  });
  expect(Index().props.href).toBe('/signup');
  fixture.auth.mockReturnValue({ session: { status: 'renewalPending' } });
  expect(Index().props.href).toBe('/login');
  fixture.auth.mockReturnValue({
    session: { ...authorized, deviceState: 'pending', firstDeviceBootstrapEligible: true },
  });
  expect(Index().props.href).toBe('/login');
  expect(fixture.open).not.toHaveBeenCalled();
});

it('keeps foreground reconciliation available in preferences only for an already active session', () => {
  fixture.auth.mockReturnValue({ session: { status: 'signedOut' } });
  Preferences();
  expect(fixture.focus?.()).toBeUndefined();
  expect(fixture.observeSession).not.toHaveBeenCalled();

  const stop = vi.fn();
  fixture.observeSession.mockReturnValueOnce(stop);
  fixture.auth.mockReturnValue({ session: authorized });
  fixture.focus?.()?.();
  expect(fixture.observeSession).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
  expect(stop).toHaveBeenCalledOnce();
});

it('requests the profile through its owner and keeps unavailable distinct from missing', () => {
  fixture.auth.mockReturnValue({ session: authorized });
  expect(children(Index()).map(({ props }) => props.children)).toContain(en.profile.loading);
  expect(fixture.open).toHaveBeenCalledExactlyOnceWith(fixture.lifetime);
  fixture.profile.mockReturnValue('unavailable');
  expect(children(Index()).map(({ props }) => props.children)).toContain(en.profile.loadFailed);
  children(Index())
    .find(({ props }) => props.label === en.common.retry)
    ?.props.onPress?.();
  expect(fixture.open).toHaveBeenLastCalledWith(fixture.lifetime);
  children(Index())
    .find(({ props }) => props.label === en.profile.backToLogin)
    ?.props.onPress?.();
  expect(fixture.push).toHaveBeenCalledExactlyOnceWith('/login');
  fixture.profile.mockReturnValue('missing');
  expect(Index().props.href).toBe('/identity');
  fixture.profile.mockReturnValue('uncertain');
  expect(Index().props.href).toBe('/identity');
  expect(fixture.check).not.toHaveBeenCalled();
});

it('renders the confirmed profile, keeps preferences available and hides the profile on validation loss', () => {
  fixture.auth.mockReturnValue({ session: authorized });
  fixture.profile.mockReturnValue(profile);
  const home = Index();
  expect(home.type).toBe(HomeScreen);
  expect(home.props.nickname).toBe('Élodie');
  expect(fixture.open).not.toHaveBeenCalled();
  home.props.onPreferences();
  expect(fixture.push).toHaveBeenCalledExactlyOnceWith('/preferences');

  fixture.foreground = false;
  fixture.auth.mockReturnValue({ session: authorized, operation: 'check' });
  fixture.open.mockClear();
  expect(Index().type).toBe(HomeScreen);
  expect(fixture.open).not.toHaveBeenCalled();
  fixture.foreground = true;
  fixture.auth.mockReturnValue({ session: { status: 'validationRequired' } });
  expect(Index().props.href).toBe('/login');
  expect(fixture.open).not.toHaveBeenCalled();
});
