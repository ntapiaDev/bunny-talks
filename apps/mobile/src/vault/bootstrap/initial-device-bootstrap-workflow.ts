import type { SessionDto } from '@bunny-talks/contracts';
import { encodeBase64Url } from '@bunny-talks/crypto-backup/base64url';
import type {
  CredentialDescriptor,
  VaultBootstrapInput,
  VaultBootstrapReceiptInput,
} from '@bunny-talks/validation';
import { loginSchema, maxVaultPublicationBytes } from '@bunny-talks/validation';
import type { BootstrapSessionAccess } from '../../auth/sessions/session-workflow';
import type { ApplicationHttpResponse } from '../../shared/http/application-http';
import { isHttpRequestNotSent, isHttpStatus } from '../../shared/http/application-http';
import type {
  BootstrapOperationMetadataStore,
  ExistingBootstrapMetadataStore,
} from './bootstrap-operation-metadata';
import { createBootstrapOperationPersistence } from './bootstrap-operation-persistence';
import type { BootstrapRejectionCode, InitialBootstrapContext } from './bootstrap-operation-record';
import { validBootstrapContext } from './bootstrap-operation-record';
import type {
  ActivationPasswordVerification,
  PreparedInitialBootstrap,
  RecoveryBackupConfirmationCapability,
} from './initial-device-bootstrap';
import {
  InitialBootstrapProtocolError,
  prepareInitialBootstrap,
  validateInitialBootstrapResult,
} from './initial-device-bootstrap';
import type { LocalBootstrapAttempt, LocalBootstrapHandle } from './local-bootstrap-capabilities';
import { LocalStoreCloseError } from './local-store-close-error';

export interface BootstrapHttpClient {
  requestWithStatus(input: {
    readonly path: string;
    readonly method: 'POST';
    readonly bearerToken: string;
    readonly body: unknown;
    readonly expectedStatuses: readonly number[];
    readonly uniqueJsonKeys?: boolean;
  }): Promise<ApplicationHttpResponse>;
}

export type InitialBootstrapOutcome =
  | { readonly status: 'not-sent' }
  | { readonly status: 'emission-uncertain' }
  | { readonly status: 'activation-auth-refused' }
  | { readonly status: 'receipt-unavailable' }
  | { readonly status: 'receipt-unknown' }
  | {
      readonly status: 'rejected';
      readonly source: 'server';
      readonly code: BootstrapRejectionCode;
    }
  | {
      readonly status: 'rejected';
      readonly source: 'local-journal';
      readonly code?: BootstrapRejectionCode;
    }
  | { readonly status: 'committed'; readonly source: 'server' | 'local-journal' }
  | { readonly status: 'conflict' }
  | { readonly status: 'divergent' };

class InitialBootstrapWorkflowError extends Error {
  public constructor(
    readonly code: 'INVALID_INPUT' | 'OPERATION_NOT_FOUND' | 'INVALID_STATE' | 'OPERATION_BUSY',
  ) {
    super(`Initial bootstrap workflow: ${code}`);
    this.name = 'InitialBootstrapWorkflowError';
  }
}

type ReceiptMetadata = LocalBootstrapAttempt | ExistingBootstrapMetadataStore;

type BootstrapInput<Local = LocalBootstrapAttempt> = {
  readonly context: InitialBootstrapContext;
  readonly local: Local;
};

function snapshotWarmAttempt(local: LocalBootstrapAttempt) {
  const publication = local.publication;
  if (
    !(publication instanceof Uint8Array) ||
    publication.length === 0 ||
    publication.length > maxVaultPublicationBytes
  ) {
    throw new InitialBootstrapWorkflowError('INVALID_INPUT');
  }
  return { local, publication };
}

function snapshotReceiptSource(local: ReceiptMetadata) {
  if ('readAttempt' in local) return { readAttempt: local.readAttempt.bind(local) };
  return snapshotWarmAttempt(local);
}

type Journal = ReturnType<typeof createBootstrapOperationPersistence>;
type ActiveOperation = {
  readonly journal: Journal;
  readonly metadata: BootstrapOperationMetadataStore;
  readonly bearerToken: string;
  readonly installation: string;
  readonly descriptor: CredentialDescriptor;
  readonly sessionId: string;
  readonly expiresAt: number;
  readonly requireRevalidation: () => void;
};
const activeMetadata = new WeakSet<BootstrapOperationMetadataStore>();

function requirePasswordProof(
  proof: ActivationPasswordVerification,
  prepared: PreparedInitialBootstrap,
) {
  if (
    proof?.method !== 'account-vault-v1-password-open' ||
    proof.account !== prepared.request.account ||
    proof.vaultId !== prepared.request.vaultId ||
    proof.publicationDigest !== prepared.candidateDigest
  ) {
    throw new InitialBootstrapWorkflowError('INVALID_INPUT');
  }
}

export function createInitialDeviceBootstrapWorkflow(dependencies: {
  readonly http: BootstrapHttpClient;
  readonly randomUuid: () => string;
  readonly session: BootstrapSessionAccess;
  readonly recoveryBackupConfirmation: RecoveryBackupConfirmationCapability;
  /** Bound by composition to the local owner that issued the capabilities. */
  readonly recognizesLocalCapability: (capability: object) => boolean;
}) {
  const { http, randomUuid, session, recoveryBackupConfirmation, recognizesLocalCapability } =
    dependencies;
  let busy = false;
  async function run<Local extends ReceiptMetadata, Source>(
    input: BootstrapInput<Local>,
    snapshot: (local: Local) => Source,
    work: (
      operation: ActiveOperation,
      context: InitialBootstrapContext,
      source: Source,
      sessionDto: SessionDto,
    ) => Promise<InitialBootstrapOutcome>,
    receiptOnly = false,
  ): Promise<InitialBootstrapOutcome> {
    if (busy) throw new InitialBootstrapWorkflowError('OPERATION_BUSY');
    const { local } = input;
    if (!recognizesLocalCapability(local)) {
      throw new InitialBootstrapWorkflowError('INVALID_INPUT');
    }
    const metadata: BootstrapOperationMetadataStore =
      'bootstrapOperationMetadata' in local ? local.bootstrapOperationMetadata : local;
    if (activeMetadata.has(metadata)) throw new InitialBootstrapWorkflowError('OPERATION_BUSY');
    busy = true;
    activeMetadata.add(metadata);
    try {
      const context = { ...input.context };
      if (
        !validBootstrapContext(context) ||
        context.account !== local.context.account ||
        context.device !== local.context.device ||
        context.vaultId !== local.context.vaultId
      ) {
        throw new InitialBootstrapWorkflowError('INVALID_INPUT');
      }
      const source = snapshot(local);
      return await session.withValidatedSession(async (current, requireRevalidation) => {
        const dto = current.session;
        if (
          dto.accountId !== context.account ||
          dto.deviceId !== context.device ||
          (!receiptOnly && dto.sessionId !== context.sessionId)
        )
          throw new InitialBootstrapWorkflowError('INVALID_INPUT');
        const operation = {
          journal: createBootstrapOperationPersistence(metadata, {
            ...context,
            sessionId: dto.sessionId,
          }),
          metadata,
          bearerToken: current.sessionToken,
          sessionId: dto.sessionId,
          installation: current.installation,
          descriptor: dto.credentialDescriptor,
          expiresAt: Date.parse(dto.expiresAt),
          requireRevalidation,
        };
        metadata.assertAvailable();
        return work(operation, context, source, dto);
      });
    } finally {
      activeMetadata.delete(metadata);
      busy = false;
    }
  }

  async function verifyForActivation(
    operation: ActiveOperation,
    local: LocalBootstrapAttempt,
    input: Omit<
      Parameters<LocalBootstrapAttempt['verifyActivationPassword']>[0],
      'credentialDescriptor'
    >,
  ) {
    const proof = await local.verifyActivationPassword({
      ...input,
      credentialDescriptor: JSON.stringify(operation.descriptor),
    });
    const secret = proof?.credentialSecret;
    if (!(secret instanceof Uint8Array) || secret.length !== 32) {
      secret?.fill(0);
      throw new InitialBootstrapWorkflowError('INVALID_STATE');
    }
    try {
      return { proof, credentialSecret: encodeBase64Url(secret) };
    } finally {
      secret.fill(0);
    }
  }

  async function emit(
    operation: ActiveOperation,
    prepared: PreparedInitialBootstrap,
    raw: string,
    action: { credentialSecret: string } | { originSessionId: string },
  ): Promise<InitialBootstrapOutcome> {
    operation.metadata.assertAvailable();
    const receipt = 'originSessionId' in action;
    if (operation.expiresAt <= Date.now()) {
      return { status: receipt ? 'receipt-unavailable' : 'not-sent' };
    }
    const candidate = {
      installation: operation.installation,
      request: prepared.request,
      candidateDigest: prepared.candidateDigest,
    };
    const body = receipt
      ? ({
          ...candidate,
          originSessionId: action.originSessionId,
        } satisfies VaultBootstrapReceiptInput)
      : ({
          ...candidate,
          originSessionId: operation.sessionId,
          credentialSecret: action.credentialSecret,
          descriptor: operation.descriptor,
        } satisfies VaultBootstrapInput);
    let response: ApplicationHttpResponse;
    try {
      response = await http.requestWithStatus({
        path: receipt ? '/v1/vault/bootstrap/receipt' : '/v1/vault/bootstrap',
        method: 'POST',
        bearerToken: operation.bearerToken,
        body,
        expectedStatuses: receipt ? [200, 202] : [200],
        uniqueJsonKeys: true,
      });
    } catch (error) {
      if (error instanceof LocalStoreCloseError) throw error;
      if (isHttpStatus(error, 401)) {
        operation.requireRevalidation();
        return { status: receipt ? 'receipt-unavailable' : 'activation-auth-refused' };
      }
      if (receipt) return { status: 'receipt-unavailable' };
      return { status: isHttpRequestNotSent(error) ? 'not-sent' : 'emission-uncertain' };
    }
    let result: ReturnType<typeof validateInitialBootstrapResult>;
    try {
      result = validateInitialBootstrapResult(response.body, prepared);
    } catch (error) {
      if (error instanceof InitialBootstrapProtocolError) return { status: 'divergent' };
      throw error;
    }
    if (
      response.status !== (result.status === 'unknown' ? 202 : 200) ||
      (!receipt && result.status === 'unknown')
    )
      return { status: 'divergent' };

    const status = result.status;
    if (status === 'unknown') return { status: 'receipt-unknown' };
    try {
      const saved = await operation.journal.transition(
        raw,
        prepared,
        status === 'rejected' ? { status, code: result.result.code } : { status },
        receipt,
      );
      operation.metadata.assertAvailable();
      if (saved.status === 'not-written') return { status: 'emission-uncertain' };
    } catch (error) {
      if (error instanceof LocalStoreCloseError) throw error;
      return { status: 'emission-uncertain' };
    }
    switch (status) {
      case 'rejected':
        return { status, source: 'server', code: result.result.code };
      case 'committed':
        return { status, source: 'server' };
      case 'conflict':
        return { status };
    }
  }

  async function readSaved(
    operation: ActiveOperation,
    dto: SessionDto,
    source: ReturnType<typeof snapshotReceiptSource>,
  ) {
    if ('readAttempt' in source) {
      const existing = await source.readAttempt();
      return operation.journal.restore(
        existing.operationMetadata,
        dto,
        existing.publicationBytes,
        true,
      );
    }
    return operation.journal.read(dto, source.publication, true);
  }

  return {
    async activate(
      input: BootstrapInput & {
        readonly password: string;
        readonly recoveryKey: Uint8Array;
        readonly confirmation?: RecoveryBackupConfirmationCapability;
        readonly signal?: AbortSignal;
      },
    ): Promise<InitialBootstrapOutcome> {
      const { password, signal } = input;
      if (!loginSchema.shape.password.safeParse(password).success) {
        throw new InitialBootstrapWorkflowError('INVALID_INPUT');
      }
      if (!(input.recoveryKey instanceof Uint8Array) || input.recoveryKey.length !== 32) {
        throw new InitialBootstrapWorkflowError('INVALID_INPUT');
      }
      let recoveryKey: Uint8Array | undefined = Uint8Array.from(input.recoveryKey);
      try {
        return await run(
          input,
          snapshotWarmAttempt,
          async (operation, context, { local, publication }, dto) => {
            if (signal?.aborted) return { status: 'not-sent' };
            if (dto.deviceState !== 'pending') {
              throw new InitialBootstrapWorkflowError('INVALID_STATE');
            }
            const { journal, metadata } = operation;
            const previous = await journal.read(dto, publication, true);
            if (signal?.aborted) return { status: 'not-sent' };
            // Only a preparation that could never have been emitted can change origin here.
            if (
              previous &&
              (previous.record.status !== 'prepared' || previous.record.sessionId === dto.sessionId)
            ) {
              throw new InitialBootstrapWorkflowError('INVALID_STATE');
            }
            const { account, vaultId } = context;
            const { proof, credentialSecret } = await verifyForActivation(operation, local, {
              account,
              vaultId,
              publicationBytes: Uint8Array.from(publication),
              password,
            });
            if (signal?.aborted) return { status: 'not-sent' };
            metadata.assertAvailable();
            if (!recoveryKey) throw new InitialBootstrapWorkflowError('INVALID_STATE');
            let operationId: string;
            try {
              operationId = randomUuid();
            } catch {
              throw new InitialBootstrapWorkflowError('INVALID_INPUT');
            }
            const preparing = prepareInitialBootstrap({
              account,
              vaultId,
              operationId,
              expectedCredentialRevision: dto.credentialRevision,
              publicationBytes: publication,
              recoveryKey,
              recoveryVerifier: local,
              recoveryBackupConfirmation: input.confirmation ?? recoveryBackupConfirmation,
            });
            recoveryKey.fill(0);
            recoveryKey = undefined;
            const prepared = await preparing;
            if (signal?.aborted) return { status: 'not-sent' };
            requirePasswordProof(proof, prepared);
            if (prepared.candidateDigest !== local.publicationDigest) {
              throw new InitialBootstrapWorkflowError('INVALID_INPUT');
            }
            let raw: string;
            try {
              const saved = await journal.create(prepared, dto, previous?.raw);
              if (saved.status !== 'saved' || signal?.aborted) return { status: 'not-sent' };
              const emitting = await journal.transition(saved.raw, prepared, {
                status: 'emission-uncertain',
              });
              if (emitting.status !== 'saved') return { status: 'not-sent' };
              raw = emitting.raw;
            } catch (error) {
              if (error instanceof LocalStoreCloseError) throw error;
              return { status: 'not-sent' };
            }
            if (signal?.aborted) return { status: 'not-sent' };
            return emit(operation, prepared, raw, { credentialSecret });
          },
        );
      } finally {
        recoveryKey?.fill(0);
      }
    },

    recoverReceipt(input: BootstrapInput<ReceiptMetadata>): Promise<InitialBootstrapOutcome> {
      return run(
        input,
        snapshotReceiptSource,
        async (operation, _context, source, dto) => {
          const saved = await readSaved(operation, dto, source);
          if (!saved) throw new InitialBootstrapWorkflowError('OPERATION_NOT_FOUND');
          operation.metadata.assertAvailable();
          const { record } = saved;
          if (record.status === 'committed')
            return { status: 'committed', source: 'local-journal' };
          if (record.status === 'rejected') {
            return {
              status: 'rejected',
              source: 'local-journal',
              code: record.code,
            };
          }
          if (record.status === 'prepared') return { status: 'not-sent' };
          if (record.status === 'conflict') return { status: 'conflict' };
          return emit(operation, saved.prepared, saved.raw, {
            originSessionId: record.sessionId,
          });
        },
        true,
      );
    },

    async replayActivation(
      input: BootstrapInput<ReceiptMetadata> & {
        readonly password: string;
        readonly openLocal?: () => Promise<LocalBootstrapHandle>;
        readonly signal?: AbortSignal;
      },
    ): Promise<InitialBootstrapOutcome> {
      const { password, signal } = input;
      if (!loginSchema.shape.password.safeParse(password).success) {
        throw new InitialBootstrapWorkflowError('INVALID_INPUT');
      }
      return run(input, snapshotReceiptSource, async (operation, context, source, dto) => {
        if (signal?.aborted) return { status: 'not-sent' };
        const saved = await readSaved(operation, dto, source);
        if (signal?.aborted) return { status: 'not-sent' };
        if (!saved || saved.record.status === 'committed' || saved.record.status === 'rejected') {
          throw new InitialBootstrapWorkflowError('INVALID_STATE');
        }
        if (saved.record.status === 'conflict') return { status: 'conflict' };
        if (
          saved.record.sessionId !== dto.sessionId ||
          saved.record.expectedCredentialRevision !== dto.credentialRevision
        )
          throw new InitialBootstrapWorkflowError('INVALID_STATE');
        if (saved.record.status !== 'prepared') {
          const receipt = await emit(operation, saved.prepared, saved.raw, {
            originSessionId: saved.record.sessionId,
          });
          if (receipt.status !== 'receipt-unknown') return receipt;
        }

        if (signal?.aborted) return { status: 'not-sent' };
        let handle: LocalBootstrapHandle | undefined;
        try {
          const local =
            'local' in source ? source.local : (handle = await input.openLocal?.())?.bootstrap;
          if (signal?.aborted) return { status: 'not-sent' };
          if (
            !local ||
            !recognizesLocalCapability(local) ||
            local.context.account !== context.account ||
            local.context.device !== context.device ||
            local.context.vaultId !== context.vaultId ||
            local.publicationDigest !== saved.prepared.candidateDigest
          ) {
            throw new InitialBootstrapWorkflowError('INVALID_STATE');
          }
          const publication = local.publication;
          const metadata = local.bootstrapOperationMetadata;
          const journal = handle
            ? createBootstrapOperationPersistence(metadata, context)
            : operation.journal;
          const { proof, credentialSecret } = await verifyForActivation(operation, local, {
            account: context.account,
            vaultId: context.vaultId,
            publicationBytes: Uint8Array.from(publication),
            password,
          });
          requirePasswordProof(proof, saved.prepared);
          if (signal?.aborted) return { status: 'not-sent' };
          let raw: string;
          try {
            const emitting = await journal.transition(saved.raw, saved.prepared, {
              status: 'emission-uncertain',
            });
            if (
              emitting.status !== 'saved' &&
              !(emitting.status === 'found' && saved.record.status === 'emission-uncertain')
            )
              return { status: 'not-sent' };
            raw = emitting.raw;
          } catch (error) {
            if (error instanceof LocalStoreCloseError) throw error;
            return { status: 'not-sent' };
          }
          if (signal?.aborted) return { status: 'not-sent' };
          return await emit({ ...operation, metadata, journal }, saved.prepared, raw, {
            credentialSecret,
          });
        } finally {
          await handle?.close();
        }
      });
    },
  };
}
