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
const pending = { format: 'bootstrap-operation-v1', ...binding, status: 'emission-uncertain' };
const rejected = { ...pending, status: 'rejected', code: 'INVALID_PUBLICATION' };
const canonical = JSON.stringify(pending);

it.each([
  ['uncertain', pending, 'operation-prepared-or-uncertain'],
  ['conflict', { ...pending, status: 'conflict' }, 'terminal-historical'],
  ['rejected', rejected, 'terminal-historical'],
] as const)(
  'reads the canonical %s journal through persistence and discovery',
  (_scenario, record, status) => {
    const raw = JSON.stringify(record);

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
  ['empty session', JSON.stringify({ ...pending, sessionId: '' }), 'partial'],
  [
    'missing digest with session',
    JSON.stringify({ ...pending, candidateDigest: undefined }),
    'divergent',
  ],
  ['different account', JSON.stringify({ ...pending, account: 'different' }), 'divergent'],
  ['different device', JSON.stringify({ ...pending, device: 'different' }), 'divergent'],
  ['different vault', JSON.stringify({ ...pending, vaultId: `${'A'.repeat(21)}Q` }), 'divergent'],
  ['noncanonical whitespace', `${canonical} `, 'divergent'],
  ['duplicate field', canonical.replace('{', '{"version":1,'), 'divergent'],
  ['unknown field', JSON.stringify({ ...pending, extra: true }), 'divergent'],
  [
    'unknown or obsolete format',
    JSON.stringify({ ...pending, format: undefined, version: 2, receiptVersion: 2 }),
    'divergent',
  ],
  ['rejection without code', JSON.stringify({ ...rejected, code: undefined }), 'divergent'],
  [
    'unsupported rejection code',
    JSON.stringify({ ...rejected, code: 'IDEMPOTENCY_MISMATCH' }),
    'divergent',
  ],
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
