import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch, HttpException } from '@nestjs/common';
import type { Response } from 'express';
import type { HttpErrorCode, HttpErrorResponse, HttpErrorStatus } from '@bunny-talks/contracts';
import { httpErrorCodes, httpErrorStatus } from '@bunny-talks/contracts';
import { AuthenticationError } from './auth/authentication-error.js';
import { PasswordVerifierError } from './auth/password-verifier.js';
import { RegistrationError } from './auth/registration/registration-error.js';
import { SessionError } from './auth/sessions/session-token.js';
import { ProfileHandleUnavailable } from './profile/postgres-profile.js';
import { databaseFailure, diagnostics } from './shared/observability/diagnostics.js';
import { InitialBootstrapError } from './vault/bootstrap/initial-bootstrap-error.js';
import { VaultRepositoryError } from './vault/vault-repository-error.js';

function publicCodeOf(error: unknown): HttpErrorCode {
  if (error instanceof ProfileHandleUnavailable) return 'PROFILE_HANDLE_UNAVAILABLE';
  if (error instanceof InitialBootstrapError) {
    if (error.code === 'OUTCOME_UNKNOWN') return 'OUTCOME_UNKNOWN';
    if (error.code === 'INVALID_AUTHENTICATION') return 'UNAUTHORIZED';
    return 'FORBIDDEN';
  }
  if (error instanceof VaultRepositoryError) {
    if (error.code === 'INVALID_INPUT' || error.code === 'INVALID_PUBLICATION')
      return 'BAD_REQUEST';
    return 'SERVICE_UNAVAILABLE';
  }
  if (error instanceof AuthenticationError) {
    if (error.code === 'INVALID_CREDENTIALS') return 'UNAUTHORIZED';
    if (error.code === 'RATE_LIMITED') return 'TOO_MANY_REQUESTS';
    if (error.code === 'OUTCOME_UNKNOWN') return 'OUTCOME_UNKNOWN';
    return 'SERVICE_UNAVAILABLE';
  }
  if (error instanceof RegistrationError) {
    switch (error.code) {
      case 'INVALID_EMAIL':
      case 'INVALID_REQUEST':
        return 'BAD_REQUEST';
      case 'INVALID_PROOF':
      case 'EMAIL_UNAVAILABLE':
        return 'INVALID_VERIFICATION';
      case 'FINALIZED':
        return 'CONFLICT';
      case 'TERMS_VERSION_OUTDATED':
        return 'TERMS_VERSION_OUTDATED';
      case 'RATE_LIMITED':
        return 'TOO_MANY_REQUESTS';
      case 'DELIVERY_UNAVAILABLE':
        return 'DELIVERY_UNAVAILABLE';
      case 'OUTCOME_UNKNOWN':
        return 'OUTCOME_UNKNOWN';
      case 'UNAVAILABLE':
        return 'SERVICE_UNAVAILABLE';
    }
  }
  if (error instanceof PasswordVerifierError) {
    if (error.code === 'INVALID_PASSWORD') return 'PASSWORD_REJECTED';
    if (error.code === 'BUSY') return 'TOO_MANY_REQUESTS';
    return 'SERVICE_UNAVAILABLE';
  }
  let status = 500;
  if (error instanceof SessionError) {
    if (error.code === 'OUTCOME_UNKNOWN') return 'OUTCOME_UNKNOWN';
    if (error.code === 'CONFLICT') return 'CONFLICT';
    status = error.code === 'INVALID_SESSION' ? 401 : error.code === 'INVALID_INPUT' ? 400 : 503;
  } else if (error instanceof HttpException) status = error.getStatus();
  // Only recognize the parser's fixed error types, never driver messages or arbitrary statuses.
  else if (typeof error === 'object' && error !== null && 'type' in error) {
    if (error.type === 'entity.too.large') status = 413;
    else if (
      error.type === 'entity.parse.failed' ||
      error.type === 'entity.verify.failed' ||
      error.type === 'request.aborted' ||
      error.type === 'request.size.invalid'
    )
      status = 400;
    else if (error.type === 'encoding.unsupported' || error.type === 'charset.unsupported')
      status = 415;
  }
  return httpErrorCodes[status as HttpErrorStatus]?.[0] ?? 'INTERNAL_ERROR';
}

export function classifyHttpError(error: unknown) {
  const code = publicCodeOf(error);
  return { status: httpErrorStatus(code), code };
}

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  public catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) {
      diagnostics.emit('ERROR', { event: 'http.error', reason: 'after_headers' });
      response.destroy();
      return;
    }
    const { status, code } = classifyHttpError(error);
    if (status >= 500) {
      const reason =
        status === 500
          ? 'internal'
          : code === 'OUTCOME_UNKNOWN'
            ? 'outcome_unknown'
            : 'unavailable';
      diagnostics.emit('ERROR', { event: 'http.error', reason, publicCode: code });
      const failure = databaseFailure(error);
      if (failure !== 'unexpected')
        diagnostics.emit('WARN', { event: 'database.error', reason: failure });
    }
    response.setHeader('Cache-Control', 'no-store');
    if (status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
    response.status(status).json({ error: { code } } satisfies HttpErrorResponse);
  }
}
