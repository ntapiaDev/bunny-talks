import type { BootstrapOperationMetadataStore } from './bootstrap-operation-metadata.ts';
import type { BootstrapStoreContext } from './bootstrap-store-context.ts';
import type {
  ActivationPasswordVerification,
  RecoveryKeyVerificationCapability,
} from './initial-device-bootstrap.ts';

export type LocalBootstrapRequest =
  | {
      mode: 'create';
      password: string;
      recoveryKey: Uint8Array;
      credentialDescriptor: string;
      assertCurrent?: () => void;
    }
  | {
      mode: 'resume';
      access:
        { type: 'password'; password: string } | { type: 'recovery'; recoveryKey: Uint8Array };
    }
  | { mode: 'replay' };

export interface LocalBootstrapAttempt extends RecoveryKeyVerificationCapability {
  readonly context: BootstrapStoreContext;
  readonly publication: Uint8Array;
  readonly publicationDigest: string;
  readonly bootstrapOperationMetadata: BootstrapOperationMetadataStore;
  verifyActivationPassword(input: {
    readonly account: string;
    readonly vaultId: string;
    readonly publicationBytes: Uint8Array;
    readonly password: string;
    readonly credentialDescriptor: string;
  }): Promise<ActivationPasswordVerification>;
}

export interface LocalBootstrapHandle {
  readonly bootstrap: LocalBootstrapAttempt;
  close(): Promise<void>;
}

export type OpenLocalBootstrap = (
  context: BootstrapStoreContext,
  request: LocalBootstrapRequest,
) => Promise<LocalBootstrapHandle>;

/** An owner keeps its issuer private. Recognition prevents substitution at the application boundary. */
export function createBootstrapCapabilityAuthority() {
  const issued = new WeakSet<object>();
  return {
    issue<T extends object>(capability: T): Readonly<T> {
      issued.add(capability);
      return Object.freeze(capability);
    },
    recognizes(capability: object): boolean {
      return issued.has(capability);
    },
  };
}
