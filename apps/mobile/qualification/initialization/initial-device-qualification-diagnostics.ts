import type { SessionValidationStep } from '../../src/auth/sessions/session-workflow';
import type { HttpFailure } from '../../src/shared/http/application-http';
import { ApplicationHttpError } from '../../src/shared/http/application-http';
import type { InitialDeviceProgress } from '../../src/vault/bootstrap/initial-device-application';
import { InitialDeviceStoreCloseError } from '../../src/vault/bootstrap/local-store-close-error';

const unknownFailure = 'QUALIFICATION_ACTION_FAILED';
export const storeCloseFailure = 'INITIAL_DEVICE_STORE_CLOSE_FAILED';

const httpCategories = {
  configuration: 'HTTP_CONFIGURATION',
  request: 'HTTP_REQUEST',
  cancelled: 'HTTP_CANCELLED',
  status: 'HTTP_STATUS',
  network: 'HTTP_NETWORK',
  timeout: 'HTTP_TIMEOUT',
  redirect: 'HTTP_REDIRECT',
  response: 'HTTP_RESPONSE',
  size: 'HTTP_SIZE',
} satisfies Record<HttpFailure, string>;

const displayableStatuses = new Set([400, 401, 403, 404, 405, 413, 415, 422, 429, 500, 503]);

const applicationCodes = new Set([
  'ACCESS',
  'CONFLICT',
  'CONTEXT',
  'DIVERGENT_RESULT',
  'INITIAL_DEVICE_APPLICATION_CLOSED',
  'INITIAL_DEVICE_ATTEMPT_ABANDONED',
  'INITIAL_DEVICE_OPERATION_BUSY',
  'INVALID_INPUT',
  'INVALID_LOCAL_INITIALIZATION_INPUT',
  'INVALID_REGISTRATION_INPUT',
  'INVALID_REGISTRATION_RESPONSE',
  'INVALID_RESPONSE',
  'INVALID_STATE',
  'LOCAL_ATTEMPT_REQUIRED',
  'LOCAL_CONTEXT_ALREADY_EXISTS',
  'LOCAL_CONTEXT_DIVERGENT',
  'LOCAL_CONTEXT_NOT_REOPENABLE',
  'LOCAL_CONTEXT_REQUIRED',
  'LOCAL_CONTEXT_UNAVAILABLE',
  'LOGIN_REFUSED',
  'LOGIN_REPLAY_MISMATCH',
  'LOGIN_REPLAY_REFUSED',
  'LOGOUT_CONFIRMATION_REQUIRED',
  'OPERATION_BUSY',
  'OPERATION_NOT_FOUND',
  'ORIGINAL_SESSION_REQUIRED',
  'OUTCOME_UNKNOWN',
  'PASSWORD_CHECK_REQUIRED',
  'PARTIAL_STATE',
  'QUALIFICATION_RECOVERY_KEY_REQUIRED',
  'SESSION_INVALID',
  'SESSION_MISMATCH',
  'SESSION_OWNER_EXISTS',
  'SESSION_REPLAY_REQUIRED',
  'SESSION_SUPERSEDED',
  'SESSION_VALIDATION_REQUIRED',
  'STATE',
  'UNAVAILABLE',
]);

export function codeOf(error: unknown): string {
  try {
    if (error instanceof InitialDeviceStoreCloseError) return storeCloseFailure;
    if (error instanceof ApplicationHttpError) {
      const { kind, status } = error;
      if (typeof kind !== 'string' || !Object.hasOwn(httpCategories, kind)) return unknownFailure;
      const category = httpCategories[kind];
      return kind === 'status' && status !== undefined && displayableStatuses.has(status)
        ? `${category} ${status}`
        : category;
    }
    if (error instanceof Error) {
      const code: unknown = Object.getOwnPropertyDescriptor(error, 'code')?.value;
      if (typeof code === 'string' && applicationCodes.has(code)) return code;
    }
  } catch {
    return unknownFailure;
  }
  return unknownFailure;
}

const sessionSteps = {
  'persistence-read': 'Lecture de la persistance',
  'authenticated-request': 'Requête HTTP authentifiée',
  'session-dto': 'Validation du DTO et de son identité',
  'persistence-confirmation': 'Écriture et confirmation persistante',
} satisfies Record<SessionValidationStep, string>;

const localSteps = {
  reservation: 'Contrôle de réservation',
  dependencies: 'Chargement des dépendances',
  'local-crypto': 'Initialisation cryptographique locale',
} satisfies Record<
  Exclude<InitialDeviceProgress['step'], 'session-validation' | 'session-revalidation'>,
  string
>;

export function failureLabel(code: string, progress: InitialDeviceProgress | undefined): string {
  if (!progress || code === storeCloseFailure) return code;
  if ('sessionStep' in progress) {
    const step = progress.sessionStep && sessionSteps[progress.sessionStep];
    const phase = progress.step === 'session-revalidation' ? 'Revalidation de session' : undefined;
    return [phase, step, code].filter(Boolean).join(' · ');
  }
  return `${localSteps[progress.step]} · ${code}`;
}
