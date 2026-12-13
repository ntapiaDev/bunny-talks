import { expect, it } from 'vitest';
import {
  validateLocalMigrationUrl,
  verifyQualificationContainer,
  verifyLocalMigrationConnection,
} from '../../../scripts/migrate-local.mjs';
import { validateQualificationVolume } from '../../../scripts/qualification-postgres-guard.mjs';

it.each([
  undefined,
  'postgresql://bunny_dev:secret@localhost/bunny_talks',
  'postgresql://bunny_dev:secret@localhost:5432/bunny_talks',
  'postgresql://bunny_dev:secret@localhost:55432/bunny_talks',
  'postgresql://bunny_dev:secret@localhost:57488/bunny_talks',
  'postgresql://bunny_dev:secret@localhost:15432/bunny_talks_test',
  'postgresql://bunny_admin:secret@localhost:15432/bunny_talks',
  'postgresql://bunny_dev:secret@remote.invalid:15432/bunny_talks',
  'postgresql://bunny_dev:secret@localhost:15432/bunny_talks?schema=public',
  'postgresql://bunny_dev:secret@localhost:15432/bunny_talks#fragment',
])('rejects a migration to an unsafe destination', (value) => {
  expect(() => validateLocalMigrationUrl(value)).toThrow('Invalid local migration configuration');
});
it('accepts the dedicated local development destination', () => {
  expect(
    validateLocalMigrationUrl('postgresql://bunny_dev:secret@localhost:15432/bunny_talks').pathname,
  ).toBe('/bunny_talks');
});
it('accepts the explicit qualification URL and rejects a permanent/qualification crossing', () => {
  expect(
    validateLocalMigrationUrl(
      'postgresql://bunny_dev:secret@127.0.0.1:15433/bunny_talks',
      'qualification',
    ).port,
  ).toBe('15433');
  expect(() =>
    validateLocalMigrationUrl(
      'postgresql://bunny_dev:secret@127.0.0.1:15432/bunny_talks',
      'qualification',
    ),
  ).toThrow();
  expect(() =>
    validateLocalMigrationUrl('postgresql://bunny_dev:secret@127.0.0.1:15433/bunny_talks'),
  ).toThrow();
});
it('requires the exact qualification Compose container, volume and loopback binding before migration', () => {
  const container = {
    Config: {
      Image: 'postgres:18.7',
      Labels: {
        'com.docker.compose.project': 'bunny-talks-3c2-qualification',
        'com.docker.compose.service': 'postgres',
        'bunny-talks.profile': 'qualification',
      },
    },
    Mounts: [
      {
        Type: 'volume',
        Name: 'bunny-talks-3c2-qualification-data',
        Destination: '/var/lib/postgresql',
        RW: true,
      },
    ],
    HostConfig: { PortBindings: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '15433' }] } },
    State: { Running: true },
    NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '15433' }] } },
  };
  expect(() => verifyQualificationContainer(container, { requireRunning: true })).not.toThrow();
  for (const patch of [
    {
      Config: {
        ...container.Config,
        Labels: { ...container.Config.Labels, 'com.docker.compose.project': 'bunny-talks' },
      },
    },
    {
      Config: {
        ...container.Config,
        Labels: { ...container.Config.Labels, 'com.docker.compose.service': 'other' },
      },
    },
    { Config: { ...container.Config, Image: 'postgres:18.6' } },
    {
      Mounts: [
        {
          Type: 'volume',
          Name: 'bunny-talks_bunny_postgres_data',
          Destination: '/var/lib/postgresql',
        },
      ],
    },
    { Mounts: [{ ...container.Mounts[0], RW: false }] },
    { Mounts: [...container.Mounts, { Type: 'bind', Destination: '/var/lib/postgresql/data' }] },
    { HostConfig: { PortBindings: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '15433' }] } } },
    {
      HostConfig: {
        PortBindings: {
          '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '15433' }],
          '5433/tcp': [{ HostIp: '127.0.0.1', HostPort: '15434' }],
        },
      },
    },
    { NetworkSettings: { Ports: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '15433' }] } } },
    { State: { Running: false } },
  ])
    expect(() =>
      verifyQualificationContainer({ ...container, ...patch }, { requireRunning: true }),
    ).toThrow('Qualification container identity mismatch');
});
it('validates the physical qualification volume identity and Compose labels', () => {
  const volume = {
    Name: 'bunny-talks-3c2-qualification-data',
    Driver: 'local',
    Labels: {
      'com.docker.compose.project': 'bunny-talks-3c2-qualification',
      'com.docker.compose.volume': 'bunny_postgres_data',
    },
  };
  expect(() => validateQualificationVolume(volume)).not.toThrow();
  for (const Options of [null, {}])
    expect(() => validateQualificationVolume({ ...volume, Options })).not.toThrow();
  for (const patch of [
    { Name: 'bunny-talks_bunny_postgres_data' },
    { Driver: 'other' },
    { Options: { type: 'none', o: 'bind', device: '/host/other-data' } },
    { Options: { type: 'nfs', device: ':/other-data' } },
    { Labels: { ...volume.Labels, 'com.docker.compose.project': 'bunny-talks' } },
    { Labels: { ...volume.Labels, 'com.docker.compose.volume': 'other' } },
  ])
    expect(() => validateQualificationVolume({ ...volume, ...patch })).toThrow(
      'Qualification container identity mismatch',
    );
});

it.each(['18.6', '18.70', '19.7', '', undefined])(
  'rejects an unexpected server version',
  async (version) => {
    await expect(
      verifyLocalMigrationConnection({ query: async () => ({ rows: [{ safe: true, version }] }) }),
    ).rejects.toThrow('Unsafe local migration');
  },
);
it.each(['18.7', '18.7 (Debian build)'])('accepts PostgreSQL 18.7', async (version) => {
  await expect(
    verifyLocalMigrationConnection({ query: async () => ({ rows: [{ safe: true, version }] }) }),
  ).resolves.toBeUndefined();
});
it('still rejects unsafe server permissions on the correct version', async () => {
  await expect(
    verifyLocalMigrationConnection({
      query: async () => ({ rows: [{ safe: false, version: '18.7' }] }),
    }),
  ).rejects.toThrow('Unsafe local migration');
});
