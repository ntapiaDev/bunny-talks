import { vaultIdSchema } from '@bunny-talks/validation';

export interface BootstrapStoreContext {
  readonly account: string;
  readonly device: string;
  readonly vaultId: string;
}

export function validBootstrapVaultId(vaultId: unknown): vaultId is string {
  return vaultIdSchema.safeParse(vaultId).success;
}

export function validBootstrapStoreContext(context: BootstrapStoreContext): boolean {
  return (
    typeof context.account === 'string' &&
    /^[!-~]{1,128}$/u.test(context.account) &&
    typeof context.device === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/u.test(context.device) &&
    validBootstrapVaultId(context.vaultId)
  );
}
