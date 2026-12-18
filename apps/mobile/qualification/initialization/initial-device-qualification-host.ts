import { Platform } from 'react-native';
import { syntheticRegistrationTermsVersion } from '@bunny-talks/validation';
import { createPasswordCheck } from '../../src/auth/password-check';
import type {
  RegistrationCompleteInput,
  RegistrationRequestInput,
  RegistrationRetryInput,
} from '../../src/auth/registration-workflow';
import { createExpoSessionWorkflow } from '../../src/auth/sessions/expo-session-workflow';
import type { VerifiedLogin } from '../../src/auth/sessions/session-workflow';
import { mobilePasswordRange } from '../../src/shared/http/http-composition';
import type {
  InitialDeviceProgressObserver,
  LocalInitializationInput,
} from '../../src/vault/bootstrap/initial-device-application';
import { createInitialDeviceApplication } from '../../src/vault/bootstrap/initial-device-application';
import { createInitialDeviceQualificationRuntime } from './initial-device-qualification-runtime';

type Application = ReturnType<typeof createQualificationApplication>;

export const qualificationRegistrationDetails = {
  birthDate: '1990-02-28',
  termsVersion: syntheticRegistrationTermsVersion,
} as const;

function configuredOrigin(): string | undefined {
  if (process.env.EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION !== 'initialization') {
    return undefined;
  }
  if (Platform.OS === 'ios') return 'https://localhost:30443';
  if (Platform.OS !== 'android') return undefined;
  const origin = process.env.EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN;
  return origin === 'https://10.0.2.2:30443' ? origin : undefined;
}

function createQualificationApplication(
  origin: string,
  runtime: ReturnType<typeof createInitialDeviceQualificationRuntime>,
) {
  const auth = createExpoSessionWorkflow({
    origin,
    timeoutMs: 15_000,
    maxResponseBytes: 256 * 1024,
  });
  const app = createInitialDeviceApplication({
    ...auth,
    recoveryBackupConfirmation: {
      confirmRecoveryBackup: (input) => runtime.presentRecoveryConfirmation(input),
    },
  });
  const passwordCheck = createPasswordCheck(mobilePasswordRange, { checkOnDemand: false });
  let proof: VerifiedLogin | undefined;
  let inputScope = new AbortController();
  let activateFresh: Awaited<ReturnType<typeof app.initializeLocal>>['activate'];
  function discardProof() {
    inputScope.abort();
    inputScope = new AbortController();
    proof?.discard();
    proof = undefined;
  }

  return {
    ...app,
    checkNewPassword: passwordCheck.check,
    confirmNewPassword: passwordCheck.confirm,
    cancelPasswordCheck: passwordCheck.cancel,
    requestEmailVerification: (input: RegistrationRequestInput) =>
      app.runWithoutLocalAttempt(() => auth.sessions.requestRegistration(input)),
    async completeEmailVerification(input: RegistrationCompleteInput) {
      const result = await app.runWithoutLocalAttempt(() =>
        auth.sessions.completeRegistration(input, passwordCheck),
      );
      passwordCheck.cancel();
      return result;
    },
    async retryEmailVerification(input: RegistrationRetryInput) {
      const result = await app.runWithoutLocalAttempt(() =>
        auth.sessions.retryRegistration(input, passwordCheck),
      );
      passwordCheck.cancel();
      return result;
    },
    async readEmailVerificationReceipt(token: string) {
      const result = await app.runWithoutLocalAttempt(() =>
        auth.sessions.readRegistrationReceipt({ token }),
      );
      if (result.status !== 'missing') passwordCheck.cancel();
      return result;
    },
    login(input: unknown) {
      return app.runWithoutLocalAttempt(() => {
        discardProof();
        const current = inputScope;
        return auth.sessions.login(input, (checked) => {
          if (current.signal.aborted) checked.discard();
          else proof = checked;
        });
      });
    },
    async initializeLocal(
      input:
        | Exclude<LocalInitializationInput, { mode: 'create' }>
        | Omit<Extract<LocalInitializationInput, { mode: 'create' }>, 'verifiedLogin'>,
      observe?: InitialDeviceProgressObserver,
    ) {
      const signal = inputScope.signal;
      if (input.mode !== 'create') return app.initializeLocal({ ...input, signal }, observe);
      const evidence = proof;
      proof = undefined;
      if (!evidence) {
        input.recoveryKey.fill(0);
        throw Object.assign(new Error(), { code: 'ORIGINAL_SESSION_REQUIRED' });
      }
      try {
        const opened = await app.initializeLocal(
          {
            ...input,
            verifiedLogin: evidence,
            signal,
          },
          observe,
        );
        activateFresh = opened.activate;
        return { status: opened.status };
      } finally {
        evidence.discard();
      }
    },
    async activate(input: { readonly password?: string; readonly recoveryKey: Uint8Array }) {
      if (activateFresh) {
        const activate = activateFresh;
        activateFresh = undefined;
        return activate(input.recoveryKey);
      }
      if (input.password === undefined) {
        input.recoveryKey.fill(0);
        throw Object.assign(new Error(), { code: 'ORIGINAL_SESSION_REQUIRED' });
      }
      return app.activate({
        password: input.password,
        recoveryKey: input.recoveryKey,
        signal: inputScope.signal,
      });
    },
    replayActivation(input: Omit<Parameters<typeof app.replayActivation>[0], 'signal'>) {
      return app.replayActivation({ ...input, signal: inputScope.signal });
    },
    discardSensitiveInput() {
      discardProof();
      passwordCheck.cancel();
      app.discardVerifiedPassword();
    },
    abandonLocalAttempt() {
      discardProof();
      activateFresh = undefined;
      return app.abandonLocalAttempt();
    },
    close() {
      discardProof();
      activateFresh = undefined;
      passwordCheck.cancel();
      return app.close();
    },
  };
}

const origin = configuredOrigin();
let application: Application | undefined;
const runtime = createInitialDeviceQualificationRuntime(async () => {
  await application?.close();
});

if (origin) {
  try {
    application = createQualificationApplication(origin, runtime);
  } catch {
    application = undefined;
  }
}

/** One owner for this qualification JavaScript runtime; React screens only borrow it. */
export type InitialDeviceQualificationApplication = Application;

export const initialDeviceQualificationHost = Object.freeze(
  Object.assign(runtime, { application }),
);
