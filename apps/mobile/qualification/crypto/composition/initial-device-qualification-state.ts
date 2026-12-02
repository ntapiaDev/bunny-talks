import type {
  createInitialDeviceApplication,
  LocalBootstrapDiscovery,
} from '../../../src/vault/bootstrap/initial-device-application';

type Application = ReturnType<typeof createInitialDeviceApplication>;
type SessionResult = Awaited<ReturnType<Application['validateOriginalSession']>>;
type LoginResult = Awaited<ReturnType<Application['login']>>;
type QualificationSessionStatus =
  SessionResult['status'] | 'not-checked' | 'divergent' | 'unavailable';

export type InitialDeviceQualificationState = {
  email: string;
  verificationToken: string;
  password: string;
  account: string;
  device: string;
  vaultId: string;
  sessionStatus: QualificationSessionStatus;
  discoveryStatus: LocalBootstrapDiscovery['status'] | undefined;
  recoveryKey: string;
  generatedKeyVisible: boolean;
};

export type InitialDeviceQualificationAction =
  | { readonly type: 'email'; readonly value: string }
  | { readonly type: 'verification-token'; readonly value: string }
  | { readonly type: 'password'; readonly value: string }
  | { readonly type: 'vault-id'; readonly value: string }
  | { readonly type: 'recovery-key-input'; readonly value: string }
  | { readonly type: 'recovery-key-generated'; readonly value: string }
  | { readonly type: 'clear-recovery-key' }
  | { readonly type: 'clear-secrets' }
  | { readonly type: 'registration-completed' }
  | { readonly type: 'login-result'; readonly value: LoginResult }
  | { readonly type: 'session-validation-result'; readonly value: SessionResult }
  | { readonly type: 'session-validation-failed' }
  | { readonly type: 'discovery-result'; readonly value: LocalBootstrapDiscovery };

export const initialDeviceQualificationState: InitialDeviceQualificationState = {
  email: '',
  verificationToken: '',
  password: '',
  account: '',
  device: '',
  vaultId: '',
  sessionStatus: 'not-checked',
  discoveryStatus: undefined,
  recoveryKey: '',
  generatedKeyVisible: false,
};

function clearContext(
  state: InitialDeviceQualificationState,
  sessionStatus: QualificationSessionStatus,
): InitialDeviceQualificationState {
  return {
    ...state,
    account: '',
    device: '',
    vaultId: '',
    sessionStatus,
    discoveryStatus: undefined,
  };
}

function applySessionResult(
  state: InitialDeviceQualificationState,
  result: SessionResult | LoginResult,
): InitialDeviceQualificationState {
  if (result.status !== 'active' && result.status !== 'needs-validation') {
    return clearContext(state, result.status);
  }
  const sameContext =
    state.account === result.session.accountId && state.device === result.session.deviceId;
  return {
    ...state,
    account: result.session.accountId,
    device: result.session.deviceId,
    vaultId: sameContext ? state.vaultId : '',
    discoveryStatus: sameContext ? state.discoveryStatus : undefined,
    sessionStatus: result.status,
  };
}

function applyDiscovery(
  state: InitialDeviceQualificationState,
  value: LocalBootstrapDiscovery,
): InitialDeviceQualificationState {
  if ('context' in value) {
    const matchesSession =
      (!state.account || state.account === value.context.account) &&
      (!state.device || state.device === value.context.device);
    return {
      ...state,
      account: value.context.account,
      device: value.context.device,
      vaultId: matchesSession ? value.context.vaultId : '',
      sessionStatus:
        state.sessionStatus === 'active' && !matchesSession ? 'divergent' : state.sessionStatus,
      discoveryStatus: value.status,
    };
  }
  const hasSessionIdentity =
    state.sessionStatus === 'active' || state.sessionStatus === 'needs-validation';
  return {
    ...state,
    account: hasSessionIdentity ? state.account : '',
    device: hasSessionIdentity ? state.device : '',
    vaultId: '',
    discoveryStatus: value.status,
  };
}

export function isValidQualificationVaultId(value: string): boolean {
  return /^[A-Za-z0-9_-]{21}[AQgw]$/.test(value);
}

export function initialDeviceQualificationReducer(
  state: InitialDeviceQualificationState,
  action: InitialDeviceQualificationAction,
): InitialDeviceQualificationState {
  switch (action.type) {
    case 'email':
      return { ...state, email: action.value };
    case 'verification-token':
      return { ...state, verificationToken: action.value };
    case 'password':
      return { ...state, password: action.value };
    case 'vault-id':
      return { ...state, vaultId: action.value };
    case 'recovery-key-input':
      return { ...state, recoveryKey: action.value, generatedKeyVisible: false };
    case 'recovery-key-generated':
      return { ...state, recoveryKey: action.value, generatedKeyVisible: true };
    case 'clear-recovery-key':
      return { ...state, recoveryKey: '', generatedKeyVisible: false };
    case 'clear-secrets':
      return {
        ...state,
        password: '',
        verificationToken: '',
        recoveryKey: '',
        generatedKeyVisible: false,
      };
    case 'registration-completed':
      return { ...state, password: '', verificationToken: '' };
    case 'login-result':
      return { ...applySessionResult(state, action.value), password: '' };
    case 'session-validation-result':
      return applySessionResult(state, action.value);
    case 'session-validation-failed':
      return clearContext(state, 'unavailable');
    case 'discovery-result':
      return applyDiscovery(state, action.value);
  }
}
