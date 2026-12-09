import { randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type {
  RegistrationComplete,
  RegistrationPrepare,
  RegistrationReceiptInput,
  RegistrationRequest,
} from '@bunny-talks/validation';
import { diagnostics } from '../../shared/observability/diagnostics.js';
import type {
  PostgresEmailRegistration,
  RegistrationEmailTransport,
} from './postgres-email-registration.js';
import { SmtpNotSubmittedError } from './postgres-email-registration.js';
import type { PostgresRegistrationLimits } from './postgres-registration-limits.js';
import type { RegistrationConfig } from './registration-config.js';
import { RegistrationError } from './registration-error.js';

/** The HTTP capability never projects the privileged internal receipt. */
export class RegistrationHttpService {
  public constructor(
    private readonly enabled?: {
      registration: PostgresEmailRegistration;
      transport: RegistrationEmailTransport;
      limits: PostgresRegistrationLimits;
      config: RegistrationConfig;
    },
  ) {}

  private requireEnabled() {
    if (!this.enabled) throw new RegistrationError('UNAVAILABLE');
    return this.enabled;
  }

  public async request(
    input: RegistrationRequest,
    source: string,
  ): Promise<{ status: 'accepted' }> {
    const { registration, transport, limits, config } = this.requireEnabled();
    await limits.cleanup();
    await limits.source('request', source);
    const lease = await limits.acquire('request');
    const started = performance.now();
    try {
      if (!transport.checkAvailability) throw new RegistrationError('DELIVERY_UNAVAILABLE');
      // Same readiness operation for every address, including suppressed requests.
      try {
        await transport.checkAvailability();
      } catch {
        diagnostics.emit('WARN', {
          event: 'smtp.error',
          phase: 'availability',
          reason: 'unavailable',
        });
        throw new RegistrationError('DELIVERY_UNAVAILABLE');
      }
      try {
        await registration.requestVerification(input, lease.id);
      } catch (error) {
        // The durable admission already succeeded. SMTP may have accepted DATA despite an error.
        // A 202 acknowledges only this request, never an email delivery. Do not expose this branch.
        if (!(error instanceof RegistrationError) || error.code !== 'DELIVERY_UNAVAILABLE')
          throw error;
        diagnostics.emit('WARN', {
          event: 'smtp.error',
          phase: 'submission',
          reason: error instanceof SmtpNotSubmittedError ? 'not_submitted' : 'uncertain',
        });
      }
      return { status: 'accepted' };
    } finally {
      // Hold the distributed request slot while padding; no unbounded queue of sleeping requests.
      await delay(
        Math.max(0, config.requestFloorMs + randomInt(101) - (performance.now() - started)),
      );
      await lease.release();
    }
  }

  public prepare(input: RegistrationPrepare, source: string) {
    return this.requireEnabled().registration.prepare(input, source);
  }

  public receipt(input: RegistrationReceiptInput, source: string) {
    return this.requireEnabled().registration.readReceipt(input, source);
  }

  public async complete(
    input: RegistrationComplete,
    source: string,
  ): Promise<{ status: 'account-created' }> {
    const { registration } = this.requireEnabled();
    await registration.finalize(input, source);
    return { status: 'account-created' };
  }
}
