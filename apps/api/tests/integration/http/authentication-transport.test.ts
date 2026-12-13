import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import { expect, it, vi } from 'vitest';
import { installationLoginSchema } from '@bunny-talks/validation';
import { classifyHttpError } from '../../../src/http-error-filter.js';
import { exactJsonRoutePolicy, jsonBodyPolicy } from '../../../src/shared/http/http-policy.js';

it('rejects duplicate JSON, absent installations and legacy bodies on the wire before login work', async () => {
  const app = express();
  const path = '/v1/auth/login';
  const work = vi.fn();
  app.post(
    path,
    jsonBodyPolicy(undefined, 8, true),
    exactJsonRoutePolicy(path, ['POST']),
    (request, response) => {
      const input = installationLoginSchema.safeParse(request.body);
      if (!input.success) {
        response.sendStatus(400);
        return;
      }
      work(input.data);
      response.sendStatus(201);
    },
  );
  app.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    response.sendStatus(classifyHttpError(error).status);
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const { port } = server.address() as AddressInfo;
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const body = {
      email: 'fixture@example.com',
      descriptor: { version: 1, profile: 'argon2id-64m-t3-p4-v19', salt: 'A'.repeat(22) },
      credentialSecret: 'A'.repeat(43),
      installation: `i1.${id}.${'A'.repeat(43)}`,
      candidates: {
        access: `a1.${id}.${'A'.repeat(43)}`,
        refresh: `f1.${id}.${'E'.repeat(43)}`,
        preparedAt: 1,
      },
    };
    async function send(raw: string) {
      const result = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: raw,
      });
      await result.arrayBuffer();
      return result.status;
    }
    const original = JSON.stringify(body);
    expect(await send(original.replace('"version":1', '"version":0,"\\u0076ersion":1'))).toBe(400);
    expect(await send(JSON.stringify({ ...body, installation: undefined }))).toBe(400);
    expect(await send(JSON.stringify({ email: body.email, password: 'synthetic original' }))).toBe(
      400,
    );
    expect(work).not.toHaveBeenCalled();
    expect(await send(original)).toBe(201);
    expect(work).toHaveBeenCalledExactlyOnceWith(body);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
