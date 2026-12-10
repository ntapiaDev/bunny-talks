import { describe, expect, it, vi } from 'vitest';
import { assertFreshDiagnosticStores } from '../../../qualification/crypto/diagnostics/initial-state';

function emptyStore() {
  return {
    inspectLocalIdentity: vi.fn(async (): Promise<{ status: 'absent' | 'partial' }> => ({
      status: 'absent',
    })),
    getEcSignedPreKey: vi.fn(async () => null),
    getKyberPreKey: vi.fn(async () => null),
    getSessionRecord: vi.fn(async () => null),
  };
}

describe('diagnostic initialization', () => {
  it('accepts only empty diagnostic state', async () => {
    const a = emptyStore();
    const b = emptyStore();
    const c = emptyStore();
    await expect(assertFreshDiagnosticStores(a, b, c)).resolves.toBeUndefined();
    expect(c.getSessionRecord).toHaveBeenCalledTimes(2);
  });
  it('refuses a partial registration or orphaned session before generating identities', async () => {
    const a = emptyStore();
    const b = emptyStore();
    const c = emptyStore();
    b.inspectLocalIdentity.mockResolvedValueOnce({ status: 'partial' });
    await expect(assertFreshDiagnosticStores(a, b, c)).rejects.toThrow('partially initialized');
    b.inspectLocalIdentity.mockRejectedValueOnce(new Error('Synthetic read failure'));
    await expect(assertFreshDiagnosticStores(a, b, c)).rejects.toThrow('Synthetic read failure');
    c.getSessionRecord.mockResolvedValueOnce({} as never);
    await expect(assertFreshDiagnosticStores(a, b, c)).rejects.toThrow('contains a session');
  });
});
