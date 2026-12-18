export class RegistrationError extends Error {
  public constructor(
    public readonly code:
      | 'INVALID_EMAIL'
      | 'INVALID_REQUEST'
      | 'TERMS_VERSION_OUTDATED'
      | 'INVALID_PROOF'
      | 'EMAIL_UNAVAILABLE'
      | 'FINALIZED'
      | 'DELIVERY_UNAVAILABLE'
      | 'OUTCOME_UNKNOWN'
      | 'RATE_LIMITED'
      | 'UNAVAILABLE',
  ) {
    super(code);
    this.name = 'RegistrationError';
  }
}
