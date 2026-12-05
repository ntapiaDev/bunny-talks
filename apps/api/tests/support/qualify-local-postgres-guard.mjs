import assert from 'node:assert/strict';

export const disposablePostgresImage =
  'postgres:18.7@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328';
export const campaignPattern = /^bunny45a-[a-f0-9]{32}$/u;
export const dockerId = /^[a-f0-9]{64}$/u;

export function disposablePort(container, required = false) {
  const bindings = Object.entries(container.NetworkSettings?.Ports ?? {}).flatMap(([key, ports]) =>
    (ports ?? []).map((port) => ({ key, ...port })),
  );
  if (!bindings.length && !required) return undefined;
  const bindingsPort = Number(bindings[0]?.HostPort);
  assert.ok(
    bindings.length === 1 &&
      bindings[0].key === '5432/tcp' &&
      bindings[0].HostIp === '127.0.0.1' &&
      /^\d+$/.test(bindings[0].HostPort) &&
      bindingsPort > 0 &&
      bindingsPort <= 65535 &&
      ![15432, 15433].includes(bindingsPort),
    'Unsafe disposable PostgreSQL publication',
  );
  return bindingsPort;
}

export function validateDisposablePostgres(container, { campaign, running = true } = {}) {
  assert.equal(container.Config.Labels?.bunny45a, 'temporary');
  assert.equal(container.Config.Image, disposablePostgresImage);
  if (running) {
    assert.equal(container.State.Running, true);
    disposablePort(container, Boolean(campaign));
  }
  const volumes = container.Mounts.filter((mount) => mount.Type === 'volume');
  assert.equal(volumes.length, 1, 'Exactly one disposable PostgreSQL volume is required');
  assert.match(volumes[0].Name, /^bunny45a-[a-z0-9-]+$/);
  assert.equal(volumes[0].Destination, '/var/lib/postgresql');
  assert.equal(volumes[0].RW, true);
  if (campaign) {
    assert.match(campaign, campaignPattern);
    assert.match(container.Id, dockerId);
    assert.equal(container.Config.Labels['com.docker.compose.project'], campaign);
    assert.equal(container.Config.Labels['com.docker.compose.service'], 'postgres');
    assert.equal(volumes[0].Name, `${campaign}-data`);
  }
  // Reject an overlay that could redirect PGDATA outside the verified volume.
  assert.equal(
    container.Mounts.filter(
      (mount) =>
        mount.Destination === '/var' ||
        mount.Destination === '/var/lib' ||
        mount.Destination === '/var/lib/postgresql' ||
        mount.Destination.startsWith('/var/lib/postgresql/'),
    ).length,
    1,
    'Incompatible PostgreSQL mount',
  );
}
