import { describe, expect, it, vi } from 'vitest';
import type { SessionDto } from '@bunny-talks/contracts';
import { syntheticRegistrationTermsVersion } from '@bunny-talks/validation';
import { createAuthentication } from '../../../src/auth/authentication';
import { acceptsNewPassword } from '../../../src/auth/password-policy';
import { createSessionPersistence } from '../../../src/auth/sessions/session-persistence';
import {
  createSessionWorkflow,
  SessionValidationProgress,
} from '../../../src/auth/sessions/session-workflow';
import { ApplicationHttpError } from '../../../src/shared/http/application-http';

const descriptor = { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: 'A'.repeat(22) } as const;
const identity = {
  accountId: 'account-fixture',
  sessionId: 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f',
  deviceId: 'd8c49125-e0fb-4a9e-bdc2-09c57ad4382a',
  deviceState: 'pending' as const,
  expiresAt: '2026-12-16T12:00:00.000Z',
};

describe('installation credentials and durable issuance journal', () => {
  const credentials = { email: 'user@example.com', password: 'synthetic-password' };
  const origin = 'https://session-fixture.invalid';

  function fixture(passwordApproved = () => true) {
    const values: { journal: string | null } = { journal: null };
    let now = Date.parse('2026-12-01T10:00:00Z');
    let counter = 0;
    const get = vi.fn(async () => values.journal);
    const set = vi.fn(async (value: string) => {
      values.journal = value;
    });
    const post = vi.fn<(path: string, body: unknown, status: 200 | 201) => Promise<unknown>>();
    const readLoginDescriptor = vi.fn(async () => descriptor);
    const deriveCredential = vi.fn(async () => 'A'.repeat(43));
    const read = vi.fn(async (input: { readonly path: string }): Promise<SessionDto> => {
      expect(input.path).toBe('/v1/session');
      return {
        ...identity,
        firstDeviceBootstrapEligible: true,
        credentialRevision: '1',
        credentialDescriptor: descriptor,
      };
    });
    function create(server = origin, onSessionValidationLost?: () => void) {
      const persistence = createSessionPersistence({ origin: server, read: get, write: set });
      return createSessionWorkflow(
        (input) =>
          input.method === 'POST'
            ? input.path === '/v1/auth/login/descriptor'
              ? readLoginDescriptor()
              : post(input.path, input.body, input.expectedStatuses[0] as 200 | 201)
            : read(input),
        persistence,
        {
          ...(onSessionValidationLost && { onSessionValidationLost }),
          deriveCredential,
          now: () => now,
          uuid: () => `aaaaaaaa-aaaa-4aaa-8aaa-${(++counter).toString().padStart(12, '0')}`,
          random: (bytes) => {
            bytes.fill(++counter);
          },
        },
      );
    }
    return {
      create,
      get,
      set,
      post,
      read,
      readLoginDescriptor,
      deriveCredential,
      approval: { approved: passwordApproved, authorize: async () => 'cancelled' as const },
      values,
      advance: (ms: number) => {
        now += ms;
      },
      expireAccess: () => {
        now = Date.parse(identity.expiresAt);
      },
    };
  }

  type Sent = {
    candidates: { access: string; refresh: string; preparedAt: number };
    installation: string;
  };

  function receipt(body: unknown, generation = 1, expiresAt = identity.expiresAt) {
    const { candidates } = body as Sent;
    return {
      operationId: candidates.access.split('.')[1],
      generation,
      session: { ...identity, expiresAt },
    };
  }
  const offline = new ApplicationHttpError('network');
  const enrollment = { email: credentials.email, token: 'email-proof' };
  const enrollmentPassword = 'Example_Password42';
  const proofInput = { token: enrollment.token };
  const completionInput = {
    ...proofInput,
    password: enrollmentPassword,
    birthDate: '1990-02-28',
    termsVersion: syntheticRegistrationTermsVersion,
  };
  const retryInput = { ...proofInput, password: enrollmentPassword };

  async function prepareUncertainRegistration(f: ReturnType<typeof fixture>) {
    const application = f.create();
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await application.requestRegistration({ email: enrollment.email });
    f.post.mockResolvedValueOnce(descriptor).mockRejectedValueOnce(offline);
    await expect(application.completeRegistration(completionInput, f.approval)).rejects.toBe(
      offline,
    );
  }

  it('confirms the journal before the first send and adopts a committed response after process restart', async () => {
    const f = fixture();
    let committed: unknown;
    f.post.mockImplementationOnce(async (_path, body) => {
      const { installation, candidates } = body as Sent;
      expect(f.values.journal).toContain(installation);
      expect(f.values.journal).toContain(candidates.refresh);
      expect(f.values.journal).toContain(candidates.access);
      expect(f.values.journal).not.toContain(credentials.password);
      expect(body).toMatchObject({ descriptor, credentialSecret: 'A'.repeat(43) });
      expect(body).not.toHaveProperty('password');
      committed = receipt(body);
      throw offline;
    });
    await expect(f.create().login(credentials)).rejects.toBe(offline);
    f.post.mockResolvedValueOnce({ status: 'committed', receipt: committed });
    const next = f.create();
    await expect(next.validateCurrent()).resolves.toMatchObject({
      status: 'active',
      session: identity,
    });
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/login',
      '/v1/session/recover',
    ]);
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.readLoginDescriptor).toHaveBeenCalledOnce();
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.get).toHaveBeenCalledTimes(6);
    expect(f.set).toHaveBeenCalledTimes(2);
    expect(f.values.journal).not.toContain(credentials.email);
    expect(f.values.journal!.length).toBeLessThan(1800);
  });

  it('never authorizes local creation with a password ignored by receipt recovery', async () => {
    const f = fixture();
    let committed: unknown;
    f.post.mockImplementationOnce(async (_path, body) => {
      committed = receipt(body);
      throw offline;
    });
    const first = createAuthentication(f.create);
    await first.check();
    await expect(first.login(credentials)).resolves.toBeUndefined();

    const next = createAuthentication(f.create);
    f.post.mockResolvedValueOnce({ status: 'missing' });
    await next.check();
    f.post.mockResolvedValueOnce({ status: 'committed', receipt: committed });
    await expect(
      next.login({ ...credentials, password: 'ignored-receipt-password' }),
    ).resolves.toBeUndefined();
    expect(next.getSnapshot().session).toMatchObject({
      status: 'active',
      firstDeviceBootstrapEligible: true,
    });
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/login',
      '/v1/session/recover',
      '/v1/session/recover',
    ]);
  });

  it('invalidates a fresh proof when the validated session context has changed', async () => {
    const f = fixture();
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    const owner = f.create();
    const app = createAuthentication(() => owner);
    await app.check();
    const checked = await app.login(credentials);
    if (!checked) throw new Error('Expected verified credentials');
    f.read.mockResolvedValueOnce({
      ...identity,
      firstDeviceBootstrapEligible: true,
      credentialRevision: '2',
      credentialDescriptor: descriptor,
    });
    const updated = await owner.validateCurrent();
    if (updated.status !== 'active') throw new Error('Expected a new validation');
    const createVault = vi.fn(async () => undefined);
    await expect(owner.withVerifiedLogin(checked.proof, createVault)).rejects.toMatchObject({
      code: 'SESSION_VALIDATION_REQUIRED',
    });
    await expect(owner.withVerifiedLogin(checked.proof, createVault)).rejects.toMatchObject({
      code: 'SESSION_VALIDATION_REQUIRED',
    });
    expect(createVault).not.toHaveBeenCalled();
    expect(f.deriveCredential).toHaveBeenCalledOnce();
  });

  it('keeps one login across screen subscriptions and checks its receipt after an interruption', async () => {
    const f = fixture();
    const application = createAuthentication(f.create);
    let release!: () => void;
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    let committed: unknown;
    f.post.mockImplementationOnce(async (_path, body) => {
      committed = receipt(body);
      await response;
      throw offline;
    });
    const stopInitialObservation = application.observeSession();
    const checking = application.check();
    expect(application.check()).toBe(checking);
    await checking;
    application.reconcileOnForeground();
    expect(f.get).toHaveBeenCalledOnce();
    stopInitialObservation();
    const first = vi.fn();
    const unmount = application.subscribe(first);
    const submitting = application.login(credentials);
    expect(application.getSnapshot()).toEqual({
      session: { status: 'signedOut' },
      operation: 'login',
    });
    unmount();

    const second = vi.fn();
    const unmountAgain = application.subscribe(second);
    await application.check();
    await application.login(credentials);
    release();
    await submitting;
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(application.getSnapshot()).toEqual({
      session: { status: 'unverified' },
      notice: 'unavailable',
    });
    f.post.mockResolvedValueOnce({ status: 'committed', receipt: committed });
    await application.check();
    expect(application.getSnapshot().session).toMatchObject({
      status: 'active',
      deviceState: 'pending',
      firstDeviceBootstrapEligible: true,
    });
    f.read.mockResolvedValueOnce({
      ...identity,
      deviceState: 'authorized',
      firstDeviceBootstrapEligible: false,
      credentialRevision: '1',
      credentialDescriptor: descriptor,
    });
    await application.check();
    expect(application.getSnapshot().session).toMatchObject({
      status: 'active',
      deviceState: 'authorized',
      firstDeviceBootstrapEligible: false,
    });
    application.reconcileOnForeground();
    expect(application.getSnapshot().operation).toBeUndefined();
    const stopObserving = application.observeSession(() => true, { reuseActive: true });
    expect(application.getSnapshot().operation).toBeUndefined();
    application.reconcileOnForeground();
    const resumed = application.check();
    application.reconcileOnForeground();
    expect(application.check()).toBe(resumed);
    await resumed;
    expect(f.read).toHaveBeenCalledTimes(3);
    expect(f.get).toHaveBeenCalledTimes(9);
    expect(f.readLoginDescriptor).toHaveBeenCalledOnce();
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(2);
    stopObserving();
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/login',
      '/v1/session/recover',
    ]);
    unmountAgain();
  });

  it('applies Unicode creation categories to well-formed bounded UTF-8 without normalizing', () => {
    expect(acceptsNewPassword('ÉpreuveMix١!xyz')).toBe(true);
    expect(acceptsNewPassword('PasswordÉÉ١ \u0301')).toBe(false);
    expect(acceptsNewPassword('Ab1!'.repeat(2))).toBe(false);
    expect(acceptsNewPassword('ÉpreuveMix١!xyz\uD800')).toBe(false);
    expect(acceptsNewPassword('Password١!'.padEnd(264, '😀'))).toBe(true);
    expect(acceptsNewPassword('Password١!' + '😀'.repeat(256))).toBe(false);
  });

  it('requires screening before an inscription send and still recovers its receipt after invalidation', async () => {
    let approved = false;
    const f = fixture(() => approved);
    const app = f.create();
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await app.requestRegistration({ email: enrollment.email });
    await expect(app.completeRegistration(completionInput, f.approval)).rejects.toThrow(
      'PASSWORD_CHECK_REQUIRED',
    );
    expect(f.post).toHaveBeenCalledOnce();

    approved = true;
    f.post.mockResolvedValueOnce(descriptor).mockRejectedValueOnce(offline);
    await expect(app.completeRegistration(completionInput, f.approval)).rejects.toBe(offline);
    approved = false;
    f.post.mockResolvedValueOnce({ status: 'account-created' });
    await expect(app.readRegistrationReceipt(proofInput)).resolves.toEqual({
      status: 'account-created',
    });
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/registration/request',
      '/v1/auth/registration/prepare',
      '/v1/auth/registration/complete',
      '/v1/auth/registration/receipt',
    ]);
  });

  it.each(['email-proof', 'prepared'] as const)(
    'reports registration at %s on its first session check without contacting the server',
    async (stage) => {
      const f = fixture();
      if (stage === 'prepared') await prepareUncertainRegistration(f);
      else {
        f.post.mockResolvedValueOnce({ status: 'accepted' });
        await f.create().requestRegistration({ email: enrollment.email });
      }
      const before = f.values.journal;
      f.post.mockClear();
      f.set.mockClear();
      const owner = f.create();
      const application = createAuthentication(() => owner);
      await application.check();
      expect(application.getSnapshot()).toEqual({
        session: {
          status: 'registrationPending',
          stage,
          email: enrollment.email,
          ...(stage === 'prepared' && { preparationId: expect.any(String) }),
        },
      });
      await application.login(credentials);
      await expect(owner.login(credentials)).rejects.toThrow('REGISTRATION_PENDING');
      expect(f.values.journal).toBe(before);
      expect(f.post).not.toHaveBeenCalled();
      expect(f.read).not.toHaveBeenCalled();
      expect(f.set).not.toHaveBeenCalled();
    },
  );

  it('recovers the exact registration after response loss without re-emitting a finalization', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const firstJournal = JSON.parse(f.set.mock.calls[0]![0]);
    expect(firstJournal.journal.installation).toMatch(/^i1\./);
    expect(f.post.mock.calls[0]?.[1]).toMatchObject({
      email: enrollment.email,
      installationCommitment: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    const prepared = f.post.mock.calls[2]![1] as Record<string, unknown>;
    expect(prepared.installation).toBe(firstJournal.journal.installation);
    expect(prepared).not.toHaveProperty('password');
    expect(f.values.journal).toContain(prepared.operationId as string);
    expect(f.values.journal).not.toContain(prepared.credentialSecret as string);
    expect(f.values.journal).not.toContain(enrollment.token);
    expect(f.values.journal).not.toContain(enrollmentPassword);
    expect(prepared).toMatchObject({
      birthDate: completionInput.birthDate,
      termsVersion: completionInput.termsVersion,
    });
    f.post.mockResolvedValueOnce({ status: 'account-created' });
    await expect(f.create().readRegistrationReceipt(proofInput)).resolves.toEqual({
      status: 'account-created',
    });
    const { descriptor: savedDescriptor, installation, operationId } = prepared;
    expect(f.post.mock.calls.at(-1)).toEqual([
      '/v1/auth/registration/receipt',
      { ...enrollment, descriptor: savedDescriptor, installation, operationId },
      200,
    ]);
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(3);
  });

  it('shares the product command and writes one preparation for a nominal registration', async () => {
    const f = fixture();
    const app = createAuthentication(f.create);
    await app.check();
    f.post
      .mockResolvedValueOnce({ status: 'accepted' })
      .mockResolvedValueOnce(descriptor)
      .mockResolvedValueOnce({ status: 'account-created' });
    let approved = false;
    const approval = {
      authorize: vi.fn(async () => {
        approved = true;
        return 'clear' as const;
      }),
      approved: () => approved,
    };
    await expect(
      app.requestRegistration({ email: enrollment.email, emailLanguage: 'fr' }),
    ).resolves.toEqual({ status: 'accepted', email: enrollment.email });
    await expect(
      Promise.all([
        app.completeRegistration(completionInput, approval),
        app.completeRegistration(completionInput, approval),
      ]),
    ).resolves.toEqual([{ status: 'account-created' }, undefined]);
    expect(app.getSnapshot().session).toEqual({ status: 'signedOut' });
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/registration/request',
      '/v1/auth/registration/prepare',
      '/v1/auth/registration/complete',
    ]);
    expect(f.post.mock.calls[0]?.[1]).toMatchObject({ emailLanguage: 'fr' });
    expect(approval.authorize).toHaveBeenCalledOnce();
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(3);
    expect(f.get).toHaveBeenCalledTimes(9);
  });

  it('corrects or abandons a request before preparation and reuses an equivalent journal', async () => {
    const f = fixture();
    const owner = f.create();
    f.post.mockResolvedValue({ status: 'accepted' });
    await owner.requestRegistration({ email: enrollment.email });
    const first = f.values.journal;
    await owner.requestRegistration({ email: enrollment.email, emailLanguage: 'fr' });
    expect(f.values.journal).toBe(first);
    expect(f.set).toHaveBeenCalledOnce();
    await owner.requestRegistration({ email: 'corrected@example.com' });
    expect(f.values.journal).toContain('corrected@example.com');
    expect(
      (f.post.mock.calls[2]?.[1] as { installationCommitment: string }).installationCommitment,
    ).toBe(
      (f.post.mock.calls[0]?.[1] as { installationCommitment: string }).installationCommitment,
    );
    await owner.abandonRegistration();
    expect(f.values.journal).not.toContain('registration');
    expect(f.post).toHaveBeenCalledTimes(3);
    expect(f.deriveCredential).not.toHaveBeenCalled();
  });

  it('retains the request after a lost response without displaying an acknowledgement', async () => {
    const f = fixture();
    const app = createAuthentication(f.create);
    await app.check();
    f.post.mockRejectedValueOnce(offline);
    await expect(app.requestRegistration({ email: enrollment.email })).resolves.toEqual({
      status: 'unavailable',
    });
    expect(app.getSnapshot()).toEqual({
      session: { status: 'registrationPending', stage: 'email-proof', email: enrollment.email },
    });
    expect(f.post).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledOnce();
    expect(f.deriveCredential).not.toHaveBeenCalled();
  });

  it('reads a historical receipt without inventing account details or resending', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const raw = JSON.parse(f.values.journal!);
    delete raw.journal.registration.prepared.details;
    f.values.journal = JSON.stringify(raw);
    const owner = f.create();
    await expect(owner.abandonRegistration()).rejects.toThrow('REGISTRATION_PENDING');
    const app = createAuthentication(() => owner);
    await app.check();
    expect(app.getSnapshot().session).toMatchObject({
      status: 'registrationPending',
      stage: 'historical',
    });
    await expect(owner.retryRegistration(retryInput, f.approval)).rejects.toThrow(
      'REGISTRATION_HISTORICAL',
    );
    expect(f.post).toHaveBeenCalledTimes(3);
    expect(f.values.journal).toBe(JSON.stringify(raw));
    f.post.mockResolvedValueOnce({ status: 'account-created' });
    await expect(owner.readRegistrationReceipt(proofInput)).resolves.toEqual({
      status: 'account-created',
    });
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.values.journal).not.toContain('registration');
  });

  it('only resends a journaled finalization after explicit confirmation and a fresh missing receipt', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const application = f.create();
    const journal = f.values.journal;
    const sent = f.post.mock.calls[2];
    f.post.mockResolvedValueOnce({ status: 'missing' });
    await expect(application.readRegistrationReceipt(proofInput)).resolves.toEqual({
      status: 'missing',
      preparationId: (sent?.[1] as { operationId: string }).operationId,
    });
    expect(f.post).toHaveBeenCalledTimes(4);
    expect(f.values.journal).toBe(journal);
    await expect(application.requestRegistration({ email: enrollment.email })).rejects.toThrow(
      'REGISTRATION_PENDING',
    );
    f.post.mockRejectedValueOnce(offline);
    await expect(application.retryRegistration(retryInput, f.approval)).rejects.toBe(offline);
    expect(f.post).toHaveBeenCalledTimes(5);

    f.post.mockResolvedValueOnce({ status: 'missing' }).mockResolvedValueOnce({
      status: 'account-created',
    });
    await expect(application.retryRegistration(retryInput, f.approval)).resolves.toEqual({
      status: 'account-created',
    });
    expect(f.post.mock.calls.at(-1)).toEqual(sent);
    expect(f.values.journal).not.toContain('registration');
  });

  it.each([409, 412, 429])(
    'retains the original journal after a refused resend (%i) so it can still recover the winner',
    async (status) => {
      const f = fixture();
      await prepareUncertainRegistration(f);
      const application = f.create();
      const journal = f.values.journal;
      f.post
        .mockResolvedValueOnce({ status: 'missing' })
        .mockRejectedValueOnce(
          new ApplicationHttpError(
            'status',
            status,
            status === 412
              ? 'TERMS_VERSION_OUTDATED'
              : status === 409
                ? 'CONFLICT'
                : 'TOO_MANY_REQUESTS',
          ),
        );
      const replay = application.retryRegistration(retryInput, f.approval);
      if (status === 412) await expect(replay).rejects.toThrow('TERMS_VERSION_OUTDATED');
      else await expect(replay).rejects.toMatchObject({ status });
      expect(f.values.journal).toBe(journal);
      f.post.mockResolvedValueOnce({ status: 'account-created' });
      await expect(application.readRegistrationReceipt(proofInput)).resolves.toEqual({
        status: 'account-created',
      });
    },
  );

  it.each(['prepare', 'derivation', 'journal'] as const)(
    'stops finalization when approval is cancelled during %s',
    async (stage) => {
      let approved = true;
      const f = fixture(() => approved);
      const owner = f.create();
      f.post.mockResolvedValueOnce({ status: 'accepted' });
      await owner.requestRegistration({ email: enrollment.email });
      const requestJournal = f.values.journal;
      f.post.mockImplementationOnce(async () => {
        if (stage === 'prepare') approved = false;
        return descriptor;
      });
      if (stage === 'derivation')
        f.deriveCredential.mockImplementationOnce(async () => {
          approved = false;
          return 'A'.repeat(43);
        });
      if (stage === 'journal')
        f.set.mockImplementationOnce(async (value) => {
          f.values.journal = value;
          approved = false;
        });
      await expect(owner.completeRegistration(completionInput, f.approval)).rejects.toMatchObject({
        code: 'PASSWORD_CHECK_REQUIRED',
      });
      expect(f.post.mock.calls.map(([path]) => path)).toEqual([
        '/v1/auth/registration/request',
        '/v1/auth/registration/prepare',
      ]);
      expect(f.deriveCredential).toHaveBeenCalledTimes(stage === 'prepare' ? 0 : 1);
      expect(f.set).toHaveBeenCalledTimes(stage === 'journal' ? 3 : 1);
      expect(f.values.journal).toBe(requestJournal);
    },
  );

  it('reuses the established state on a password warning or a rolled-back first terms refusal', async () => {
    const f = fixture();
    const app = createAuthentication(f.create);
    await app.check();
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await app.requestRegistration({ email: enrollment.email });
    const waiting = f.get.mock.calls.length;
    const journal = f.values.journal;
    await expect(
      app.completeRegistration(completionInput, {
        approved: () => false,
        authorize: async () => 'compromised',
      }),
    ).resolves.toEqual({ status: 'passwordCompromised' });
    expect(f.get.mock.calls.length - waiting).toBe(1);
    expect(f.post).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledOnce();
    expect(f.deriveCredential).not.toHaveBeenCalled();

    const beforeRefusal = f.get.mock.calls.length;
    f.post
      .mockResolvedValueOnce(descriptor)
      .mockRejectedValueOnce(new ApplicationHttpError('status', 412, 'TERMS_VERSION_OUTDATED'));
    await expect(app.completeRegistration(completionInput, f.approval)).resolves.toEqual({
      status: 'termsVersionOutdated',
    });
    expect(f.get.mock.calls.length - beforeRefusal).toBe(5);
    expect(f.values.journal).toBe(journal);
    expect(app.getSnapshot().session).toMatchObject({ stage: 'email-proof' });
    expect(f.read).not.toHaveBeenCalled();
  });

  it.each([
    new ApplicationHttpError('status', 412),
    new ApplicationHttpError('status', 400),
    new ApplicationHttpError('status', 503, 'OUTCOME_UNKNOWN'),
  ])(
    'preserves a prepared registration when the refusal is unconfirmed or uncertain (%#)',
    async (error) => {
      const f = fixture();
      const app = createAuthentication(f.create);
      await app.check();
      f.post.mockResolvedValueOnce({ status: 'accepted' });
      await app.requestRegistration({ email: enrollment.email });
      f.post.mockResolvedValueOnce(descriptor).mockRejectedValueOnce(error);
      await expect(app.completeRegistration(completionInput, f.approval)).resolves.toEqual({
        status: 'unavailable',
      });
      expect(app.getSnapshot().session).toMatchObject({ stage: 'prepared' });
      expect(f.values.journal).toContain(completionInput.termsVersion);
      expect(f.set).toHaveBeenCalledTimes(2);
      expect(f.post).toHaveBeenCalledTimes(3);
    },
  );

  it.each([
    ['BAD_REQUEST', 'unavailable'],
    ['INVALID_VERIFICATION', 'invalidVerification'],
  ] as const)(
    'rolls back a first finalization refused with %s and presents its meaning',
    async (code, status) => {
      const f = fixture();
      const app = createAuthentication(f.create);
      await app.check();
      f.post.mockResolvedValueOnce({ status: 'accepted' });
      await app.requestRegistration({ email: enrollment.email });
      const waiting = f.values.journal;
      f.post
        .mockResolvedValueOnce(descriptor)
        .mockRejectedValueOnce(new ApplicationHttpError('status', 400, code));
      await expect(app.completeRegistration(completionInput, f.approval)).resolves.toEqual({
        status,
      });
      expect(app.getSnapshot().session).toMatchObject({ stage: 'email-proof' });
      expect(f.values.journal).toBe(waiting);
      expect(f.post).toHaveBeenCalledTimes(3);
    },
  );

  it('reports the terms refusal while retaining a preparation after an unconfirmed rollback', async () => {
    const f = fixture();
    const app = createAuthentication(f.create);
    await app.check();
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await app.requestRegistration({ email: enrollment.email });
    f.set
      .mockImplementationOnce(async (value) => {
        f.values.journal = value;
      })
      .mockRejectedValueOnce(new Error('synthetic unconfirmed rollback'));
    f.post
      .mockResolvedValueOnce(descriptor)
      .mockRejectedValueOnce(new ApplicationHttpError('status', 412, 'TERMS_VERSION_OUTDATED'));
    await expect(app.completeRegistration(completionInput, f.approval)).resolves.toEqual({
      status: 'termsVersionOutdated',
    });
    expect(app.getSnapshot().session).toMatchObject({ stage: 'prepared' });
    expect(f.values.journal).toContain(completionInput.termsVersion);
  });

  it.each(['account-created', 'expired'] as const)(
    'publishes %s only after confirming the journal write',
    async (status) => {
      const f = fixture();
      await prepareUncertainRegistration(f);
      const app = createAuthentication(f.create);
      await app.check();
      const journal = f.values.journal;
      f.post.mockResolvedValue({ status });
      f.set.mockRejectedValueOnce(new Error('synthetic unconfirmed write'));
      await expect(app.checkRegistrationReceipt(proofInput)).resolves.toEqual({
        status: 'unavailable',
      });
      expect(app.getSnapshot().session).toMatchObject({ stage: 'prepared' });
      expect(f.values.journal).toBe(journal);
      await expect(app.checkRegistrationReceipt(proofInput)).resolves.toEqual({ status });
      expect(f.values.journal).not.toContain('registration');
    },
  );

  it('keeps focus checks local and rejects a replay bound to a different preparation', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const app = createAuthentication(f.create);
    const stop = app.observeSession();
    await app.check();
    stop();
    f.post.mockResolvedValueOnce({ status: 'missing' });
    const missing = await app.checkRegistrationReceipt(proofInput);
    if (missing?.status !== 'missing') throw new Error('Expected to observe a missing receipt');

    const beforeFocus = f.get.mock.calls.length;
    const stopAgain = app.observeSession();
    await app.check();
    app.reconcileOnForeground();
    stopAgain();
    expect(f.get.mock.calls.length - beforeFocus).toBe(1);
    expect(app.getSnapshot().session).toMatchObject({ preparationId: missing.preparationId });
    const journal = JSON.parse(f.values.journal!);
    journal.journal.registration.prepared.operationId = 'aaaaaaaa-aaaa-4aaa-8aaa-999999999999';
    f.values.journal = JSON.stringify(journal);
    await expect(
      app.retryRegistration(retryInput, f.approval, missing.preparationId),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(app.getSnapshot().session).toMatchObject({
      preparationId: journal.journal.registration.prepared.operationId,
    });
    expect(f.post).toHaveBeenCalledTimes(4);
    expect(f.read).not.toHaveBeenCalled();
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(2);
  });

  it('clears only a proven expired intention and requires a separate action to request a new proof', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const application = f.create();
    f.post.mockResolvedValueOnce({ status: 'expired' });
    await expect(application.retryRegistration(retryInput, f.approval)).resolves.toEqual({
      status: 'expired',
    });
    expect(f.post).toHaveBeenCalledTimes(4);
    expect(f.values.journal).not.toContain('registration');
    await expect(application.retryRegistration(retryInput, f.approval)).rejects.toThrow(
      'REGISTRATION_PENDING',
    );
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await expect(application.requestRegistration({ email: enrollment.email })).resolves.toEqual({
      status: 'accepted',
      email: enrollment.email,
    });
  });

  it('refuses a registration journal with an invalid salt, conflicting session, or oversized encoding', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const raw = f.values.journal!;
    const application = f.create();
    const signedIn = fixture();
    signedIn.post.mockImplementationOnce(async (_path, body) => receipt(body));
    await signedIn.create().login(credentials);
    const mutated = JSON.parse(raw);
    mutated.journal.current = JSON.parse(signedIn.values.journal!).journal.current;
    for (const damaged of [
      raw.replace(descriptor.salt, 'invalid'),
      JSON.stringify(mutated),
      raw.padEnd(1801),
    ]) {
      f.values.journal = damaged;
      await expect(application.readRegistrationReceipt(proofInput)).rejects.toThrow(
        'PARTIAL_STATE',
      );
    }
    expect(f.post).toHaveBeenCalledTimes(3);
    expect(f.set).toHaveBeenCalledTimes(2);
  });

  it('replays a rotation only explicitly after verifying absence, with the original candidates', async () => {
    const f = fixture();
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    const first = f.create();
    await first.login(credentials);
    f.expireAccess();
    f.post.mockRejectedValueOnce(offline);
    await expect(first.validateCurrent()).rejects.toBe(offline);
    const before = f.post.mock.calls[1]![1] as Sent;
    const restarted = f.create();
    const unfinished = f.values.journal;
    f.post.mockRejectedValueOnce(new ApplicationHttpError('status', 503));
    await expect(restarted.validateCurrent()).rejects.toMatchObject({ status: 503 });
    expect(f.values.journal).toBe(unfinished);
    expect(f.post.mock.calls.at(-1)?.[0]).toBe('/v1/session/recover');
    f.post.mockResolvedValueOnce({ status: 'missing' });
    const application = createAuthentication(() => restarted);
    await application.check();
    expect(application.getSnapshot().session).toEqual({ status: 'renewalPending' });
    expect(f.post).toHaveBeenCalledTimes(4);
    f.post.mockResolvedValueOnce({ status: 'missing' });
    f.post.mockImplementationOnce(async (_path, body) =>
      receipt(body, 2, '2026-12-16T12:10:00.000Z'),
    );
    f.read.mockResolvedValueOnce({
      ...identity,
      expiresAt: '2026-12-16T12:10:00.000Z',
      firstDeviceBootstrapEligible: true,
      credentialRevision: '1',
      credentialDescriptor: descriptor,
    });
    await application.retryRenewal();
    expect(f.read).toHaveBeenCalledOnce();
    expect(application.getSnapshot().session).toMatchObject({
      status: 'active',
      deviceState: 'pending',
      firstDeviceBootstrapEligible: true,
    });
    expect(f.post.mock.calls.at(-1)?.[1]).toEqual(before);
    expect(f.readLoginDescriptor).toHaveBeenCalledOnce();
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(4);
  });

  it.each(['validate', 'retry'] as const)(
    'keeps the previous generation when recovery during %s confirms expired candidates',
    async (action) => {
      const f = fixture();
      const owner = f.create();
      f.post.mockImplementationOnce(async (_path, body) => receipt(body));
      await owner.login(credentials);
      const initial = f.post.mock.calls[0]![1] as Sent;
      f.expireAccess();
      f.post.mockRejectedValueOnce(offline);
      await expect(owner.validateCurrent()).rejects.toBe(offline);
      const expired = (f.post.mock.calls[1]![1] as Sent).candidates;

      f.advance(16 * 60_000);
      const restarted = f.create();
      f.post.mockResolvedValueOnce({ status: 'candidates-expired' });
      if (action === 'retry') {
        await expect(restarted.retryPendingSession()).resolves.toEqual({
          status: 'needs-validation',
          session: identity,
        });
        expect(f.post).toHaveBeenCalledTimes(3);
        expect(f.read).not.toHaveBeenCalled();
        expect(f.set).toHaveBeenCalledTimes(4);
      }
      const expiresAt = '2026-12-16T12:26:00.000Z';
      f.post.mockImplementationOnce(async (path, body) => {
        expect(path).toBe('/v1/session/renew');
        expect(body).toMatchObject({
          installation: initial.installation,
          refresh: initial.candidates.refresh,
          generation: 1,
        });
        const fresh = (body as Sent).candidates;
        expect(fresh.access).not.toBe(expired.access);
        expect(fresh.refresh).not.toBe(expired.refresh);
        expect(fresh.preparedAt).toBeGreaterThan(expired.preparedAt);
        expect(f.values.journal).toContain(initial.candidates.refresh);
        expect(f.values.journal).toContain(fresh.refresh);
        expect(f.values.journal).not.toContain(expired.refresh);
        return receipt(body, 2, expiresAt);
      });
      f.read.mockResolvedValueOnce({
        ...identity,
        expiresAt,
        firstDeviceBootstrapEligible: true,
        credentialRevision: '1',
        credentialDescriptor: descriptor,
      });
      await expect(restarted.validateCurrent()).resolves.toMatchObject({ status: 'active' });
      expect(f.post.mock.calls.map(([path]) => path)).toEqual([
        '/v1/auth/login',
        '/v1/session/renew',
        '/v1/session/recover',
        '/v1/session/renew',
      ]);
      expect(f.read).toHaveBeenCalledOnce();
      expect(f.deriveCredential).toHaveBeenCalledOnce();
      expect(f.set).toHaveBeenCalledTimes(6);
    },
  );

  it('never sends with an unreadable or partially written journal or a different origin', async () => {
    const f = fixture();
    f.set.mockImplementationOnce(async () => {
      f.values.journal = '{"version":2';
    });
    await expect(f.create().login(credentials)).rejects.toThrow('OUTCOME_UNKNOWN');
    await expect(f.create().validateCurrent()).rejects.toThrow('PARTIAL_STATE');
    expect(f.post).not.toHaveBeenCalled();

    const successful = fixture();
    successful.post.mockImplementationOnce(async (_path, body) => receipt(body));
    await successful.create().login(credentials);
    await expect(successful.create('https://different.invalid').validateCurrent()).rejects.toThrow(
      'PARTIAL_STATE',
    );
    expect(successful.post).toHaveBeenCalledOnce();
  });

  it('keeps logout inaccessible locally and confirms it by reading the same operation after restart', async () => {
    const f = fixture();
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    const current = f.create();
    await current.login(credentials);
    const original = f.post.mock.calls[0]![1] as Sent;
    await expect(current.logout({ confirmed: true, defer: true })).resolves.toEqual({
      status: 'logout-pending',
    });
    expect(f.post).toHaveBeenCalledOnce();
    expect(f.values.journal).not.toContain(original.candidates.access);
    const restart = f.create();
    const application = createAuthentication(() => restart);
    f.post.mockResolvedValueOnce({ status: 'missing' });
    await application.check();
    expect(application.getSnapshot()).toEqual({ session: { status: 'logoutPending' } });
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/login',
      '/v1/session/logout-receipt',
    ]);
    f.post.mockResolvedValueOnce({ status: 'missing' }).mockRejectedValueOnce(offline);
    await application.finishLogout();
    expect(application.getSnapshot()).toEqual({
      session: { status: 'unverified' },
      notice: 'unavailable',
    });
    const logout = f.post.mock.calls.at(-1)![1];
    f.post.mockResolvedValueOnce({ status: 'committed' });
    const reopened = createAuthentication(f.create);
    await reopened.check();
    expect(reopened.getSnapshot()).toEqual({ session: { status: 'signedOut' } });
    expect(f.post.mock.calls.at(-1)).toEqual(['/v1/session/logout-receipt', logout, 200]);
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/login',
      '/v1/session/logout-receipt',
      '/v1/session/logout-receipt',
      '/v1/session/logout',
      '/v1/session/logout-receipt',
    ]);
    expect(f.values.journal).not.toContain(original.candidates.refresh);
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(4);
    expect(f.read).not.toHaveBeenCalled();
  });

  it('preserves an installation when the server reports a superseded generation', async () => {
    const f = fixture();
    f.post.mockRejectedValueOnce(offline);
    await expect(f.create().login(credentials)).rejects.toBe(offline);
    const initial = f.post.mock.calls[0]![1] as Sent;
    f.post.mockResolvedValueOnce({ status: 'superseded' });
    await expect(f.create().validateCurrent()).rejects.toThrow('SESSION_SUPERSEDED');
    expect(f.values.journal).toContain(initial.installation);
    expect(f.values.journal).not.toContain(initial.candidates.refresh);
    expect(f.post).toHaveBeenCalledTimes(2);
  });

  it('keeps GET validation passive and binds the full session identity and revision', async () => {
    const f = fixture();
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    const owner = f.create();
    await expect(owner.login(credentials)).resolves.toEqual({
      status: 'needs-validation',
      session: identity,
    });
    await expect(owner.withValidatedSession(async () => undefined)).rejects.toThrow(
      'SESSION_VALIDATION_REQUIRED',
    );
    f.read.mockResolvedValueOnce({
      ...identity,
      firstDeviceBootstrapEligible: true,
      credentialRevision: '9007199254740993',
      credentialDescriptor: descriptor,
    });
    const progress = new SessionValidationProgress();
    await expect(owner.validateCurrent(progress)).resolves.toMatchObject({
      status: 'active',
      session: { credentialRevision: '9007199254740993' },
    });
    expect(progress.step).toBe('session-dto');
    expect(f.get).toHaveBeenCalledTimes(6);
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.readLoginDescriptor).toHaveBeenCalledOnce();
    expect(f.deriveCredential).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(2);
    f.read.mockResolvedValueOnce({
      ...identity,
      deviceId: identity.sessionId,
      firstDeviceBootstrapEligible: true,
      credentialRevision: '1',
      credentialDescriptor: descriptor,
    });
    await expect(owner.validateCurrent()).rejects.toThrow('SESSION_MISMATCH');
    await expect(owner.withValidatedSession(async () => undefined)).rejects.toThrow(
      'SESSION_VALIDATION_REQUIRED',
    );
    expect(f.post).toHaveBeenCalledOnce();
  });

  it('does not renew an expired access when protected work is no longer needed', async () => {
    const f = fixture();
    const validationLost = vi.fn();
    const owner = f.create(undefined, validationLost);
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    await owner.login(credentials);
    await owner.validateCurrent();
    f.expireAccess();
    const work = vi.fn(async () => undefined);
    const abandoned = new Error('No consumer');
    await expect(
      owner.withValidatedSession(work, () => {
        throw abandoned;
      }),
    ).rejects.toBe(abandoned);
    expect(work).not.toHaveBeenCalled();
    expect(validationLost).not.toHaveBeenCalled();
    expect(f.post).toHaveBeenCalledOnce();
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.set).toHaveBeenCalledTimes(2);
  });

  it('adopts a renewal already sent even when the protected work is cancelled', async () => {
    const f = fixture();
    const owner = f.create();
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    await owner.login(credentials);
    await owner.validateCurrent();
    f.expireAccess();
    const controller = new AbortController();
    const expiresAt = new Date(Date.parse(identity.expiresAt) + 60_000).toISOString();
    let access: string | undefined;
    f.post.mockImplementationOnce(async (path, body) => {
      expect(path).toBe('/v1/session/renew');
      access = (body as Sent).candidates.access;
      controller.abort();
      return receipt(body, 2, expiresAt);
    });
    f.read.mockResolvedValueOnce({
      ...identity,
      expiresAt,
      firstDeviceBootstrapEligible: true,
      credentialRevision: '17',
      credentialDescriptor: descriptor,
    });
    const work = vi.fn(async () => undefined);
    const cancelled = new Error('No consumer after renewal');
    await expect(
      owner.withValidatedSession(work, () => {
        if (controller.signal.aborted) throw cancelled;
      }),
    ).rejects.toBe(cancelled);
    expect(work).not.toHaveBeenCalled();
    await expect(owner.withValidatedSession(async (current) => current.sessionToken)).resolves.toBe(
      access,
    );
    expect(f.post).toHaveBeenCalledTimes(2);
    expect(f.read).toHaveBeenCalledTimes(2);
    expect(f.set).toHaveBeenCalledTimes(4);
    expect(f.values.journal).toContain(access);
  });

  it.each([
    ['transport failure', offline, { kind: 'network' }],
    [
      'authentication refusal',
      new ApplicationHttpError('status', 401, 'UNAUTHORIZED'),
      {
        code: 'SESSION_INVALID',
      },
    ],
  ])(
    'withdraws the active projection when internal validation after expiry ends in %s',
    async (_label, failure, expected) => {
      const f = fixture();
      const owner = f.create(undefined, () => application.requireSessionValidation());
      const application = createAuthentication(() => owner);
      f.post.mockImplementationOnce(async (_path, body) => receipt(body));
      await application.check();
      await application.login(credentials);
      expect(application.getSnapshot().session).toMatchObject({
        status: 'active',
        deviceState: 'pending',
        firstDeviceBootstrapEligible: true,
      });

      f.expireAccess();
      f.post.mockRejectedValueOnce(failure);
      const work = vi.fn(async () => undefined);
      await expect(owner.withValidatedSession(work)).rejects.toMatchObject(expected);

      expect(application.getSnapshot().session).toEqual({ status: 'validationRequired' });
      expect(work).not.toHaveBeenCalled();
      expect(f.post.mock.calls.map(([path]) => path)).toEqual([
        '/v1/auth/login',
        '/v1/session/renew',
      ]);
      expect(f.read).toHaveBeenCalledOnce();
      expect(f.deriveCredential).toHaveBeenCalledOnce();
    },
  );

  it('rejects invalid credentials locally and preserves an issuance when the server substitutes its operation', async () => {
    const f = fixture();
    const owner = f.create();
    await expect(owner.login({ email: 'bad', password: 'x' })).rejects.toThrow('INVALID_INPUT');
    expect(f.post).not.toHaveBeenCalled();
    f.post.mockImplementationOnce(async (_path, body) => ({
      ...receipt(body),
      operationId: identity.sessionId,
    }));
    await expect(owner.login(credentials)).rejects.toThrow('SESSION_MISMATCH');
    expect(f.set).toHaveBeenCalledOnce();
    f.post.mockResolvedValueOnce({ status: 'missing' });
    const application = createAuthentication(() => owner);
    await application.check();
    expect(application.getSnapshot().session).toEqual({ status: 'loginPending' });
    const journal = f.values.journal;
    await application.login({ ...credentials, email: 'other@example.com' });
    expect(application.getSnapshot()).toEqual({
      session: { status: 'loginPending' },
      notice: 'loginMismatch',
    });
    expect(f.values.journal).toBe(journal);
    expect(f.post).toHaveBeenCalledTimes(2);
  });

  it('distinguishes a refused first attempt from an uncertain replay refused by the server', async () => {
    const f = fixture();
    const application = createAuthentication(f.create);
    await application.check();
    f.post.mockRejectedValueOnce(new ApplicationHttpError('status', 401, 'UNAUTHORIZED'));
    await application.login(credentials);
    expect(application.getSnapshot()).toEqual({
      session: { status: 'signedOut' },
      notice: 'credentialsRefused',
    });
    expect(f.values.journal).not.toContain(credentials.email);

    f.post.mockRejectedValueOnce(offline);
    await application.login(credentials);
    f.post.mockResolvedValueOnce({ status: 'missing' });
    await application.check();
    const pending = f.values.journal;
    f.post.mockResolvedValueOnce({ status: 'missing' });
    f.post.mockRejectedValueOnce(new ApplicationHttpError('status', 401, 'UNAUTHORIZED'));
    await application.login(credentials);
    expect(application.getSnapshot()).toEqual({
      session: { status: 'loginPending' },
      notice: 'recoveryConflict',
    });
    expect(f.values.journal).toBe(pending);
    expect(f.readLoginDescriptor).toHaveBeenCalledTimes(2);
    expect(f.deriveCredential).toHaveBeenCalledTimes(3);
    expect(f.set).toHaveBeenCalledTimes(3);
  });

  it('keeps the first login prepared after an unconfirmed 401 and uses the receipt to recover', async () => {
    const f = fixture();
    const owner = f.create();
    const ambiguous = new ApplicationHttpError('status', 401);
    f.post.mockRejectedValueOnce(ambiguous);
    await expect(owner.login(credentials)).rejects.toBe(ambiguous);
    expect(f.values.journal).toContain(credentials.email);
    expect(f.set).toHaveBeenCalledOnce();
    f.post.mockResolvedValueOnce({ status: 'missing' });
    await expect(owner.validateCurrent()).resolves.toMatchObject({ status: 'issuance-pending' });
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/login',
      '/v1/session/recover',
    ]);
  });

  it('blocks validation without renewing after a 401 with no confirmed public code', async () => {
    const f = fixture();
    const owner = f.create();
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    await owner.login(credentials);
    const journal = f.values.journal;
    const ambiguous = new ApplicationHttpError('status', 401);
    f.read.mockRejectedValueOnce(ambiguous);
    await expect(owner.validateCurrent()).rejects.toBe(ambiguous);
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.post.mock.calls.map(([path]) => path)).toEqual(['/v1/auth/login']);
    expect(f.values.journal).toBe(journal);
  });

  it('rejects concurrent emissions and retains the journal if the server response is unavailable', async () => {
    const f = fixture();
    const owner = f.create();
    f.post.mockRejectedValueOnce(offline);
    const attempt = owner.login(credentials);
    await expect(owner.login(credentials)).rejects.toThrow('OPERATION_BUSY');
    await expect(attempt).rejects.toBe(offline);
    const before = f.values.journal;
    f.post.mockRejectedValueOnce(new ApplicationHttpError('status', 503));
    await expect(owner.validateCurrent()).rejects.toMatchObject({ status: 503 });
    expect(f.values.journal).toBe(before);
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/login',
      '/v1/session/recover',
    ]);
  });

  it('reuses the installation on explicit login after losing the current pair', async () => {
    const f = fixture();
    f.post.mockRejectedValueOnce(offline);
    await expect(f.create().login(credentials)).rejects.toBe(offline);
    const original = f.post.mock.calls[0]![1] as Sent;
    f.post.mockResolvedValueOnce({ status: 'superseded' });
    await expect(f.create().validateCurrent()).rejects.toThrow('SESSION_SUPERSEDED');
    f.post.mockImplementationOnce(async (_path, body) => receipt(body));
    await expect(f.create().login(credentials)).resolves.toMatchObject({
      status: 'needs-validation',
    });
    expect(f.post.mock.calls.at(-1)?.[1]).toMatchObject({ installation: original.installation });
    expect((f.post.mock.calls.at(-1)?.[1] as Sent).candidates).not.toEqual(original.candidates);
  });
});
