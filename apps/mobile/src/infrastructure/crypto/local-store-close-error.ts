/** A local storage handle was acquired but its release could not be confirmed. */
export class LocalStoreCloseError extends Error {
  readonly code = 'UNAVAILABLE';

  constructor() {
    super('Local storage closure could not be confirmed');
    this.name = 'LocalStoreCloseError';
  }
}
