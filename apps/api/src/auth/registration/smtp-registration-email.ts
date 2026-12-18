import { createTransport } from 'nodemailer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import { loginEmailSchema } from '@bunny-talks/validation';
import { parseOpaqueToken } from '../sessions/session-token.js';
import type { RegistrationEmailTransport } from './postgres-email-registration.js';
import { SmtpNotSubmittedError } from './postgres-email-registration.js';
import type { RegistrationConfig } from './registration-config.js';
import { RegistrationError } from './registration-error.js';

const verificationMessages: Record<
  'en' | 'fr',
  (token: string, expiresAt: string) => { subject: string; text: string }
> = {
  en: (token, expiresAt) => ({
    subject: 'Verify your Bunny Talks email',
    text: `Open Bunny Talks and paste this verification proof:\n\n${token}\n\nExpires at ${expiresAt}.\nIf you did not request this, ignore this message.`,
  }),
  fr: (token, expiresAt) => ({
    subject: 'Vérifie ton adresse e-mail Bunny Talks',
    text: `Ouvre Bunny Talks et colle cette preuve de vérification :\n\n${token}\n\nElle expire à ${expiresAt}.\nSi tu n’as pas fait cette demande, ignore ce message.`,
  }),
};

/** Real SMTP only. TLS certificate verification is mandatory, including in development. */
export class SmtpRegistrationEmail implements RegistrationEmailTransport {
  public constructor(private readonly config: RegistrationConfig['smtp']) {}

  private options() {
    return {
      host: this.config.host,
      port: this.config.port,
      secure: this.config.secure,
      requireTLS: !this.config.secure,
      auth: { user: this.config.user, pass: this.config.password },
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' as const },
      connectionTimeout: this.config.timeoutMs,
      greetingTimeout: this.config.timeoutMs,
      socketTimeout: this.config.timeoutMs,
      dnsTimeout: this.config.timeoutMs,
      logger: false as const,
      debug: false,
      disableFileAccess: true,
      disableUrlAccess: true,
      name: 'bunny-talks',
    };
  }

  /** Nodemailer's documented SMTPConnection API permits closing an entire timed-out probe. */
  public async checkAvailability(): Promise<void> {
    const connection = new SMTPConnection(this.options());
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          connection.close();
          reject(new Error('timeout'));
        }, this.config.timeoutMs);
        const finish = (error?: Error | null) => {
          clearTimeout(timer);
          connection.close();
          if (error) reject(error);
          else resolve();
        };
        connection.once('error', finish);
        connection.connect((error?: Error | null) => {
          if (error) {
            finish(error);
            return;
          }
          connection.login({ user: this.config.user, pass: this.config.password }, finish);
        });
      });
    } catch {
      throw new RegistrationError('DELIVERY_UNAVAILABLE');
    } finally {
      connection.close();
    }
  }

  public async submitVerification(
    message: Readonly<{ to: string; token: string; expiresAt: Date; language?: 'fr' | 'en' }>,
  ): Promise<void> {
    try {
      if (
        !loginEmailSchema.safeParse(message.to).success ||
        !Number.isFinite(message.expiresAt.getTime())
      )
        throw new Error('Invalid message');
      const proof = parseOpaqueToken(message.token, 'e1');
      proof.hash.fill(0);
    } catch {
      throw new SmtpNotSubmittedError();
    }
    const transporter = createTransport(this.options());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const result = await transporter.sendMail({
        from: { name: 'Bunny Talks', address: this.config.from },
        to: { address: message.to, name: '' },
        envelope: { from: this.config.from, to: [message.to] },
        // No GET endpoint or URL: mailbox scanners cannot consume this proof.
        ...verificationMessages[message.language ?? 'en'](
          message.token,
          message.expiresAt.toISOString(),
        ),
        signal: controller.signal,
      });
      if (result.accepted.length !== 1 || result.rejected.length !== 0) throw new Error('Rejected');
    } catch (error) {
      // Nodemailer reports these errors before sending the message body.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'EAUTH' ||
          (error.code === 'EENVELOPE' &&
            'command' in error &&
            (error.command === 'MAIL FROM' || error.command === 'RCPT TO')))
      )
        throw new SmtpNotSubmittedError();
      throw new RegistrationError('DELIVERY_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
      transporter.close();
    }
  }
}
