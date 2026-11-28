const projectName = 'bunny-talks-3c2-qualification';
const serviceName = 'postgres';
const imageName = 'postgres:18.7';
const volumeName = 'bunny-talks-3c2-qualification-data';
const dataDirectory = '/var/lib/postgresql';
const publicationPort = '15433';

function fail() {
  throw new Error('Qualification container identity mismatch');
}

function overlapsDataDirectory(destination) {
  return (
    destination === dataDirectory ||
    destination.startsWith(`${dataDirectory}/`) ||
    dataDirectory.startsWith(`${destination.replace(/\/$/, '')}/`)
  );
}

function validatePortBindings(bindings) {
  const configured = Object.entries(bindings ?? {}).flatMap(([containerPort, values]) =>
    (Array.isArray(values) ? values : []).map((value) => ({ containerPort, ...value })),
  );
  if (
    configured.length !== 1 ||
    configured[0].containerPort !== '5432/tcp' ||
    configured[0].HostIp !== '127.0.0.1' ||
    configured[0].HostPort !== publicationPort
  )
    fail();
}

export function validateQualificationContainer(container, { requireRunning = false } = {}) {
  const labels = container?.Config?.Labels;
  const mounts = container?.Mounts;
  validatePortBindings(container?.HostConfig?.PortBindings);
  if (
    container?.Config?.Image !== imageName ||
    labels?.['com.docker.compose.project'] !== projectName ||
    labels?.['com.docker.compose.service'] !== serviceName ||
    labels?.['bunny-talks.profile'] !== 'qualification' ||
    !Array.isArray(mounts)
  )
    fail();

  const dataMounts = mounts.filter((mount) => mount.Destination === dataDirectory);
  if (
    dataMounts.length !== 1 ||
    dataMounts[0].Type !== 'volume' ||
    dataMounts[0].Name !== volumeName ||
    dataMounts[0].RW !== true ||
    mounts.some(
      (mount) => mount !== dataMounts[0] && overlapsDataDirectory(mount.Destination ?? ''),
    )
  )
    fail();

  const running = container?.State?.Running === true;
  if (requireRunning && !running) fail();
  if (running) {
    const actual = container?.NetworkSettings?.Ports;
    const published = Object.entries(actual ?? {}).flatMap(([containerPort, values]) =>
      (Array.isArray(values) ? values : []).map((value) => ({ containerPort, ...value })),
    );
    if (
      published.length !== 1 ||
      published[0].containerPort !== '5432/tcp' ||
      published[0].HostIp !== '127.0.0.1' ||
      published[0].HostPort !== publicationPort
    )
      fail();
  }
}

export function validateQualificationVolume(volume) {
  if (
    volume?.Name !== volumeName ||
    volume?.Driver !== 'local' ||
    Object.keys(volume.Options ?? {}).length !== 0 ||
    volume?.Labels?.['com.docker.compose.project'] !== projectName ||
    volume?.Labels?.['com.docker.compose.volume'] !== 'bunny_postgres_data'
  )
    fail();
}

export const qualificationPostgresIdentity = Object.freeze({
  projectName,
  serviceName,
  imageName,
  volumeName,
  dataDirectory,
  publicationPort,
});
