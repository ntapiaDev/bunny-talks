import { describe, expect, it } from 'vitest';
import { readHttpConfig } from '../../../src/config.js';
import {
  canonicalIp,
  requestSource,
  requestSourcePolicy,
} from '../../../src/shared/http/request-source.js';

const config = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1/app',
};

describe('request provenance', () => {
  it.each([
    ['192.0.2.1', '192.0.2.1'],
    ['::FFFF:C000:201', '192.0.2.1'],
    ['2001:0DB8:0:0:0:0:0:1', '2001:db8::1'],
    ['2001:db8::2', '2001:db8::2'],
    ['::192.0.2.1', '::192.0.2.1'],
  ])('canonicalizes %s without aggregation', (value, canonical) => {
    expect(canonicalIp(value)).toBe(canonical);
  });
  it.each(['192.00.2.1', '192.0.2.1:80', 'fe80::1%eth0', '[2001:db8::1]', '192.0.2.1, 192.0.2.2'])(
    'rejects ambiguous input %s',
    (value) => expect(canonicalIp(value)).toBeUndefined(),
  );
  it.each([
    { API_REQUEST_PROVENANCE: 'auto' },
    { API_TRUSTED_PROXY_PEERS: '127.0.0.1' },
    { API_REQUEST_PROVENANCE: 'proxy' },
    { API_REQUEST_PROVENANCE: 'proxy', API_TRUSTED_PROXY_PEERS: '0.0.0.0' },
    { API_REQUEST_PROVENANCE: 'proxy', API_TRUSTED_PROXY_PEERS: '127.0.0.1,::ffff:127.0.0.1' },
    { API_REQUEST_PROVENANCE: 'proxy', API_TRUSTED_PROXY_PEERS: '127.0.0.0/8' },
  ])('refuses ambiguous configuration %#', (override) => {
    expect(() => readHttpConfig({ ...config, ...override })).toThrow(
      'Invalid HTTP server configuration',
    );
  });
  it('uses the normalized peer in direct mode and refuses contradictory provenance in proxy mode', () => {
    const env = {
      ...config,
      API_REQUEST_PROVENANCE: 'proxy',
      API_TRUSTED_PROXY_PEERS: '::ffff:127.0.0.1',
    };
    const provenance = readHttpConfig(env).provenance!;
    expect(provenance).toEqual({ mode: 'proxy', peers: ['127.0.0.1'] });
    const input = {
      socket: { remoteAddress: '::ffff:127.0.0.1' },
      rawHeaders: ['X-Bunny-Client-IP', '2001:db8::1', 'Forwarded', 'for=2001:db8::2'],
    } as Parameters<ReturnType<typeof requestSourcePolicy>>[0];
    const response = {} as Parameters<ReturnType<typeof requestSourcePolicy>>[1];
    requestSourcePolicy(provenance)(input, response, (error) =>
      expect(error).toBeInstanceOf(Error),
    );
    requestSourcePolicy({ mode: 'direct' })(input, response, (error) =>
      expect(error).toBeUndefined(),
    );
    expect(requestSource(input)).toBe('127.0.0.1');
  });
});
