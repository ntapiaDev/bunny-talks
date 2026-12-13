import { createHmac } from 'node:crypto';
import type { CredentialDescriptor } from '@bunny-talks/validation';
import type { installationLoginSchema } from '@bunny-talks/validation';
import { canonicalizeLoginEmail } from '@bunny-talks/validation';
import { recordDatabaseFailure } from '../../shared/observability/diagnostics.js';
import { AuthenticationError } from '../authentication-error.js';
import { PasswordVerifierError } from '../password-verifier.js';
import type { PostgresSessionRepository } from '../sessions/postgres-session-repository.js';
import { SessionError } from '../sessions/session-token.js';
import { isUsableLoginCredential, VerifiedLogin } from '../verified-login.js';
import type { PostgresLoginCredentials } from './postgres-login-credentials.js';
import type { PostgresLoginLimits } from './postgres-login-limits.js';

interface Dependencies {
  readonly decoyKey: Uint8Array;
  readonly credentials: Pick<PostgresLoginCredentials, 'find'>;
  readonly limits: Pick<PostgresLoginLimits, 'admit' | 'admitDescriptor' | 'acquire' | 'cleanup'>;
  readonly sessions: Pick<PostgresSessionRepository, 'createAfterLogin'>;
}

/** Orchestrates admission, unlocked password computation, and atomic session creation. */
export class LoginService {
  public constructor(private readonly dependencies?: Dependencies) {}

  public async descriptor(email: string, source: string): Promise<CredentialDescriptor> {
    if (!this.dependencies) throw new AuthenticationError('UNAVAILABLE');
    const { credentials, limits, decoyKey } = this.dependencies;
    const { canonical } = canonicalizeLoginEmail(email);
    try {
      await limits.cleanup();
      await limits.admitDescriptor(source);
      const credential = await credentials.find(canonical);
      // Do the HMAC on both branches. The decoy has no row or per-address state.
      const decoy = createHmac('sha256', decoyKey)
        .update('bunny-talks/authentication/v1/decoy-salt\n' + canonical)
        .digest()
        .subarray(0, 16)
        .toString('base64url');
      return isUsableLoginCredential(credential)
        ? credential.descriptor
        : { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: decoy };
    } catch (error) {
      if (error instanceof AuthenticationError) throw error;
      recordDatabaseFailure(error);
      throw new AuthenticationError('UNAVAILABLE');
    }
  }

  public async login(input: ReturnType<typeof installationLoginSchema.parse>, source: string) {
    if (!this.dependencies) throw new AuthenticationError('UNAVAILABLE');
    const { credentials, limits, sessions } = this.dependencies;
    const { canonical } = canonicalizeLoginEmail(input.email);
    try {
      await limits.cleanup();
      await limits.admit(source, canonical);
      const reservation: { lease?: Awaited<ReturnType<typeof limits.acquire>> } = {};
      try {
        const verified = await VerifiedLogin.verify(
          input.credentialSecret,
          input.descriptor,
          await credentials.find(canonical),
          async () => {
            reservation.lease = await limits.acquire();
            return reservation.lease.expiresAt;
          },
        );
        if (!verified) throw new AuthenticationError('INVALID_CREDENTIALS');
        if (!reservation.lease) throw new AuthenticationError('UNAVAILABLE');
        return await sessions.createAfterLogin(verified, reservation.lease.id, input);
      } finally {
        await reservation.lease?.release();
      }
    } catch (error) {
      if (error instanceof AuthenticationError) throw error;
      if (error instanceof PasswordVerifierError) {
        throw new AuthenticationError(error.code === 'BUSY' ? 'BUSY' : 'CRYPTO_UNAVAILABLE');
      }
      if (error instanceof SessionError) {
        if (error.code === 'CONFLICT') throw error;
        throw new AuthenticationError(
          error.code === 'INVALID_SESSION'
            ? 'INVALID_CREDENTIALS'
            : error.code === 'OUTCOME_UNKNOWN'
              ? 'OUTCOME_UNKNOWN'
              : 'UNAVAILABLE',
        );
      }
      recordDatabaseFailure(error);
      throw new AuthenticationError('UNAVAILABLE');
    }
  }
}
