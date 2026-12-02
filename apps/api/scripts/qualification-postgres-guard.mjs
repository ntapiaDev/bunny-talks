const projectName = 'bunny-talks-3c2-qualification';
const serviceName = 'postgres';
const imageName = 'postgres:18.7';
const volumeName = 'bunny-talks-3c2-qualification-data';
const dataDirectory = '/var/lib/postgresql';
const publicationPort = '15433';

const identities = {
  qualification: { projectName, volumeName, publicationPort },
  permanent: {
    projectName: 'bunny-talks',
    volumeName: 'bunny-talks_bunny_postgres_data',
    publicationPort: '15432',
  },
};

function fail(profile) {
  throw new Error(
    profile === 'qualification'
      ? 'Qualification container identity mismatch'
      : 'Standard PostgreSQL container or volume identity mismatch',
  );
}

function overlapsDataDirectory(destination) {
  return (
    destination === dataDirectory ||
    destination.startsWith(`${dataDirectory}/`) ||
    dataDirectory.startsWith(`${destination.replace(/\/$/, '')}/`)
  );
}

function validatePortBindings(bindings, port, profile) {
  const configured = Object.entries(bindings ?? {}).flatMap(([containerPort, values]) =>
    (Array.isArray(values) ? values : []).map((value) => ({ containerPort, ...value })),
  );
  if (
    configured.length !== 1 ||
    configured[0].containerPort !== '5432/tcp' ||
    configured[0].HostIp !== '127.0.0.1' ||
    configured[0].HostPort !== port
  )
    fail(profile);
}

export function validateLocalPostgresContainer(
  container,
  profile,
  { requireRunning = false } = {},
) {
  const identity = identities[profile];
  const labels = container?.Config?.Labels;
  const mounts = container?.Mounts;
  validatePortBindings(container?.HostConfig?.PortBindings, identity.publicationPort, profile);
  if (
    container?.Config?.Image !== imageName ||
    labels?.['com.docker.compose.project'] !== identity.projectName ||
    labels?.['com.docker.compose.service'] !== serviceName ||
    (profile === 'qualification' && labels?.['bunny-talks.profile'] !== 'qualification') ||
    !Array.isArray(mounts)
  )
    fail(profile);

  const dataMounts = mounts.filter((mount) => mount.Destination === dataDirectory);
  if (
    dataMounts.length !== 1 ||
    dataMounts[0].Type !== 'volume' ||
    dataMounts[0].Name !== identity.volumeName ||
    dataMounts[0].RW !== true ||
    mounts.some(
      (mount) => mount !== dataMounts[0] && overlapsDataDirectory(mount.Destination ?? ''),
    )
  )
    fail(profile);

  const running = container?.State?.Running === true;
  if (requireRunning && !running) fail(profile);
  if (running) {
    const actual = container?.NetworkSettings?.Ports;
    const published = Object.entries(actual ?? {}).flatMap(([containerPort, values]) =>
      (Array.isArray(values) ? values : []).map((value) => ({ containerPort, ...value })),
    );
    if (
      published.length !== 1 ||
      published[0].containerPort !== '5432/tcp' ||
      published[0].HostIp !== '127.0.0.1' ||
      published[0].HostPort !== identity.publicationPort
    )
      fail(profile);
  }
}

export function validateLocalPostgresVolume(volume, profile) {
  const identity = identities[profile];
  if (
    volume?.Name !== identity.volumeName ||
    volume?.Driver !== 'local' ||
    Object.keys(volume.Options ?? {}).length !== 0 ||
    volume?.Labels?.['com.docker.compose.project'] !== identity.projectName ||
    volume?.Labels?.['com.docker.compose.volume'] !== 'bunny_postgres_data'
  )
    fail(profile);
}

export function validateQualificationContainer(container, options) {
  validateLocalPostgresContainer(container, 'qualification', options);
}

export function validateQualificationVolume(volume) {
  validateLocalPostgresVolume(volume, 'qualification');
}

export const qualificationPostgresIdentity = Object.freeze({
  projectName,
  serviceName,
  imageName,
  volumeName,
  dataDirectory,
  publicationPort,
});
const localDockerSocket = 'unix:///var/run/docker.sock';

export function localDockerEnvironment(env) {
  if (
    (env.DOCKER_HOST && env.DOCKER_HOST !== localDockerSocket) ||
    (env.DOCKER_CONTEXT && env.DOCKER_CONTEXT !== 'default')
  )
    throw new Error(
      'Local PostgreSQL tooling requires the local Docker socket and default context.',
    );

  const { HOME, PATH, USER, LOGNAME, LANG } = env;
  return { HOME, PATH, USER, LOGNAME, LANG, DOCKER_HOST: localDockerSocket };
}
