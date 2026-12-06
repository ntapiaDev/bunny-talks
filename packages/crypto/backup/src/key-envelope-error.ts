export type KeyEnvelopeErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_ENVELOPE'
  | 'UNSUPPORTED_FORMAT'
  | 'LIMIT_EXCEEDED'
  | 'CONTEXT_MISMATCH'
  | 'AUTHENTICATION_FAILED'
  | 'CRYPTO_UNAVAILABLE';

/** Sanitized failure: no provider exception or secret is retained. */
export class KeyEnvelopeError extends Error {
  public constructor(public readonly code: KeyEnvelopeErrorCode) {
    super(code);
    this.name = 'KeyEnvelopeError';
  }
}
