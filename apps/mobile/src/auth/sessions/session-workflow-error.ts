export class SessionWorkflowError extends Error {
  public constructor(
    readonly code:
      | 'INVALID_INPUT'
      | 'INVALID_RESPONSE'
      | 'LOGIN_REFUSED'
      | 'LOGIN_REPLAY_MISMATCH'
      | 'LOGIN_REPLAY_REFUSED'
      | 'PASSWORD_CHECK_REQUIRED'
      | 'PASSWORD_COMPROMISED'
      | 'PASSWORD_CHECK_UNAVAILABLE'
      | 'TERMS_VERSION_OUTDATED'
      | 'REGISTRATION_HISTORICAL'
      | 'REGISTRATION_PENDING'
      | 'SESSION_MISMATCH'
      | 'SESSION_OWNER_EXISTS'
      | 'OPERATION_BUSY'
      | 'SESSION_INVALID'
      | 'SESSION_VALIDATION_REQUIRED'
      | 'SESSION_REPLAY_REQUIRED'
      | 'SESSION_SUPERSEDED'
      | 'LOGOUT_CONFIRMATION_REQUIRED',
    options?: ErrorOptions,
  ) {
    super(`Session workflow: ${code}`, options);
    this.name = 'SessionWorkflowError';
  }
}
