import type { SessionDto } from '@bunny-talks/contracts';
import type { PostgresSessionRepository, SessionState } from './postgres-session-repository.js';

/** A deliberately narrow transport capability; no creation or E2EE operations. */
export class SessionHttpService {
  public constructor(
    private readonly repository: Pick<
      PostgresSessionRepository,
      'read' | 'readWithCredentialRevision'
    >,
    private readonly firstDeviceEligible?: (session: SessionState) => Promise<boolean>,
  ) {}
  public authenticate(token: string): Promise<SessionState> {
    return this.repository.read(token);
  }
  public async read(token: string): Promise<SessionDto> {
    const { session, credentialRevision, credentialDescriptor } =
      await this.repository.readWithCredentialRevision(token);
    return {
      accountId: session.accountId,
      sessionId: session.id,
      deviceId: session.deviceId,
      deviceState: session.deviceState,
      expiresAt: session.expiresAt.toISOString(),
      firstDeviceBootstrapEligible:
        session.deviceState === 'pending' && (await this.firstDeviceEligible?.(session)) === true,
      credentialRevision,
      credentialDescriptor,
    };
  }
}
