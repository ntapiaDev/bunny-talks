import { isIP, SocketAddress } from 'node:net';
import { BadRequestException } from '@nestjs/common';
import type { Request, RequestHandler } from 'express';

const sourceHeader = 'x-bunny-client-ip';
const sources = new WeakMap<Request, string>();

export type RequestProvenance =
  { readonly mode: 'direct' } | { readonly mode: 'proxy'; readonly peers: readonly string[] };

export function canonicalIp(value: string): string | undefined {
  if (value.includes('%')) return undefined;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return undefined;
  const address = new SocketAddress({ address: value, family: 'ipv6' }).address;
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

export function requestSourcePolicy(provenance: RequestProvenance): RequestHandler {
  const peers = provenance.mode === 'proxy' ? new Set(provenance.peers) : undefined;
  return (request, _response, next) => {
    const peer = canonicalIp(request.socket.remoteAddress ?? '');
    let source = peer;
    if (peers) {
      source = undefined;
      if (peer && peers.has(peer)) {
        for (let index = 0; index < request.rawHeaders.length; index += 2) {
          const name = request.rawHeaders[index]!.toLowerCase();
          if (name === sourceHeader) {
            if (source !== undefined) {
              next(new BadRequestException());
              return;
            }
            source = canonicalIp(request.rawHeaders[index + 1]!);
            if (source) continue;
          } else if (name !== 'forwarded' && !name.startsWith('x-forwarded-')) {
            continue;
          }
          next(new BadRequestException());
          return;
        }
      }
    }
    if (source === undefined) {
      next(new BadRequestException());
      return;
    }
    sources.set(request, source);
    next();
  };
}

export function requestSource(request: Request): string {
  const source = sources.get(request);
  if (source === undefined) throw new BadRequestException();
  return source;
}
