import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const qualification = new URL('../../../qualification/android/', import.meta.url);
const caName = 'bunny_initialization_qualification_ca.pem';
let fixture: string;
let unrelatedStage: string;
let script: string;
let sdk: string;
let home: string;
let cert: string;

beforeAll(() => {
  fixture = mkdtempSync('/tmp/bunny-android-build-test.');
  unrelatedStage = mkdtempSync('/tmp/bunny-android-build.');
  writeFileSync(join(unrelatedStage, 'sentinel'), 'keep');
  home = join(fixture, 'home');
  sdk = join(fixture, 'sdk');
  const repo = join(fixture, 'repo');
  const android = join(repo, 'apps/mobile/qualification/android');
  cpSync(qualification, android, { recursive: true });
  script = join(android, 'build-android.sh');
  const tools = join(sdk, 'build-tools/36.0.0');
  mkdirSync(tools, { recursive: true });
  mkdirSync(home);
  mkdirSync(join(fixture, 'bin'));
  mkdirSync(join(repo, 'scripts'));
  writeFileSync(
    join(repo, 'scripts/dev-workspace.mjs'),
    `
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
export async function openDevelopmentWorkspace(root) {
  let state = 0;
  return {
    async prepare(target) {
      if (target !== 'metro') throw new Error('Expected the mobile workspace plan');
      if (process.env.TEST_PREPARE_FAIL) throw new Error('Simulated stale workspace');
      writeFileSync(root + '/packages/example/dist.js', 'prepared output');
      state = 1;
    },
    verify() {
      if (state !== 1 && state !== 3) throw new Error('Unexpected verification order');
      state++;
    },
    async run(name, [file, ...args], env) {
      if (state !== 2) throw new Error('Copy started without verifying outputs');
      execFileSync(file, args, { env, stdio: 'inherit' });
      state = 3;
    },
    async close() {
      if (state === 3) throw new Error('Copy completed without verifying outputs');
    },
  };
}
`,
  );
  writeFileSync(
    join(fixture, 'bin/mv'),
    `#!/usr/bin/env bash
if [[ -f "$HOME/interrupt-publication" && "${'$'}{!#}" == *.apk.json ]]; then
  kill -TERM "$PPID"
  exit 1
fi
if [[ -f "$HOME/interrupt-legacy" && "${'$'}{!#}" == */standard.apk ]]; then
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
[[ ! -e "$HOME/fail-signature" ]]
echo 'Signer #1 certificate SHA-256 digest: ${'a'.repeat(64)}'
`,
    { mode: 0o700 },
  );
  for (const file of [
    'package.json',
    'pnpm-workspace.yaml',
    'pnpm-lock.yaml',
    'patches/required.patch',
    'tsconfig.base.json',
    'tsconfig.bundler.json',
    'tsconfig.node.json',
    'packages/example/package.json',
    'node_modules/.pnpm/lock.yaml',
    'node_modules/.pnpm/example/android/build.gradle',
    'apps/mobile/qualification/crypto/android.init.gradle',
    'apps/mobile/modules/application-https/ios/ApplicationHttpsModule.swift',
    'apps/mobile/ios/Pods/generated',
    'apps/mobile/android/app/generated',
    'apps/mobile/.env.local',
  ]) {
    const path = join(repo, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.endsWith('lock.yaml') ? 'same-lock' : 'fixture');
  }
  symlinkSync('.pnpm/example', join(repo, 'node_modules/example'));
  writeFileSync(join(fixture, 'bin/findmnt'), '#!/bin/sh\necho "${TEST_FS:-ext4}"\n', {
    mode: 0o700,
  });
  writeFileSync(
    join(fixture, 'bin/df'),
    '#!/bin/sh\nprintf "disk 1000000 1 %s 1%% /\n" "${TEST_FREE_KIB:-999999}"\n',
    { mode: 0o700 },
  );
  const expo = join(repo, 'apps/mobile/node_modules/expo/bin');
  mkdirSync(expo, { recursive: true });
  writeFileSync(
    join(expo, 'cli'),
    `const fs = require('node:fs');
fs.writeFileSync(process.env.HOME + '/stage-path', require('node:path').resolve('../..'));
if (process.argv.slice(2).join(' ') !== 'prebuild --platform android --no-install' ||
    process.env.EXPO_NO_DOTENV !== '1' || process.env.NODE_OPTIONS || process.env.API_TLS_KEY_FILE ||
    process.env.BUNNY_HTTPS_STANDARD_JSON) process.exit(2);
if (fs.existsSync(process.env.HOME + '/fail-expo')) {
  console.error('simulated Expo failure');
  process.exit(41);
}
console.log('simulated Expo output');
function prebuild() {
  fs.mkdirSync('android');
  fs.copyFileSync('qualification/android/gradlew', 'android/gradlew');
}
if (fs.existsSync(process.env.HOME + '/live-output')) {
  const gate = setInterval(() => {
    if (!fs.existsSync(process.env.HOME + '/continue-expo')) return;
    clearInterval(gate);
    prebuild();
  }, 20);
} else prebuild();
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
echo 'simulated Gradle output' >&2
if [[ -f "$HOME/live-output" ]]; then
  while [[ ! -f "$HOME/continue-gradle" ]]; do sleep 0.02; done
fi

profile=${'$'}{BUNNY_CRYPTO_QUALIFICATION:-}
package=fr.bunnytalks.mobile
case "$profile" in
  synthetic) package+=.cryptoqualification ;;
  initialization) package+=.cryptoinitialization ;;
  '') ;;
  *) exit 2 ;;
esac
[[ "$profile" == "${'$'}{EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION:-}" ]]
[[ -z "$profile" || "$*" == *'-I ../qualification/crypto/android.init.gradle'* ]]
ca=''
variant=debug
[[ "${'$'}{!#}" != :app:assembleRelease ]] || variant=release
if [[ -n "${'$'}{EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN:-}" ]]; then
  [[ "$profile" == initialization && "$variant" == debug ]]
  [[ "$EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN" == https://10.0.2.2:30443 ]]
  [[ "$*" == *'-I ../qualification/android/initialization-https.init.gradle'* ]]
  for arg in "$@"; do
    if [[ "$arg" == -PbunnyInitializationHttpsResources=* ]]; then resources=${'$'}{arg#*=}; fi
  done
  ca="$resources/raw/${caName}"
  xml="$resources/xml/bunny_initialization_qualification_network_security.xml"
  cmp "$xml" ../qualification/android/initialization-https/res/xml/bunny_initialization_qualification_network_security.xml
  [[ "$(stat -c '%a' "$resources" "$ca" "$xml" | paste -sd ' ')" == '700 600 600' ]]
  echo 'Command: node expo export:embed --dev false --minify false'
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
    archive.writestr('metadata', f"{package} {variant}")
    generation = Path.home() / 'generation'
    if generation.exists():
        archive.writestr('fixture-generation', generation.read_bytes())
    if ca or variant == 'release':
        archive.writestr('assets/index.android.bundle', bytes.fromhex('c61fbc03c103191f') + b'https://10.0.2.2:30443')
    if ca:
        ca_path = Path(ca)
        ca_bytes = ca_path.read_bytes()
        if (Path.home() / 'fail-inspection').exists():
            ca_bytes = b'invalid packaged CA'
        archive.writestr('res/raw/' + ca_path.name, ca_bytes)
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
    echo '    A: android:name(0x01010003)="EXDevClientEmbeddedBundle" (Raw: "EXDevClientEmbeddedBundle")'
    echo '    A: android:value(0x01010024)=(type 0x12)0xffffffff'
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
});

afterAll(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
  if (unrelatedStage) rmSync(unrelatedStage, { recursive: true, force: true });
});

function buildEnvironment(): NodeJS.ProcessEnv {
  return {
    HOME: home,
    PATH: join(fixture, 'bin') + ':' + process.env.PATH,
    NODE_ENV: 'development',
    ANDROID_HOME: sdk,
    BUNNY_CRYPTO_QUALIFICATION: 'inherited-profile',
    BUNNY_HTTPS_STANDARD_JSON: '1',
    NODE_OPTIONS: '--bad-inherited-option',
    API_TLS_KEY_FILE: '/tmp/not-an-input',
  };
}

function build(args: string[]) {
  return spawnSync('bash', [script, ...args], { encoding: 'utf8', env: buildEnvironment() });
}

function apk(profile: string) {
  return join(home, '.cache/bunny-talks/android', profile + '.apk');
}

function readReport(profile: string) {
  return JSON.parse(readFileSync(apk(profile) + '.json', 'utf8'));
}

function expectOnlyOwnedStageCleaned() {
  const stage = readFileSync(join(home, 'stage-path'), 'utf8');
  const work = dirname(stage);
  expect(work).toMatch(/\/\.build\.[^/]+$/u);
  expect(dirname(work)).toBe(dirname(apk('standard')));
  expect(existsSync(work)).toBe(false);
  expect(readFileSync(join(unrelatedStage, 'sentinel'), 'utf8')).toBe('keep');
}

describe('Android private staging', () => {
  it('returns a private standalone stage and cleans failed copies', () => {
    const repo = join(fixture, 'repo');
    const stages = dirname(apk('standard'));
    const dependency = 'node_modules/.pnpm/example/android/build.gradle';
    const stage = (args: string[] = [], overrides: Record<string, string> = {}) =>
      spawnSync('bash', [join(dirname(script), 'stage-android.sh'), ...args], {
        encoding: 'utf8',
        env: { ...buildEnvironment(), ...overrides },
      });

    const autonomous = stage();
    expect(autonomous.status, autonomous.stderr).toBe(0);
    const path = autonomous.stdout.trim();
    expect(dirname(path)).toBe(stages);
    expect(statSync(path).mode & 0o777).toBe(0o700);
    expect(readFileSync(join(path, 'packages/example/dist.js'), 'utf8')).toBe('prepared output');
    for (const excluded of ['ios', 'android', '.env.local']) {
      expect(existsSync(join(path, 'apps/mobile', excluded))).toBe(false);
    }
    expect(
      existsSync(
        join(path, 'apps/mobile/modules/application-https/ios/ApplicationHttpsModule.swift'),
      ),
    ).toBe(true);
    writeFileSync(join(path, 'node_modules/example/android/build.gradle'), 'private change');
    expect(readFileSync(join(repo, dependency), 'utf8')).toBe('fixture');
    const customRoot = join(fixture, 'stage-location');
    mkdirSync(customRoot, { mode: 0o700 });
    const custom = stage([], { TMPDIR: customRoot });
    expect(custom.status, custom.stderr).toBe(0);
    expect(dirname(custom.stdout.trim())).toBe(customRoot);

    const before = readdirSync(stages);
    expect(stage([], { TEST_FS: 'tmpfs' }).stderr).toContain('requires a Linux disk filesystem');
    expect(stage([], { TEST_FREE_KIB: '1' }).stderr).toContain(
      'Insufficient or unverified free disk space',
    );
    expect(stage([], { TEST_PREPARE_FAIL: '1' }).stderr).toContain('Simulated stale workspace');
    expect(stage([join(unrelatedStage, 'stage')]).stderr).toContain('Invalid Android staging path');
    expect(readdirSync(stages)).toEqual(before);
    expect(readFileSync(join(unrelatedStage, 'sentinel'), 'utf8')).toBe('keep');
  });
});

describe('Android profile packaging', () => {
  it.each(
    [
      [],
      ['unknown'],
      ['standard', '--ca', '/tmp/ca.pem'],
      ['initialization-https', '/tmp/ca.pem'],
    ].map((args) => ({ args })),
  )('rejects invalid arguments $args before staging', ({ args }) => {
    const result = build(args);
    expect(result.status, result.stderr).toBe(2);
    expect(existsSync(join(home, 'stage-path'))).toBe(false);
  });

  it.each(['non-CA', 'certificate and key', 'two certificates'])(
    'refuses %s before staging',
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
      expect(existsSync(join(home, 'stage-path'))).toBe(false);
    },
  );

  it.each([
    'standard',
    'standard-release',
    'synthetic',
    'synthetic-release',
    'initialization',
    'initialization-https',
  ])('publishes the inspected APK and matching report for %s', (profile) => {
    const defaultCa = join(home, '.config/bunny-talks/qualification/tls');
    mkdirSync(defaultCa, { recursive: true, mode: 0o700 });
    writeFileSync(join(defaultCa, 'ca.pem'), cert.replaceAll('\n', '\r\n'), { mode: 0o600 });
    const result = build([profile]);
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(statSync(apk(profile)).mode & 0o777).toBe(0o600);
    expect(statSync(join(apk(profile), '..')).mode & 0o777).toBe(0o700);
    expect(result.stdout).toContain('SHA-256 APK:');
    expect(result.stdout).toContain(apk(profile));
    const report = readReport(profile);
    const candidate = join(apk(profile), '..', report.apk);
    expect(statSync(candidate).ino).toBe(statSync(apk(profile)).ino);
    expect(statSync(apk(profile) + '.json').mode & 0o777).toBe(0o600);
    expect(report).toMatchObject({
      version: 1,
      profile,
      sha256: createHash('sha256').update(readFileSync(candidate)).digest('hex'),
      signerSha256: 'a'.repeat(64),
    });
    if (profile === 'initialization-https') expect(report.caSha256).toMatch(/^[a-f0-9]{64}$/u);
    else expect(report.caSha256).toBeNull();
    if (['standard-release', 'synthetic-release', 'initialization-https'].includes(profile))
      expect(report.hermesSha256).toMatch(/^[a-f0-9]{64}$/u);
    else expect(report.hermesSha256).toBeNull();
    expectOnlyOwnedStageCleaned();
  });

  it('streams Expo and Gradle output while each command is still running', async () => {
    const marker = join(home, 'live-output');
    writeFileSync(marker, '');
    const child = spawn('bash', [script, 'standard'], {
      env: buildEnvironment(),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const closed = once(child, 'close');
    const expoGate = join(home, 'continue-expo');
    const gradleGate = join(home, 'continue-gradle');
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      writeFileSync(expoGate, '');
      writeFileSync(gradleGate, '');
    }, 3000);
    const lines: string[] = [];
    try {
      for await (const line of createInterface({ input: child.stderr })) {
        lines.push(line);
        if (line === 'simulated Expo output') {
          const competing = build(['standard']);
          expect(competing.status).toBe(1);
          expect(competing.stderr).toContain('already running');
          writeFileSync(expoGate, '');
        }
        if (line === 'simulated Gradle output') writeFileSync(gradleGate, '');
      }
      expect(await closed, lines.join('\n')).toEqual([0, null]);
      expect(timedOut, lines.join('\n')).toBe(false);
      expect(lines).toContain('[android:build] Inspecting the APK.');
      expect(lines).toContain('[android:build] Publishing the inspected APK.');
    } finally {
      clearTimeout(timeout);
      rmSync(marker);
      rmSync(expoGate, { force: true });
      rmSync(gradleGate, { force: true });
    }
  });

  it('keeps the previous reported candidate when interrupted before committing the next slot', () => {
    const profile = 'standard';
    const target = apk(profile);
    const previous = readReport(profile);
    const previousBytes = readFileSync(target);
    const marker = join(home, 'interrupt-publication');
    writeFileSync(join(home, 'generation'), 'next synthetic build');
    writeFileSync(marker, '');
    try {
      const result = build([profile]);
      expect(result.status, result.stderr).toBe(143);
      expect(readReport(profile)).toEqual(previous);
      expect(readFileSync(join(target, '..', previous.apk))).toEqual(previousBytes);
      expect(readFileSync(target)).toEqual(previousBytes);
      expectOnlyOwnedStageCleaned();
    } finally {
      rmSync(marker);
    }
    const result = build([profile]);
    expect(result.status, result.stderr).toBe(0);
    const current = readReport(profile);
    expect(current.apk).not.toBe(previous.apk);
    expect(current.sha256).not.toBe(previous.sha256);
    expect(readFileSync(join(target, '..', previous.apk))).toEqual(previousBytes);
  });

  it('keeps the committed report usable if stopped before the legacy path is refreshed', () => {
    const profile = 'standard';
    const target = apk(profile);
    const previous = readReport(profile);
    const previousBytes = readFileSync(target);
    const reusedSlot = previous.apk === 'standard.a.apk' ? 'standard.b.apk' : 'standard.a.apk';
    const olderBytes = readFileSync(join(target, '..', reusedSlot));
    const marker = join(home, 'interrupt-legacy');
    writeFileSync(join(home, 'generation'), 'another synthetic build');
    writeFileSync(marker, '');
    try {
      const result = build([profile]);
      expect(result.status, result.stderr).toBe(143);
      const current = readReport(profile);
      const currentBytes = readFileSync(join(target, '..', current.apk));
      expect(current.apk).toBe(reusedSlot);
      expect(current.sha256).not.toBe(previous.sha256);
      expect(current.sha256).not.toBe(createHash('sha256').update(olderBytes).digest('hex'));
      expect(current.sha256).toBe(createHash('sha256').update(currentBytes).digest('hex'));
      expect(readFileSync(target)).toEqual(previousBytes);
      expectOnlyOwnedStageCleaned();
    } finally {
      rmSync(marker);
    }
  });

  it.each([
    ['fail-expo', 41, 'simulated Expo failure'],
    ['fail-compile', 42, 'simulated Gradle failure'],
    ['fail-inspection', 1, 'packaged CA does not match'],
    ['fail-signature', 1, 'APK signature or signer digest'],
  ])('keeps the previous APK on %s and cleans its stage', (failure, exitCode, diagnostic) => {
    const target = apk('initialization-https');
    const previous = readFileSync(target);
    const previousReport = readFileSync(target + '.json');
    const marker = join(home, failure);
    writeFileSync(marker, '');
    const result = build(['initialization-https', '--ca', join(fixture, 'ca.pem')]);
    rmSync(marker);
    expect(result.status, result.stderr).toBe(exitCode);
    expect(result.stderr).toContain(diagnostic);
    expect(result.stderr).not.toContain('Publishing the inspected APK.');
    expect(readFileSync(target)).toEqual(previous);
    expect(readFileSync(target + '.json')).toEqual(previousReport);
    expectOnlyOwnedStageCleaned();
  });
});
