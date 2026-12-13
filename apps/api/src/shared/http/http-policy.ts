import {
  BadRequestException,
  HttpException,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { json } from 'express';
import { requireUniqueJsonKeys } from '@bunny-talks/validation';
import { recordAdmission } from '../observability/http-diagnostics.js';
import { acceptHttpInput } from './http-input.guard.js';

const maxBodyBytes = 8192;
type RequestSlot = { working: boolean; closed: boolean; release: () => void };
const requestSlots = new WeakMap<Request, RequestSlot>();

function finishHttpWork(slot: RequestSlot): void {
  if (slot.working && slot.closed) slot.release();
  slot.working = false;
}

/** The session lookup and the route handler run sequentially under the parser's slot. */
export async function runHttpWork<T>(request: Request, work: () => Promise<T>): Promise<T> {
  const slot = requestSlots.get(request);
  if (!slot) return work();
  if (slot.closed) throw new HttpException('', 503);
  slot.working = true;
  try {
    return await work();
  } finally {
    finishHttpWork(slot);
  }
}

/** Global transport protections run before any route-specific parsing. */
export function httpPolicy(request: Request, response: Response, next: NextFunction): void {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (request.rawHeaders.length > 128) {
    next(new BadRequestException());
    return;
  }
  const seen = new Set<string>();
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    const name = request.rawHeaders[index]!.toLowerCase();
    if (
      ['host', 'content-type', 'content-encoding', 'content-length', 'transfer-encoding'].includes(
        name,
      )
    ) {
      if (seen.has(name)) {
        next(new BadRequestException());
        return;
      }
      seen.add(name);
    }
  }
  next();
}

/** Bounds both declared and streamed JSON; does not validate a business schema. */
export function jsonBodyPolicy(
  limit = maxBodyBytes,
  concurrent?: number,
  strictKeys = false,
): RequestHandler {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('Invalid HTTP body limit');
  const parse = json({
    limit,
    inflate: false,
    strict: true,
    ...(strictKeys
      ? {
          verify(_request: unknown, _response: unknown, bytes: Buffer) {
            try {
              requireUniqueJsonKeys(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            } catch {
              throw new BadRequestException();
            }
          },
        }
      : {}),
  });
  let active = 0;
  return (request, response, next) => {
    const type = request.headers['content-type'];
    const hasBody =
      request.headers['transfer-encoding'] !== undefined ||
      (request.headers['content-length'] !== undefined &&
        request.headers['content-length'] !== '0');
    if (Number(request.headers['content-length']) > limit) {
      next(new HttpException('', 413));
      return;
    }
    if (
      (type !== undefined && !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type)) ||
      (hasBody && type === undefined) ||
      (request.headers['content-encoding'] !== undefined &&
        request.headers['content-encoding'] !== 'identity')
    ) {
      next(new UnsupportedMediaTypeException());
      return;
    }
    if (concurrent === undefined) {
      parse(request, response, next);
      return;
    }
    if (active >= concurrent) {
      recordAdmission('physical_refused');
      next(new HttpException('', 503));
      return;
    }
    active++;
    const slot = { working: true, closed: false, release: () => active-- };
    requestSlots.set(request, slot);
    response.once('close', () => {
      slot.closed = true;
      if (!slot.working) slot.release();
    });
    try {
      parse(request, response, (error?: unknown) => {
        finishHttpWork(slot);
        if (!slot.closed) next(error);
      });
    } catch (error) {
      finishHttpWork(slot);
      throw error;
    }
  };
}

/** Run after bounded parsing, before authentication, including for disallowed methods. */
export function noInputPolicy(
  canonicalPath: string,
  allowedMethods: readonly string[],
): RequestHandler {
  return (request, response, next) => {
    if (request.originalUrl.includes('?') || request.body !== undefined) {
      next(new BadRequestException());
      return;
    }
    // Preserve 4.4C1's method policy: router aliases did not use the canonical method table.
    if (request.path === canonicalPath && !allowedMethods.includes(request.method)) {
      response.setHeader('Allow', allowedMethods.join(', '));
      next(new HttpException('', 405));
      return;
    }
    acceptHttpInput(request);
    next();
  };
}

/** Exact sensitive routes: reject router aliases and query strings before any handler runs. */
export function exactJsonRoutePolicy(
  canonicalPath: string,
  allowedMethods: readonly string[],
): RequestHandler {
  return (request, response, next) => {
    if (request.path !== canonicalPath) {
      next(new NotFoundException());
      return;
    }
    if (request.originalUrl.includes('?')) {
      next(new BadRequestException());
      return;
    }
    if (!allowedMethods.includes(request.method)) {
      response.setHeader('Allow', allowedMethods.join(', '));
      next(new HttpException('', 405));
      return;
    }
    acceptHttpInput(request);
    next();
  };
}
