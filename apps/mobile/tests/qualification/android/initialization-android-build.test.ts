import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { afterAll, beforeAll, expect, it } from 'vitest';

const qualification = new URL('../../../qualification/android/', import.meta.url);
const caName = 'bunny_initialization_qualification_ca.pem';
let fixture: string;
let repo: string;
let script: string;
let sdk: string;
let home: string;
let output: string;
let cert: string;

beforeAll(() => {
  fixture = mkdtempSync('/tmp/bunny-android-build-test.');
  home = join(fixture, 'home');
  output = join(home, '.cache/bunny-talks/android');
  sdk = join(fixture, 'sdk');
  repo = join(fixture, 'repo');
  const android = join(repo, 'apps/mobile/qualification/android');
  cpSync(qualification, android, { recursive: true });
  script = join(android, 'build-android.sh');
  const tools = join(sdk, 'build-tools/37.0.0');
  mkdirSync(tools, { recursive: true });
  const platform = join(sdk, 'platforms/android-37.0');
  mkdirSync(platform, { recursive: true });
  writeFileSync(join(platform, 'android.jar'), 'fixture Android SDK');
  mkdirSync(output, { recursive: true, mode: 0o700 });
  mkdirSync(join(fixture, 'bin'));
  mkdirSync(join(repo, 'node_modules/.pnpm'), { recursive: true });
  for (const file of ['pnpm-lock.yaml', 'node_modules/.pnpm/lock.yaml']) {
    writeFileSync(join(repo, file), 'same-lock');
  }
  writeFileSync(join(fixture, 'bin/findmnt'), '#!/bin/sh\necho ext4\n', { mode: 0o700 });
  writeFileSync(
    join(fixture, 'bin/pnpm'),
    `#!/usr/bin/env bash
set -eu
[[ "$PWD" == "${'$'}{HOME%/*}/repo" ]]
if [[ "$*" == '--fail-if-no-match --filter @bunny-talks/mobile^... exec rm -rf -- dist' ]]; then
  exec rm -rf -- packages/contracts/dist
fi
[[ "$*" == '--fail-if-no-match --filter @bunny-talks/mobile^... --workspace-concurrency=1 --if-present build' ]]
[[ ! -e packages/contracts/dist/obsolete.js ]]
touch "$HOME/packages-built"
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(fixture, 'bin/mv'),
    `#!/usr/bin/env bash
if [[ -f "$HOME/interrupt-publication" && "$1" == --update=none && "$2" == -T ]]; then
  kill -TERM "$PPID"
  exit 1
fi
exec /usr/bin/mv "$@"
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, 'apksigner'),
    `#!/usr/bin/env bash
set -eu
[[ "$1" == verify && "$2" == --print-certs && -s "$3" ]]
if [[ -f "$HOME/signer-output" ]]; then
  cat "$HOME/signer-output"
else
  echo 'V3.0 Signer: certificate SHA-256 digest: ${'a'.repeat(64)}'
fi
[[ ! -e "$HOME/fail-signature" ]]
`,
    { mode: 0o700 },
  );
  const expo = join(repo, 'apps/mobile/node_modules/expo/bin');
  mkdirSync(expo, { recursive: true });
  writeFileSync(
    join(expo, 'cli'),
    `const fs = require('node:fs');
if (require('node:path').resolve('../..') !== require('node:path').resolve(process.env.HOME, '../repo') ||
    !fs.existsSync(process.env.HOME + '/packages-built')) process.exit(2);
if (process.argv.slice(2).join(' ') !== 'prebuild --platform android --no-install' ||
    process.env.EXPO_NO_DOTENV !== '1' || process.env.NODE_OPTIONS || process.env.API_TLS_KEY_FILE ||
    process.env.BUNNY_HTTPS_STANDARD_JSON) process.exit(2);
if (process.env.BUNNY_ANDROID_HTTPS_PROFILE === 'standard' &&
    process.env.EXPO_PUBLIC_BUNNY_API_ORIGIN !== 'https://10.0.2.2:30443') process.exit(2);
if (fs.existsSync(process.env.HOME + '/fail-expo')) {
  console.error('simulated Expo failure');
  process.exit(41);
}
fs.mkdirSync('android');
fs.copyFileSync('qualification/android/gradlew', 'android/gradlew');
`,
  );
  writeFileSync(
    join(android, 'gradlew'),
    `#!/usr/bin/env bash
set -euo pipefail
[[ "$PWD" == */apps/mobile/android ]]
[[ "$1" == --no-daemon && "$2" == --max-workers=2 ]]
[[ "${'$'}{!#}" =~ :app:assemble(Debug|Release) ]]
[[ ! -e "$HOME/fail-compile" ]] || { echo 'simulated Gradle failure' >&2; exit 42; }

profile=${'$'}{BUNNY_CRYPTO_QUALIFICATION:-}
package=fr.bunnytalks.mobile
case "$profile" in
  initialization) package+=.cryptoinitialization ;;
  synthetic) package+=.cryptoqualification ;;
  '') ;;
  *) exit 2 ;;
esac
[[ "$profile" == "${'$'}{EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION:-}" ]]
ca=''
variant=debug
[[ "${'$'}{!#}" != :app:assembleRelease ]] || variant=release
if [[ "$profile" == synthetic ]]; then
  [[ "$variant" == release && "$ENTRY_FILE" == qualification/android/synthetic-entry.tsx ]]
  [[ -z "${'$'}{EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN:-}" ]]
  mkdir -p app/build/outputs/mapping/release
  echo 'fixture R8 configuration' > app/build/outputs/mapping/release/configuration.txt
  if [[ ! -e "$HOME/missing-mapping" ]]; then
    echo 'fixture R8 mapping' > app/build/outputs/mapping/release/mapping.txt
  fi
else
  [[ -z "${'$'}{ENTRY_FILE:-}" ]]
fi
if [[ "$variant" == debug ]]; then
  [[ "$*" == *'-I ../qualification/android/qualification-https.init.gradle'* ]]
  for arg in "$@"; do
    if [[ "$arg" == -PbunnyQualificationHttpsResources=* ]]; then staged=${'$'}{arg#*=}; fi
  done
  resources="$staged/res"
  ca="$resources/raw/${caName}"
  xml="$resources/xml/bunny_initialization_qualification_network_security.xml"
  grep -Fq '>10.0.2.2</domain>' "$xml"
  grep -Fq 'android:value="https://10.0.2.2:30443"' "$staged/AndroidManifest.xml"
  if [[ "$profile" == initialization ]]; then
    [[ "$BUNNY_ANDROID_HTTPS_PROFILE" == initialization-https ]]
    [[ "$EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN" == https://10.0.2.2:30443 && -z "${'$'}{EXPO_PUBLIC_BUNNY_API_ORIGIN:-}" ]]
    if grep -Fq '127.0.0.1' "$xml"; then exit 2; fi
    grep -Fq EXDevClientEmbeddedBundle "$staged/AndroidManifest.xml"
  else
    [[ "$BUNNY_ANDROID_HTTPS_PROFILE" == standard && -z "$profile" ]]
    [[ "$EXPO_PUBLIC_BUNNY_API_ORIGIN" == https://10.0.2.2:30443 && -z "${'$'}{EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN:-}" ]]
    grep -Fq 'cleartextTrafficPermitted="true"><domain includeSubdomains="false">127.0.0.1</domain>' "$xml"
    if grep -Fq EXDevClientEmbeddedBundle "$staged/AndroidManifest.xml"; then exit 2; fi
    grep -Fq android.permission.SYSTEM_ALERT_WINDOW "$staged/AndroidManifest.xml"
  fi
  [[ "$(stat -c '%a' "$resources" "$ca" "$xml" | paste -sd ' ')" == '700 600 600' ]]
else
  [[ -z "${'$'}{BUNNY_ANDROID_HTTPS_PROFILE:-}${'$'}{EXPO_PUBLIC_BUNNY_API_ORIGIN:-}${'$'}{EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN:-}" ]]
  [[ "$*" != *qualification-https.init.gradle* ]]
fi
mkdir -p "app/build/outputs/apk/$variant"
python3 ../qualification/android/archive.py "app/build/outputs/apk/$variant/app-$variant.apk" "$package" "$variant" "$ca"
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(android, 'archive.py'),
    `from pathlib import Path
import sys, zipfile
apk, package, variant, ca = sys.argv[1:]
with zipfile.ZipFile(apk, 'w') as archive:
    archive.writestr(zipfile.ZipInfo('metadata'), f"{package} {variant}")
    generation = Path.home() / 'generation'
    if generation.exists():
        archive.writestr(zipfile.ZipInfo('fixture-generation'), generation.read_bytes())
    if package.endswith('.cryptoinitialization') or variant == 'release' or (Path.home() / 'unexpected-bundle').exists():
        marker = b'https://10.0.2.2:30443' if ca else b'Bunny Talks'
        if package.endswith('.cryptoqualification'):
            marker = b'Qualification native Argon2id'
            if (Path.home() / 'fail-isolation').exists():
                marker += b'https://10.0.2.2:30443'
        archive.writestr(zipfile.ZipInfo('assets/index.android.bundle'), bytes.fromhex('c61fbc03c103191f') + marker)
    if ca:
        ca_path = Path(ca)
        ca_bytes = ca_path.read_bytes()
        if (Path.home() / 'fail-inspection').exists():
            ca_bytes = b'invalid packaged CA'
        archive.writestr(zipfile.ZipInfo('res/raw/' + ca_path.name), ca_bytes)
`,
  );
  writeFileSync(
    join(tools, 'aapt'),
    `#!/usr/bin/env bash
set -eu
metadata=$(unzip -p "$3" metadata)
package=${'$'}{metadata% *}
variant=${'$'}{metadata##* }
if [[ "$2" == badging ]]; then
  printf "package: name='%s' versionCode='1'\n" "$package"
  echo "native-code: 'x86_64'"
  if [[ "$variant" == debug ]]; then echo application-debuggable; fi
  exit 0
fi
if ! unzip -p "$3" res/raw/${caName} >/dev/null 2>&1; then exit 0; fi
case "$2:${'$'}{4:-}" in
  resources:) 
    echo "spec resource 0x7f020000 $package:xml/bunny_initialization_qualification_network_security:"
    echo "spec resource 0x7f030000 $package:raw/bunny_initialization_qualification_ca:"
    echo "resource 0x7f020000 $package:xml/bunny_initialization_qualification_network_security:"
    echo "resource 0x7f030000 $package:raw/bunny_initialization_qualification_ca:"
    ;;
  xmltree:AndroidManifest.xml)
    echo '    A: android:networkSecurityConfig(0x01010527)=@0x7f020000'
    echo '    A: android:usesCleartextTraffic(0x010104ec)=(type 0x12)0x0'
    echo '    A: android:name(0x01010003)="BunnyApplicationHttpsOrigin" (Raw: "BunnyApplicationHttpsOrigin")'
    if [[ -e "$HOME/wrong-native-origin" ]]; then
      echo '    A: android:value(0x01010024)="https://10.0.2.2:30444"'
    else
      echo '    A: android:value(0x01010024)="https://10.0.2.2:30443" (Raw: "https://10.0.2.2:30443")'
    fi
    if [[ "$package" == *.cryptoinitialization || -e "$HOME/unexpected-marker" ]]; then
      echo '    A: android:name(0x01010003)="EXDevClientEmbeddedBundle" (Raw: "EXDevClientEmbeddedBundle")'
      echo '    A: android:value(0x01010024)=(type 0x12)0xffffffff'
    fi
    ;;
  xmltree:res/xml/*)
    cat <<'POLICY'
E: network-security-config (line=1)
  E: base-config
    A: cleartextTrafficPermitted=(type 0x12)0x0
    E: trust-anchors
      E: certificates
        A: src="system"
  E: domain-config
    A: cleartextTrafficPermitted=(type 0x12)0x0
    E: domain
      A: includeSubdomains=(type 0x12)0x0
      C: "10.0.2.2"
    E: trust-anchors
      E: certificates
        A: src="system"
      E: certificates
        A: src=@0x7f030000
POLICY
    if [[ "$package" == fr.bunnytalks.mobile && ! -e "$HOME/missing-loopback" ]]; then
      cat <<'LOOPBACK'
  E: domain-config
    A: cleartextTrafficPermitted=(type 0x12)0xffffffff
    E: domain
      A: includeSubdomains=(type 0x12)0x0
      C: "127.0.0.1"
LOOPBACK
    fi
    ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o700 },
  );
  for (const [name, isCa] of [
    ['ca', 'TRUE'],
    ['leaf', 'FALSE'],
  ] as const) {
    const result = spawnSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=synthetic',
        '-addext',
        'basicConstraints=critical,CA:' + isCa,
        '-keyout',
        join(fixture, name + '.key'),
        '-out',
        join(fixture, name + '.pem'),
      ],
      { encoding: 'utf8' },
    );
    if (result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
  }
  cert = readFileSync(join(fixture, 'ca.pem'), 'utf8');
  const durable = join(home, '.config/bunny-talks/qualification/tls');
  mkdirSync(durable, { recursive: true, mode: 0o700 });
  writeFileSync(join(durable, 'ca.pem'), cert);
});

afterAll(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
});

function buildEnvironment(): NodeJS.ProcessEnv {
  return {
    HOME: home,
    PATH: join(fixture, 'bin') + ':' + process.env.PATH,
    NODE_ENV: 'development',
    ANDROID_HOME: sdk,
    BUNNY_CRYPTO_QUALIFICATION: 'inherited-profile',
    BUNNY_ANDROID_HTTPS_PROFILE: 'inherited-android-profile',
    EXPO_PUBLIC_BUNNY_API_ORIGIN: 'https://inherited.invalid',
    EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN: 'https://inherited.invalid',
    ENTRY_FILE: 'inherited-entry.ts',
    BUNNY_HTTPS_STANDARD_JSON: '1',
    NODE_OPTIONS: '--bad-inherited-option',
    API_TLS_KEY_FILE: '/tmp/not-an-input',
  };
}

function build(args: string[]) {
  // Reset only the generated project in this disposable checkout.
  rmSync(join(repo, 'apps/mobile/android'), { recursive: true, force: true });
  const dist = join(repo, 'packages/contracts/dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, 'obsolete.js'), 'export {};');
  return spawnSync('bash', [script, repo, ...args], { encoding: 'utf8', env: buildEnvironment() });
}

function candidate(stdout: string) {
  const root = /^Build report: (.*)\/report\.json$/mu.exec(stdout)?.[1];
  if (!root) throw new Error('Missing published Android report path');
  const report = JSON.parse(readFileSync(join(root, 'report.json'), 'utf8'));
  const bytes = readFileSync(join(root, 'app.apk'));
  expect(report.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  expect(root).toBe(join(output, report.profile + '-' + report.sha256));
  return { root, bytes, report };
}

it('refuses a generated project before Expo can replace it', () => {
  const project = join(repo, 'apps/mobile/android');
  mkdirSync(project);
  const marker = join(project, 'existing');
  writeFileSync(marker, 'keep');
  const result = spawnSync('bash', [script, repo, 'standard'], {
    encoding: 'utf8',
    env: buildEnvironment(),
  });
  expect(result.status).toBe(2);
  expect(readFileSync(marker, 'utf8')).toBe('keep');
  expect(existsSync(join(home, 'packages-built'))).toBe(false);
});

it('respects the lock held by Metro or API in the selected checkout', () => {
  const generated = join(repo, 'apps/mobile/android');
  rmSync(generated, { recursive: true, force: true });
  const temporary = join(repo, '.tmp');
  mkdirSync(temporary, { recursive: true, mode: 0o700 });
  const result = spawnSync(
    'flock',
    ['--shared', join(temporary, 'workspace.lock'), 'bash', script, repo, 'standard'],
    { encoding: 'utf8', env: buildEnvironment() },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('checkout is in use');
  expect(existsSync(generated)).toBe(false);
});

it('preserves the development preparation when the wrong checkout is selected', () => {
  const temporary = join(repo, '.tmp');
  mkdirSync(temporary, { recursive: true, mode: 0o700 });
  const ready = join(temporary, 'workspace-ready');
  writeFileSync(ready, 'development outputs');
  try {
    const result = build(['standard']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('without development preparation');
    expect(readFileSync(ready, 'utf8')).toBe('development outputs');
    expect(existsSync(join(home, 'packages-built'))).toBe(false);
  } finally {
    rmSync(ready);
  }
});

it.each(['non-CA', 'certificate and key', 'two certificates'])(
  'refuses a public CA input containing %s',
  (kind) => {
    const invalid =
      kind === 'non-CA'
        ? readFileSync(join(fixture, 'leaf.pem'), 'utf8')
        : kind === 'certificate and key'
          ? cert + readFileSync(join(fixture, 'ca.key'), 'utf8')
          : cert + cert;
    const path = join(fixture, 'input.pem');
    writeFileSync(path, invalid, { mode: 0o600 });
    const result = build(['initialization-https', '--ca', path]);
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('exactly one public CA certificate');
  },
);

it.each([
  ['standard', false],
  ['standard-release', true],
  ['initialization-https', true],
] as const)('publishes the inspected profile %s with its report', (profile, embedded) => {
  const args = profile === 'initialization-https' ? ['--ca', join(fixture, 'ca.pem')] : [];
  const result = build([profile, ...args]);
  expect(result.status, result.stderr).toBe(0);
  const { report } = candidate(result.stdout);
  expect(report).toMatchObject({
    version: profile === 'standard' ? 3 : 2,
    profile,
    signerSha256: 'a'.repeat(64),
  });
  expect(Boolean(report.hermesSha256)).toBe(embedded);
  expect(Boolean(report.caSha256)).toBe(profile !== 'standard-release');
  expect(report.applicationOrigin).toBe(
    profile === 'standard' ? 'https://10.0.2.2:30443' : undefined,
  );
});

it.each([
  ['wrong-native-origin', 'wrong native application origin'],
  ['unexpected-bundle', 'unexpected embedded bundle in a Metro profile'],
  ['unexpected-marker', 'unexpected embedded bundle marker in a Metro profile'],
  ['missing-loopback', 'compiled network trust policy differs'],
])('refuses Standard Debug with %s', (failure, message) => {
  const marker = join(home, failure);
  writeFileSync(marker, '');
  try {
    const result = build(['standard']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(result.stdout).not.toContain('Build report:');
  } finally {
    rmSync(marker);
  }
});

it.each(['standard-release', 'synthetic-release'])(
  'refuses a qualification CA on %s',
  (profile) => {
    const result = build([profile, '--ca', join(fixture, 'ca.pem')]);
    expect(result.status).toBe(2);
    expect(result.stdout).not.toContain('Build report:');
  },
);

it('keeps the existing candidate and publishes nothing partial before the rename', () => {
  const first = build(['standard']);
  expect(first.status, first.stderr).toBe(0);
  const previous = candidate(first.stdout);
  const before = readdirSync(output);
  const marker = join(home, 'interrupt-publication');
  writeFileSync(join(home, 'generation'), 'next synthetic build');
  writeFileSync(marker, '');
  try {
    const interrupted = build(['standard']);
    expect(interrupted.status, interrupted.stderr).toBe(143);
    expect(readdirSync(output)).toEqual(before);
  } finally {
    rmSync(marker);
  }
  const next = build(['standard']);
  expect(next.status, next.stderr).toBe(0);
  const current = candidate(next.stdout);
  expect(current.root).not.toBe(previous.root);
  expect(candidate(first.stdout)).toEqual(previous);

  const repeated = build(['standard']);
  expect(repeated.status, repeated.stderr).toBe(0);
  expect(candidate(repeated.stdout)).toEqual(current);
  expect(readdirSync(output)).toHaveLength(before.length + 1);
});

it.each([
  ['fail-compile', 42, 'simulated Gradle failure'],
  ['fail-inspection', 1, 'packaged CA does not match'],
  ['fail-signature', 1, 'APK signature or signer digest'],
])('publishes nothing on %s', (failure, exitCode, diagnostic) => {
  const before = readdirSync(output);
  const marker = join(home, failure);
  writeFileSync(marker, '');
  try {
    const result = build(['initialization-https', '--ca', join(fixture, 'ca.pem')]);
    expect(result.status, result.stderr).toBe(exitCode);
    expect(result.stderr).toContain(diagnostic);
    expect(readdirSync(output)).toEqual(before);
  } finally {
    rmSync(marker);
  }
});

it.each([
  [
    'one certificate across schemes',
    true,
    [
      `V3.1 Signer: (minSdkVersion=32 (dev release=true), maxSdkVersion=2147483647) certificate SHA-256 digest: ${'a'.repeat(64)}`,
      `V3.0 Signer: (minSdkVersion=24, maxSdkVersion=32) certificate SHA-256 digest: ${'a'.repeat(64)}`,
      `Source Stamp Signer: certificate SHA-256 digest: ${'b'.repeat(64)}`,
    ],
  ],
  [
    'distinct certificates',
    false,
    [
      `V2 Signer #1: certificate SHA-256 digest: ${'a'.repeat(64)}`,
      `V2 Signer #2: certificate SHA-256 digest: ${'b'.repeat(64)}`,
    ],
  ],
  [
    'public key and source stamp only',
    false,
    [
      `V2 Signer: public key SHA-256 digest: ${'a'.repeat(64)}`,
      `Source Stamp Signer: certificate SHA-256 digest: ${'a'.repeat(64)}`,
    ],
  ],
] as const)('handles apksigner output with %s', (_scenario, accepted, lines) => {
  const marker = join(home, 'signer-output');
  writeFileSync(marker, lines.join('\n') + '\n');
  try {
    const result = build(['standard']);
    expect(result.status, result.stderr).toBe(accepted ? 0 : 1);
    if (accepted) expect(candidate(result.stdout).report.signerSha256).toBe('a'.repeat(64));
    else expect(result.stderr).toContain('APK signature or signer digest');
  } finally {
    rmSync(marker);
  }
});

it('publishes the isolated synthetic Release with its R8 evidence', () => {
  const result = build(['synthetic-release']);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain(
    'APK inspected: fr.bunnytalks.mobile.cryptoqualification, release',
  );
  const { root, report } = candidate(result.stdout);
  expect(report).toMatchObject({
    profile: 'synthetic-release',
    package: 'fr.bunnytalks.mobile.cryptoqualification',
    variant: 'release',
    caSha256: null,
    hermesSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
  });
  for (const name of ['configuration', 'mapping']) {
    const bytes = readFileSync(join(root, `${name}.txt`));
    expect(report.r8[`${name}Sha256`]).toBe(createHash('sha256').update(bytes).digest('hex'));
  }
});

it.each([
  ['missing-mapping', 'Missing R8 output: mapping.txt'],
  ['fail-isolation', 'synthetic KDF bundle contains Initialization or registration'],
])('does not publish an invalid synthetic Release (%s)', (flag, error) => {
  const marker = join(home, flag);
  writeFileSync(marker, 'fixture');
  try {
    const result = build(['synthetic-release']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(error);
    expect(result.stdout).not.toContain('Build report:');
  } finally {
    rmSync(marker);
  }
});
