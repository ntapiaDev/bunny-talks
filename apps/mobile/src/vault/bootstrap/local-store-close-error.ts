/** A local storage handle was acquired but its release could not be confirmed. */
export class LocalStoreCloseError extends Error {
  readonly code = 'UNAVAILABLE';

  constructor() {
    super('Local storage closure could not be confirmed');
    this.name = 'LocalStoreCloseError';
  }
}

/** Once detected, the application retains this refusal for the lifetime of the façade. */
export class InitialDeviceStoreCloseError extends Error {
  readonly code = 'INITIAL_DEVICE_STORE_CLOSE_FAILED';

  constructor() {
    super('INITIAL_DEVICE_STORE_CLOSE_FAILED');
    this.name = 'InitialDeviceStoreCloseError';
  }
}
