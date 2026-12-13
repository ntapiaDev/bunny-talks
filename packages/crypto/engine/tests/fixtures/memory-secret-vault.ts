import type { SignalProtocolLocalSecretVault } from '@open-e2ee/signal-protocol-sdk/local/vault';

export function createMemorySecretVault() {
  const secrets = new Map<string, Uint8Array>();
  const vault: SignalProtocolLocalSecretVault = {
    async getSecret(name) {
      return secrets.get(name)?.slice() ?? null;
    },
    async setSecret(name, value) {
      secrets.set(name, value.slice());
    },
    async deleteSecret(name) {
      secrets.delete(name);
    },
  };
  return {
    vault,
    secrets,
    wipe() {
      for (const secret of secrets.values()) secret.fill(0);
    },
  };
}
