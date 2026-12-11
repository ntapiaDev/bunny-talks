import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { Socket } from 'node:net';
import process from 'node:process';
import type { TLSSocket } from 'node:tls';
import { pathToFileURL } from 'node:url';
import { passwordRangeLimit, passwordRangeProbes } from './password-range.ts';

const passwordRangeHeaders = new Set([
  'host',
  'connection',
  'accept',
  'accept-language',
  'user-agent',
  'cache-control',
  'accept-encoding',
  'add-padding',
  'content-length',
]);

export async function startPasswordRangeReceiver(directory: string, basePort = 29443) {
  const host = '127.0.0.1';
  const ports = {
    A: basePort,
    B: basePort ? basePort + 1 : 0,
    control: basePort ? basePort + 5 : 0,
  };
  const keys = {
    key: await readFile(directory + '/server.key'),
    cert: await readFile(directory + '/server.pem'),
  };
  let overflow = false;
  const connections: {
    id: number;
    destination: string;
    closedAtMs: number | null;
    tls: string | null;
  }[] = [];
  const events: {
    destination: string;
    path: string;
    connectionId: number | undefined;
    startedAtMs: number;
    configuredFraming: 'length' | 'chunked' | 'other' | 'unobserved';
    passwordRangeRequest?: boolean;
    passwordRangeBytesOffered?: number;
    fixtureCut?: boolean;
    headersSent: boolean;
    responseStatus?: number;
    responseStarted: boolean;
    closed: boolean;
    finished: boolean;
  }[] = [];
  const sockets = new Set<Socket>();
  const peers = new Map<string, (typeof connections)[number]>();
  const peer = (destination: string, socket: Socket) => destination + ':' + socket.remotePort;
  const handler = (destination: 'A' | 'B') => (req: IncomingMessage, res: ServerResponse) => {
    if (events.length >= 4096) {
      overflow = true;
      res.writeHead(503).end();
      return;
    }
    const range = passwordRangeProbes.find(([, prefix]) => req.url === '/range/' + prefix);
    const event: (typeof events)[number] = {
      destination,
      path: range?.[0] ?? '/unexpected',
      connectionId: peers.get(peer(destination, req.socket))?.id,
      startedAtMs: Date.now(),
      configuredFraming: 'unobserved',
      headersSent: false,
      responseStarted: false,
      closed: false,
      finished: false,
    };
    events.push(event);
    const recordHeaders = () => {
      event.headersSent = res.headersSent;
      if (!event.headersSent) return;
      event.responseStatus = res.statusCode;
      const transfer = res.getHeader('Transfer-Encoding');
      event.configuredFraming =
        transfer !== undefined
          ? transfer === 'chunked' && !res.hasHeader('Content-Length')
            ? 'chunked'
            : 'other'
          : res.hasHeader('Content-Length')
            ? 'length'
            : 'unobserved';
    };
    res.once('finish', () => {
      recordHeaders();
      event.finished = true;
    });
    res.once('close', () => {
      recordHeaders();
      event.closed = true;
    });
    if (!range) {
      req.resume();
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    event.passwordRangeRequest =
      req.method === 'GET' &&
      req.headers.host === 'localhost:' + ports[destination] &&
      req.headers['add-padding'] === 'true' &&
      req.headers['user-agent'] === 'PasswordRange' &&
      req.headers['accept-language'] === '*' &&
      req.headers['cache-control'] === 'no-store' &&
      req.headers['accept-encoding'] === 'identity' &&
      (req.headers.accept === undefined || req.headers.accept === '*/*') &&
      Object.entries(req.headersDistinct).every(
        ([name, values]) => passwordRangeHeaders.has(name) && values?.length === 1,
      ) &&
      (req.headers['content-length'] ?? '0') === '0';
    req.resume();
    res.setHeader('Content-Type', 'text/plain');
    const bodySize = range[0].startsWith('oversize') ? passwordRangeLimit + 1 : passwordRangeLimit;
    switch (range[0]) {
      case 'exact':
      case 'oversize-length':
      case 'oversize':
      case 'exact-chunked':
      case 'oversize-streamed': {
        event.passwordRangeBytesOffered = bodySize;
        if (range[0] === 'exact' || range[0] === 'oversize-length') {
          if (range[0] === 'exact')
            res.setHeader('Set-Cookie', 'fixture=only; Secure; HttpOnly; Path=/');
          else res.setHeader('Connection', 'close');
          res.setHeader('Content-Length', bodySize);
        } else res.setHeader('Transfer-Encoding', 'chunked');
        if (range[0] !== 'exact-chunked' && range[0] !== 'oversize-streamed') {
          res.end(Buffer.alloc(bodySize, 65));
          break;
        }
        const block = Buffer.alloc(passwordRangeLimit / 8, 65);
        for (let offset = 0; offset < passwordRangeLimit; offset += block.length) res.write(block);
        res.end(range[0] === 'oversize-streamed' ? 'A' : undefined);
        break;
      }
      case 'redirect':
        res.writeHead(307, { Location: 'https://localhost:' + ports.B + req.url }).end();
        break;
      case 'warm':
        res.setHeader('Content-Length', 1);
        res.end('A');
        break;
      case 'cut-reused':
        event.fixtureCut = true;
        res.destroy();
        break;
      default: {
        if (range[0] === 'cut-chunked') res.setHeader('Transfer-Encoding', 'chunked');
        else res.setHeader('Content-Length', 1000);
        res.flushHeaders();
        event.passwordRangeBytesOffered = 1;
        res.write('A', (error) => {
          if (!error) {
            event.responseStarted = true;
          }
        });
        const watchdog = setTimeout(
          () => {
            event.fixtureCut = true;
            res.destroy();
          },
          range[0] === 'cut-after-headers' || range[0] === 'cut-chunked' ? 100 : 6000,
        );
        res.once('close', () => clearTimeout(watchdog));
        break;
      }
    }
  };

  const servers = {
    A: createHttpsServer(keys, handler('A')),
    B: createHttpsServer(keys, handler('B')),
    control: createServer((req, res) => {
      if (req.method !== 'GET' || req.url !== '/runtime') {
        res.writeHead(404).end();
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('X-Bunny-Fixture-Pid', String(process.pid));
      res.end(JSON.stringify({ overflow, events, connections }));
    }),
  };
  for (const [destination, server] of [
    ['A', servers.A],
    ['B', servers.B],
  ] as const) {
    server.on('connection', (socket: Socket) => {
      sockets.add(socket);
      if (connections.length >= 4096) overflow = true;
      else {
        const row = { id: connections.length + 1, destination, closedAtMs: null, tls: null };
        connections.push(row);
        peers.set(peer(destination, socket), row);
      }
      socket.once('close', () => {
        const row = peers.get(peer(destination, socket));
        if (row) row.closedAtMs = Date.now();
        peers.delete(peer(destination, socket));
        sockets.delete(socket);
      });
    });
    server.on('secureConnection', (socket: TLSSocket) => {
      const row = peers.get(peer(destination, socket));
      if (row) row.tls = socket.getProtocol();
    });
  }
  const close = async () => {
    sockets.forEach((socket) => socket.destroy());
    await Promise.all(
      Object.values(servers).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
            server.closeAllConnections();
          }),
      ),
    );
  };
  try {
    for (const destination of ['A', 'B', 'control'] as const) {
      const server = servers[destination];
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(ports[destination], host, () => {
          server.off('error', reject);
          resolve();
        });
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing fixture TCP address');
      ports[destination] = address.port;
    }
  } catch (error) {
    await close();
    throw error;
  }
  return { close, ports };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = process.argv[2];
  if (!directory) throw new Error('Certificate directory required');
  const receiver = await startPasswordRangeReceiver(directory);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void receiver.close());
  }
}
