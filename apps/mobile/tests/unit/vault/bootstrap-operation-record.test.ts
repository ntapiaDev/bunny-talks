import { expect, it, vi } from 'vitest';
import {
  classifyOperationJournal,
  parseBootstrapOperationRecord,
} from '../../../src/vault/bootstrap/bootstrap-operation-record';

const storeContext = {
  account: '\\'.repeat(128),
  device: '_'.repeat(128),
  vaultId: 'A'.repeat(22),
};
const sessionId = 'cbbbf3b9-b6e3-41a2-8c6c-bbe37186625f';
const context = {
  account: storeContext.account,
  device: storeContext.device,
  sessionId,
  vaultId: storeContext.vaultId,
};
const binding = {
  ...context,
  operationId: '77c612cf-753d-455a-9862-69059bab610a',
  expectedCredentialRevision: '9223372036854775807',
  candidateDigest: 'A'.repeat(43),
};
const v1 = { version: 1, ...binding, status: 'emission-uncertain' };
const v2 = { version: 2, ...binding, status: 'rejected', code: 'INVALID_PUBLICATION' };
const canonical = JSON.stringify(v1);

it.each([
  ['largest V1', v1, 706, 'operation-prepared-or-uncertain'],
  ['legacy rejection', { ...v1, status: 'rejected' }, 696, 'terminal-historical'],
  ['conflict', { ...v1, status: 'conflict' }, 696, 'terminal-historical'],
  ['largest V2', v2, 725, 'terminal-historical'],
] as const)(
  'reads the canonical %s journal through persistence and discovery',
  (_scenario, record, length, status) => {
    const raw = JSON.stringify(record);
    expect(raw).toHaveLength(length);
    expect(parseBootstrapOperationRecord(raw, context)).toEqual(record);
    expect(classifyOperationJournal(storeContext, sessionId, raw)).toEqual({
      status,
      context: storeContext,
    });
  },
);

it.each([
  ['invalid JSON', '{', 'partial'],
  ['incomplete binding', '{}', 'partial'],
  ['empty session', JSON.stringify({ ...v1, sessionId: '' }), 'partial'],
  [
    'missing digest with session',
    JSON.stringify({ ...v1, candidateDigest: undefined }),
    'divergent',
  ],
  ['different session', JSON.stringify({ ...v1, sessionId: binding.operationId }), 'divergent'],
  ['different account', JSON.stringify({ ...v1, account: 'different' }), 'divergent'],
  ['different device', JSON.stringify({ ...v1, device: 'different' }), 'divergent'],
  ['different vault', JSON.stringify({ ...v1, vaultId: `${'A'.repeat(21)}Q` }), 'divergent'],
  ['noncanonical whitespace', `${canonical} `, 'divergent'],
  ['duplicate field', canonical.replace('{', '{"version":1,'), 'divergent'],
  ['unknown field', JSON.stringify({ ...v1, extra: true }), 'divergent'],
  ['unknown version', JSON.stringify({ ...v1, version: 3 }), 'divergent'],
  ['V2 without code', JSON.stringify({ ...v2, code: undefined }), 'divergent'],
  ['unsupported V2 code', JSON.stringify({ ...v2, code: 'IDEMPOTENCY_MISMATCH' }), 'divergent'],
  ['noncanonical journal at the limit', canonical.padEnd(4096), 'divergent'],
] as const)('refuses %s consistently', (_scenario, raw, status) => {
  expect(parseBootstrapOperationRecord(raw, context)).toBeUndefined();
  expect(classifyOperationJournal(storeContext, sessionId, raw)).toEqual({ status });
});

it('refuses an oversized journal in the persistence parser before parsing', () => {
  const raw = canonical.padEnd(4097);
  const parse = vi.spyOn(JSON, 'parse');
  try {
    expect(parseBootstrapOperationRecord(raw, context)).toBeUndefined();
    expect(parse.mock.calls.filter(([input]) => input === raw)).toHaveLength(0);
  } finally {
    parse.mockRestore();
  }
});
