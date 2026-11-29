import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const qualification = new URL('../qualification/android/', import.meta.url);
const caName = 'bunny_initialization_qualification_ca.pem';
let fixture: string;
let script: string;
let cert: string;

function openssl(args: string[]): string {
  const result = spawnSync('openssl', args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
  return result.stdout;
}

beforeAll(() => {
  fixture = mkdtempSync('/tmp/bunny-android-build-test.');
  const android = join(fixture, 'repo/apps/mobile/qualification/android');
  cpSync(qualification, android, { recursive: true });
  script = join(android, 'build-initialization-debug.sh');
  const stage = join(fixture, 'stage');
  const mobile = join(stage, 'apps/mobile');
  const expo = join(mobile, 'node_modules/expo/bin');
  mkdirSync(expo, { recursive: true });
  writeFileSync(
    join(android, 'stage-android.sh'),
    `touch ${fixture}/stage-touched
printf "%s\\n" ${stage}
`,
  );
  writeFileSync(
    join(expo, 'cli'),
    `const fs = require('node:fs');
      if (process.argv.slice(2).join(' ') !== 'prebuild --platform android --no-install' ||
          process.env.BUNNY_CRYPTO_QUALIFICATION !== 'initialization') process.exit(2);
      fs.mkdirSync('android');
      fs.copyFileSync(${JSON.stringify(join(android, 'gradlew'))}, 'android/gradlew');
    `,
  );
  cpSync(join(fixture, 'repo/apps/mobile/qualification'), join(mobile, 'qualification'), {
    recursive: true,
  });
  // A stand-in for Gradle inspects the actual invocation and staged inputs.
  writeFileSync(
    join(android, 'gradlew'),
    `#!/usr/bin/env bash
set -euo pipefail
[[ "${'$'}PWD" == */apps/mobile/android ]]
test -f ../qualification/crypto/android.init.gradle
test -f ../qualification/android/initialization-https.init.gradle
[[ "$2 $3 $4 $5 $7 $8" == '-I ../qualification/crypto/android.init.gradle -I ../qualification/android/initialization-https.init.gradle -PreactNativeArchitectures=x86_64 :app:assembleDebug' ]]
resources=${'$'}{6#-PbunnyInitializationHttpsResources=}
ca="$resources/raw/${caName}"
xml="$resources/xml/bunny_initialization_qualification_network_security.xml"
cmp "$xml" ../qualification/android/initialization-https/res/xml/bunny_initialization_qualification_network_security.xml
test ! -e ../qualification/android/res/xml/bunny_initialization_qualification_network_security.xml
[[ "$(stat -c '%a' "$resources" "$ca" "$xml" | paste -sd ' ')" == '700 600 600' ]]
mkdir -p app/build/{outputs/apk/debug,intermediates/merged_manifests/debug/processDebugManifest}
cp "$ca" app/build/outputs/apk/debug/app-debug.apk
cp ../qualification/android/initialization-https-AndroidManifest.xml app/build/intermediates/merged_manifests/debug/processDebugManifest/AndroidManifest.xml
`,
    { mode: 0o700 },
  );
  mkdirSync(join(mobile, 'qualification/crypto'));
  writeFileSync(join(mobile, 'qualification/crypto/android.init.gradle'), '');
  for (const [pkg, version] of [
    ['expo', '57.0.25'],
    ['react-native', '0.86.3'],
  ] as const) {
    const folder = join(mobile, 'node_modules', pkg);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ version }));
  }
  for (const [name, isCa] of [
    ['ca', 'TRUE'],
    ['leaf', 'FALSE'],
  ]) {
    openssl([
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
    ]);
  }
  cert = readFileSync(join(fixture, 'ca.pem'), 'utf8');
});

afterAll(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true });
});

function build(contents: string) {
  const input = join(fixture, 'input.pem');
  writeFileSync(input, contents, { mode: 0o600 });
  return spawnSync('bash', [script, input], { encoding: 'utf8' });
}

describe('Android initialization HTTPS packaging', () => {
  it.each(['non-CA', 'certificate and key', 'two certificates'])(
    'refuses %s before staging',
    (kind) => {
      const invalid =
        kind === 'non-CA'
          ? readFileSync(join(fixture, 'leaf.pem'), 'utf8')
          : kind === 'certificate and key'
            ? cert + readFileSync(join(fixture, 'ca.key'), 'utf8')
            : cert + cert;
      const result = build(invalid);
      expect(result.status, result.stderr).toBe(2);
      expect(result.stderr).toContain('exactly one public CA certificate');
      expect(existsSync(join(fixture, 'stage-touched'))).toBe(false);
    },
  );

  it('stages exactly the normalized public CA and XML for the Debug build', () => {
    const result = build(cert.replaceAll('\n', '\r\n'));
    const output = /^Debug APK: (.*)\/app-debug.apk$/m.exec(result.stdout)?.[1];
    try {
      expect(result.status, result.stderr || result.stdout).toBe(0);
      if (!output) throw new Error('Missing build output');
      expect(statSync(output).mode & 0o777).toBe(0o700);
      const stagedCa = join(output, 'app-debug.apk');
      expect(statSync(stagedCa).mode & 0o777).toBe(0o600);
      const fingerprint = openssl(['x509', '-in', stagedCa, '-noout', '-fingerprint', '-sha256']);
      expect(readFileSync(stagedCa, 'utf8')).toBe(cert);
      expect(readFileSync(join(output, 'ca-fingerprint.txt'), 'utf8')).toBe(fingerprint);
    } finally {
      if (output) rmSync(output, { recursive: true, force: true });
    }
  });
});
