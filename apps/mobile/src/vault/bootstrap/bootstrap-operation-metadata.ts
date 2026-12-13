import { initialBootstrapOperationMetadataKey } from './bootstrap-metadata-keys.ts';
import { MAX_BOOTSTRAP_JOURNAL_LENGTH } from './bootstrap-operation-record.ts';
import type { BootstrapStoreContext } from './bootstrap-store-context.ts';

interface BootstrapMetadataStorage {
  getMetadata(key: string): Promise<string | null>;
  compareAndSetMetadata(key: string, expected: string | null, next: string): Promise<boolean>;
}

export async function compareAndReadMetadata(
  store: BootstrapMetadataStorage,
  key: string,
  expected: string | null,
  next: string,
) {
  let acquired: boolean | undefined;
  try {
    acquired = await store.compareAndSetMetadata(key, expected, next);
  } catch {
    // Readback can establish durability after a lost response.
  }
  return { acquired, observed: await store.getMetadata(key) };
}

export interface BootstrapOperationMetadataStore {
  assertAvailable(): void;
  read(expectedPublicationDigest?: string): Promise<string | null>;
  compareAndSet(
    expected: string | null,
    next: string,
    expectedPublicationDigest: string,
  ): Promise<{ readonly acquired: boolean | undefined; readonly observed: string | null }>;
}

interface ExistingBootstrapAttempt {
  readonly publicationBytes: Uint8Array;
  readonly operationMetadata: string | null;
}

export interface ExistingBootstrapMetadataStore extends BootstrapOperationMetadataStore {
  readonly context: BootstrapStoreContext;
  readAttempt(): Promise<ExistingBootstrapAttempt>;
}

export function createBootstrapOperationMetadataStore(
  withStore: <T>(
    work: (store: BootstrapMetadataStorage) => Promise<T>,
    expectedPublicationDigest?: string,
  ) => Promise<T>,
  assertAvailable: () => void,
): BootstrapOperationMetadataStore {
  return {
    assertAvailable,
    read: (expectedPublicationDigest) =>
      withStore(
        (store) => store.getMetadata(initialBootstrapOperationMetadataKey),
        expectedPublicationDigest,
      ),
    async compareAndSet(expected, next, expectedPublicationDigest) {
      if (
        typeof next !== 'string' ||
        next.length > MAX_BOOTSTRAP_JOURNAL_LENGTH ||
        typeof expectedPublicationDigest !== 'string'
      ) {
        throw new Error('Invalid bootstrap journal value');
      }
      return withStore(
        (store) =>
          compareAndReadMetadata(store, initialBootstrapOperationMetadataKey, expected, next),
        expectedPublicationDigest,
      );
    },
  };
}
