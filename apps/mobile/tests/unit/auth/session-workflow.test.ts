import { describe, expect, it, vi } from 'vitest';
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
    const read = vi.fn(async (input: { readonly path: string }) => {
      expect(input.path).toBe('/v1/session');
      return { ...identity, credentialRevision: '1', credentialDescriptor: descriptor };
    });
    function create(server = origin) {
      const persistence = createSessionPersistence({ origin: server, read: get, write: set });
      return createSessionWorkflow(
        (input) =>
          input.method === 'POST'
            ? input.path === '/v1/auth/login/descriptor'
              ? Promise.resolve(descriptor)
              : post(input.path, input.body, input.expectedStatuses[0] as 200 | 201)
            : read(input),
        persistence,
        {
          passwordApproved,
          deriveCredential: async () => 'A'.repeat(43),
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

  async function prepareUncertainRegistration(f: ReturnType<typeof fixture>) {
    const application = f.create();
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await application.requestRegistration({ email: enrollment.email });
    f.post.mockResolvedValueOnce(descriptor).mockRejectedValueOnce(offline);
    await expect(
      application.completeRegistration({ ...enrollment, password: enrollmentPassword }),
    ).rejects.toBe(offline);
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
    expect(f.set).toHaveBeenCalledTimes(2);
    expect(f.values.journal).not.toContain(credentials.email);
    expect(f.values.journal!.length).toBeLessThan(1800);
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
    const input = { ...enrollment, password: enrollmentPassword };
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await app.requestRegistration({ email: enrollment.email });
    await expect(app.completeRegistration(input)).rejects.toThrow('PASSWORD_CHECK_REQUIRED');
    expect(f.post).toHaveBeenCalledOnce();

    approved = true;
    f.post.mockResolvedValueOnce(descriptor).mockRejectedValueOnce(offline);
    await expect(app.completeRegistration(input)).rejects.toBe(offline);
    approved = false;
    f.post.mockResolvedValueOnce({ status: 'account-created' });
    await expect(app.completeRegistration(input)).resolves.toEqual({ status: 'account-created' });
    expect(f.post.mock.calls.map(([path]) => path)).toEqual([
      '/v1/auth/registration/request',
      '/v1/auth/registration/prepare',
      '/v1/auth/registration/complete',
      '/v1/auth/registration/receipt',
    ]);
  });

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
    f.post.mockResolvedValueOnce({ status: 'account-created' });
    await expect(f.create().completeRegistration({ ...enrollment, password: '' })).resolves.toEqual(
      { status: 'account-created' },
    );
    const { descriptor: savedDescriptor, installation, operationId } = prepared;
    expect(f.post.mock.calls.at(-1)).toEqual([
      '/v1/auth/registration/receipt',
      { ...enrollment, descriptor: savedDescriptor, installation, operationId },
      200,
    ]);
  });

  it('only resends a journaled finalization after explicit confirmation and a fresh missing receipt', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const application = f.create();
    const input = { ...enrollment, password: enrollmentPassword };
    const journal = f.values.journal;
    const sent = f.post.mock.calls[2];
    f.post.mockResolvedValueOnce({ status: 'missing' });
    await expect(application.completeRegistration(input)).rejects.toThrow(
      'REGISTRATION_RECEIPT_MISSING',
    );
    expect(f.post).toHaveBeenCalledTimes(4);
    expect(f.values.journal).toBe(journal);
    await expect(application.requestRegistration({ email: input.email })).rejects.toThrow(
      'REGISTRATION_PENDING',
    );
    f.post.mockRejectedValueOnce(offline);
    await expect(application.completeRegistration(input, { confirmed: true })).rejects.toBe(
      offline,
    );
    expect(f.post).toHaveBeenCalledTimes(5);

    f.post.mockResolvedValueOnce({ status: 'missing' }).mockResolvedValueOnce({
      status: 'account-created',
    });
    await expect(application.completeRegistration(input, { confirmed: true })).resolves.toEqual({
      status: 'account-created',
    });
    expect(f.post.mock.calls.at(-1)).toEqual(sent);
    expect(f.values.journal).not.toContain('registration');
  });

  it.each([409, 429])(
    'retains the original journal after a refused resend (%i) so it can still recover the winner',
    async (status) => {
      const f = fixture();
      await prepareUncertainRegistration(f);
      const application = f.create();
      const journal = f.values.journal;
      f.post
        .mockResolvedValueOnce({ status: 'missing' })
        .mockRejectedValueOnce(new ApplicationHttpError('status', status));
      await expect(
        application.completeRegistration(
          { ...enrollment, password: enrollmentPassword },
          { confirmed: true },
        ),
      ).rejects.toMatchObject({ status });
      expect(f.values.journal).toBe(journal);
      f.post.mockResolvedValueOnce({ status: 'account-created' });
      await expect(
        application.completeRegistration({ ...enrollment, password: '' }),
      ).resolves.toEqual({ status: 'account-created' });
    },
  );

  it('clears only a proven expired intention and requires a separate action to request a new proof', async () => {
    const f = fixture();
    await prepareUncertainRegistration(f);
    const application = f.create();
    f.post.mockResolvedValueOnce({ status: 'expired' });
    await expect(
      application.completeRegistration(
        { ...enrollment, password: enrollmentPassword },
        { confirmed: true },
      ),
    ).rejects.toThrow('REGISTRATION_EXPIRED');
    expect(f.post).toHaveBeenCalledTimes(4);
    expect(f.values.journal).not.toContain('registration');
    await expect(
      application.completeRegistration(
        { ...enrollment, password: enrollmentPassword },
        { confirmed: true },
      ),
    ).rejects.toThrow('REGISTRATION_PENDING');
    f.post.mockResolvedValueOnce({ status: 'accepted' });
    await expect(application.requestRegistration({ email: enrollment.email })).resolves.toEqual({
      status: 'accepted',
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
      await expect(
        application.completeRegistration({ ...enrollment, password: '' }),
      ).rejects.toThrow('PARTIAL_STATE');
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
    await expect(restarted.validateCurrent()).resolves.toEqual({ status: 'issuance-pending' });
    expect(f.post).toHaveBeenCalledTimes(4);
    f.post.mockResolvedValueOnce({ status: 'missing' });
    f.post.mockImplementationOnce(async (_path, body) =>
      receipt(body, 2, '2026-12-16T12:10:00.000Z'),
    );
    const retry = restarted.retryPendingSession();
    await expect(restarted.validateCurrent()).rejects.toThrow('OPERATION_BUSY');
    await expect(retry).resolves.toMatchObject({ status: 'needs-validation' });
    expect(f.post.mock.calls.at(-1)?.[1]).toEqual(before);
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
    f.post.mockResolvedValueOnce({ status: 'missing' }).mockRejectedValueOnce(offline);
    await expect(restart.retryLogout()).rejects.toBe(offline);
    const logout = f.post.mock.calls.at(-1)![1];
    f.post.mockResolvedValueOnce({ status: 'committed' });
    await expect(f.create().validateCurrent()).resolves.toEqual({ status: 'signed-out' });
    expect(f.post.mock.calls.at(-1)).toEqual(['/v1/session/logout-receipt', logout, 200]);
    expect(f.values.journal).not.toContain(original.candidates.refresh);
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
    await expect(
      owner.bootstrapSession.withValidatedSession(async () => undefined),
    ).rejects.toThrow('SESSION_VALIDATION_REQUIRED');
    f.read.mockResolvedValueOnce({
      ...identity,
      credentialRevision: '9007199254740993',
      credentialDescriptor: descriptor,
    });
    const progress = new SessionValidationProgress();
    await expect(owner.validateCurrent(progress)).resolves.toMatchObject({
      status: 'active',
      session: { credentialRevision: '9007199254740993' },
    });
    expect(progress.step).toBe('session-dto');
    expect(f.set).toHaveBeenCalledTimes(2);
    f.read.mockResolvedValueOnce({
      ...identity,
      deviceId: identity.sessionId,
      credentialRevision: '1',
      credentialDescriptor: descriptor,
    });
    await expect(owner.validateCurrent()).rejects.toThrow('SESSION_MISMATCH');
    await expect(
      owner.bootstrapSession.withValidatedSession(async () => undefined),
    ).rejects.toThrow('SESSION_VALIDATION_REQUIRED');
    expect(f.post).toHaveBeenCalledOnce();
  });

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
    await expect(owner.validateCurrent()).resolves.toEqual({ status: 'issuance-pending' });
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
