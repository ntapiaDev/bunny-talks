#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd -P)
script_dir="$repo_root/apps/mobile/qualification/android"
usage() {
  echo 'Usage: pnpm android:build /absolute/build-checkout {standard [--ca /absolute/public-ca.pem]|standard-release|synthetic-release|initialization-https [--argon2-contexts] [--ca /absolute/public-ca.pem]}' >&2
  exit 2
}

[[ $# -ge 2 && "$1" == /* && "$(realpath -e -- "$1")" == "$repo_root" ]] || usage
profile=$2
shift 2
selection=$(env -i "PATH=$PATH" node --input-type=commonjs - "$script_dir/profiles.json" "$profile" <<'JS'
const [path, name] = process.argv.slice(2);
const { abi, profiles, qualificationOrigin } = require(path);
if (!Object.hasOwn(profiles, name)) process.exit(2);
const { variant, package: id, https, embeddedBundle } = profiles[name];
const initialization = name === 'initialization-https';
if (https !== (name === 'standard' || initialization) ||
    variant !== (https ? 'debug' : 'release') || embeddedBundle !== (variant === 'release' || initialization) ||
    !/^https:\/\/(?:[0-9]{1,3}\.){3}[0-9]{1,3}:[1-9][0-9]*$/.test(qualificationOrigin)) process.exit(2);
console.log([variant, id, abi, https, embeddedBundle, qualificationOrigin].join('\n'));
JS
) || usage
mapfile -t fields <<< "$selection"
variant=${fields[0]} package=${fields[1]} abi=${fields[2]} https=${fields[3]}
embedded=${fields[4]} origin=${fields[5]}
argon2_contexts=false
if [[ "$profile" == initialization-https && "${1:-}" == --argon2-contexts ]]; then
  argon2_contexts=true
  shift
fi
ca_path=
if [[ "$https" == true ]]; then
  if [[ $# == 0 ]]; then
    ca_path="${HOME:?}/.config/bunny-talks/qualification/tls/ca.pem"
    ca_dir=${ca_path%/*}
    if [[ ! -d "$ca_dir" || "$(realpath -e -- "$ca_dir")" != "$ca_dir" ||
          "$(stat -c '%u:%a' -- "$ca_dir")" != "$(id -u):700" ]]; then
      echo 'Initialize durable TLS in a private directory or provide --ca /absolute/public-ca.pem.' >&2
      exit 2
    fi
  elif [[ $# == 2 && "$1" == --ca ]]; then
    ca_path=$2
  else
    usage
  fi
  if [[ "$ca_path" != /* || ! -f "$ca_path" || -L "$ca_path" ]]; then
    echo 'Provide an existing, non-symlink public CA PEM by absolute path, or initialize durable TLS.' >&2
    exit 2
  fi
  ca_path=$(realpath -e -- "$ca_path")
  if [[ "$ca_path" == "$repo_root"/* ]]; then
    echo 'The qualification CA must remain outside the repository.' >&2
    exit 2
  fi
else
  [[ $# == 0 ]] || usage
fi
workers=${BUNNY_ANDROID_WORKERS:-2}
if [[ "$argon2_contexts" == true ]]; then workers=1; fi
[[ "$workers" =~ ^[1-9][0-9]?$ ]] || { echo 'BUNNY_ANDROID_WORKERS must be an integer from 1 to 99.' >&2; exit 2; }

cd "$repo_root"
# Share the checkout lock with preparation and Metro for the lifetime of the build.
mkdir -p .tmp
[[ -d .tmp && -O .tmp && ! -L .tmp && $(stat -c '%a' .tmp) == 700 ]] ||
  { echo 'Workspace needs an owned, private .tmp directory.' >&2; exit 1; }
[[ ! -L .tmp/workspace.lock && ( ! -e .tmp/workspace.lock || -f .tmp/workspace.lock ) ]] || exit 2
exec 9<>.tmp/workspace.lock
flock -n 9 || { echo 'This Android build checkout is in use.' >&2; exit 1; }
if [[ -e .tmp/workspace-ready || -L .tmp/workspace-ready || -e apps/mobile/android || -L apps/mobile/android ]]; then
  echo 'Use a dedicated build checkout without development preparation or an existing apps/mobile/android project.' >&2
  exit 2
fi
for path in node_modules/.pnpm apps/mobile/node_modules; do
  [[ -d "$path" && "$(realpath -e -- "$path")" == "$repo_root/$path" ]] ||
    { echo 'Install private pnpm dependencies in the dedicated checkout first.' >&2; exit 2; }
done
cmp -s pnpm-lock.yaml node_modules/.pnpm/lock.yaml ||
  { echo 'Install dependencies with the frozen lockfile first.' >&2; exit 2; }

output_dir="$HOME/.cache/bunny-talks/android"
if [[ "$(realpath -m -- "$output_dir")" != "$output_dir" || "$output_dir" == "$repo_root" || "$output_dir" == "$repo_root"/* ]]; then
  echo 'Android output must be outside the checkout in a directory without symbolic links.' >&2
  exit 2
fi
mkdir -p -- "$output_dir"
for path in "$repo_root" "$output_dir"; do
  case $(findmnt -no FSTYPE --target "$path") in
    ''|tmpfs|ramfs|9p|drvfs)
      echo 'Android compilation and publication require Linux disk filesystems.' >&2
      exit 2
      ;;
  esac
done
[[ "$(stat -c '%u:%a' -- "$output_dir")" == "$(id -u):700" ]] ||
  { echo 'Android output directory must belong to the current user with mode 0700.' >&2; exit 2; }
work=$(mktemp -d "$output_dir/.build.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

init_scripts=()
profile_env=(EXPO_NO_GIT_STATUS=1 EXPO_NO_DOTENV=1)
if [[ "$profile" == synthetic-release ]]; then
  profile_env+=(BUNNY_CRYPTO_QUALIFICATION=synthetic EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=synthetic
    ENTRY_FILE=qualification/android/synthetic-entry.tsx)
fi
ca=
if [[ -n "$ca_path" ]]; then
  generated="$work/https"
  resources="$generated/res"
  ca="$resources/raw/bunny_initialization_qualification_ca.pem"
  mkdir -p "$resources/raw" "$resources/xml"
  # Accept only one certificate: OpenSSL alone can ignore trailing PEM blocks or DER bytes.
  if ! awk '
    BEGIN { state = 0 }
    { sub(/\r$/, "") }
    /^-----BEGIN CERTIFICATE-----$/ && state == 0 { state = 1; next }
    /^-----END CERTIFICATE-----$/ && state == 1 { state = 2; next }
    state == 1 && /^[A-Za-z0-9+\/=]+$/ { print; next }
    /^[[:blank:]]*$/ && state != 1 { next }
    { exit 1 }
    END { if (state != 2) exit 1 }
  ' "$ca_path" | base64 --decode > "$work/input.der" ||
    ! openssl x509 -inform DER -in "$work/input.der" -out "$ca" 2>/dev/null ||
    ! openssl x509 -in "$ca" -outform DER | cmp -s "$work/input.der" - ||
    ! openssl x509 -in "$ca" -noout -ext basicConstraints | grep -E '^[[:space:]]+CA:TRUE(,|$)' >/dev/null ||
    ! openssl verify -check_ss_sig -CAfile "$ca" "$ca" >/dev/null 2>&1; then
    echo 'Provide exactly one public CA certificate in PEM format, valid and self-signed.' >&2
    exit 2
  fi
  authority=${origin#https://}
  network=bunny_initialization_qualification_network_security
  sed "s/@QUALIFICATION_HOST@/${authority%:*}/" \
    "$script_dir/initialization-https/res/xml/$network.xml" > "$resources/xml/$network.xml"
  profile_env+=("BUNNY_ANDROID_HTTPS_PROFILE=$profile")
  if [[ "$profile" == standard ]]; then
    # Keep Metro on the device loopback, including Android versions before API 37.
    sed -i '/<\/network-security-config>/i\  <domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">127.0.0.1</domain></domain-config>' \
      "$resources/xml/$network.xml"
    profile_env+=("EXPO_PUBLIC_BUNNY_API_ORIGIN=$origin")
  else
    profile_env+=(BUNNY_CRYPTO_QUALIFICATION=initialization EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization
      "EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=$origin")
  fi
  {
    cat <<EOF_MANIFEST
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
EOF_MANIFEST
    if [[ "$profile" == standard ]]; then
      echo '  <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />'
    fi
    cat <<EOF_MANIFEST
  <application android:usesCleartextTraffic="false" android:networkSecurityConfig="@xml/$network">
    <meta-data android:name="BunnyApplicationHttpsOrigin" android:value="$origin" />
EOF_MANIFEST
    if [[ "$embedded" == true ]]; then
      echo '    <meta-data android:name="EXDevClientEmbeddedBundle" android:value="true" />'
    fi
    printf '  </application>\n</manifest>\n'
  } > "$generated/AndroidManifest.xml"
  init_scripts+=(-I ../qualification/android/qualification-https.init.gradle "-PbunnyQualificationHttpsResources=$generated")
fi

sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Android/Sdk"}}
sdk=$(realpath -e -- "$sdk")
if [[ -n "${ANDROID_HOME:-}" && -n "${ANDROID_SDK_ROOT:-}" ]] &&
    [[ "$(realpath -e -- "$ANDROID_SDK_ROOT")" != "$sdk" ]]; then
  echo 'ANDROID_HOME and ANDROID_SDK_ROOT must refer to the same SDK.' >&2
  exit 2
fi
aapt="$sdk/build-tools/37.0.0/aapt"
[[ -x "$aapt" && -x "${aapt%/*}/apksigner" ]] ||
  { echo 'Android Build Tools 37.0.0 (aapt and apksigner) are required.' >&2; exit 2; }
[[ -s "$sdk/platforms/android-37.0/android.jar" ]] ||
  { echo 'Install Android SDK Platform 37.0 (platforms;android-37.0).' >&2; exit 2; }
if [[ "$argon2_contexts" == true && ! -x "${aapt%/*}/dexdump" ]]; then
  echo 'Android Build Tools 37.0.0 (dexdump) are required for Argon2 context instrumentation.' >&2
  exit 2
fi

clean_env=(env -i "HOME=$HOME" "PATH=${PATH:?}" "LANG=${LANG:-C.UTF-8}" "ANDROID_HOME=$sdk" "ANDROID_SDK_ROOT=$sdk")
for name in USER LOGNAME JAVA_HOME; do
  if [[ -n "${!name:-}" ]]; then clean_env+=("$name=${!name}"); fi
done
mobile_packages=(pnpm --fail-if-no-match --filter '@bunny-talks/mobile^...')
"${clean_env[@]}" "${mobile_packages[@]}" exec rm -rf -- dist <&9 >&2
"${clean_env[@]}" "${mobile_packages[@]}" --workspace-concurrency=1 --if-present build <&9 >&2

gradle_tasks=(":app:assemble${variant^}")
test_apk=
if [[ "$argon2_contexts" == true ]]; then
  test_assets="$work/argon2-context-assets"
  mkdir -- "$test_assets"
  cp -- "packages/crypto/backup/tests/fixtures/password-derivation-v1.json" "$test_assets/"
  init_scripts+=(-I ../qualification/android/argon2-contexts.init.gradle "-PbunnyArgon2ContextAssets=$test_assets")
  gradle_tasks+=(:app:assembleDebugAndroidTest)
  test_apk="$repo_root/apps/mobile/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk"
fi
cd apps/mobile
printf '[android:build] Running Expo prebuild.\n' >&2
"${clean_env[@]}" "${profile_env[@]}" node ./node_modules/expo/bin/cli prebuild --platform android --no-install >&2
cd android
printf '[android:build] Compiling %s (%s) with %s Gradle workers.\n' "$variant" "$abi" "$workers" >&2
"${clean_env[@]}" "${profile_env[@]}" ./gradlew --no-daemon "--max-workers=$workers" --console=plain \
  "${init_scripts[@]}" "-PreactNativeArchitectures=$abi" "${gradle_tasks[@]}" >&2

apk="$PWD/app/build/outputs/apk/$variant/app-$variant.apk"
printf '[android:build] Inspecting the APK.\n' >&2
"${clean_env[@]}" bash "$script_dir/inspect-android.sh" "$aapt" "$apk" "$package" "$variant" "$work" "$ca" "$abi" "$test_apk" "$profile" "$embedded" "$origin"

# Publish the inspected bytes and their report in one rename on the output filesystem.
digest=$(sha256sum < "$apk")
digest=${digest%% *}
name="$profile-$digest"
pending="$work/candidate"
mkdir -- "$pending"
if [[ "$profile" == synthetic-release ]]; then
  for evidence in configuration.txt mapping.txt; do
    source="app/build/outputs/mapping/release/$evidence"
    [[ -s "$source" ]] || { echo "Missing R8 output: $evidence" >&2; exit 1; }
    cp -- "$source" "$pending/$evidence"
  done
fi
test_digest=
if [[ -n "$test_apk" ]]; then
  test_digest=$(sha256sum < "$test_apk")
  test_digest=${test_digest%% *}
  name="$name-$test_digest"
  mv -- "$test_apk" "$pending/test.apk"
fi
mv -- "$apk" "$pending/app.apk"
"${clean_env[@]}" node --input-type=commonjs - \
  "$pending/report.json" "$profile" "$package" "$variant" "$abi" "$digest" "$test_digest" "$work" "$origin" <<'JS'
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { dirname, join } = require('node:path');
const [report, profile, id, variant, abi, sha256, testSha256, work, origin] = process.argv.slice(2);
const inspection = (name) => {
  const path = work + '/' + name + '.sha256';
  return fs.existsSync(path) ? fs.readFileSync(path, 'utf8').trim() : null;
};
const r8Digest = (name) => createHash('sha256')
  .update(fs.readFileSync(join(dirname(report), name)))
  .digest('hex');
fs.writeFileSync(report, JSON.stringify({
  version: profile === 'standard' ? 3 : 2, profile, package: id, variant, abi, sha256,
  signerSha256: inspection('signer'),
  hermesSha256: inspection('hermes'),
  caSha256: inspection('ca'),
  ...(profile === 'standard' && { applicationOrigin: origin }),
  ...(profile === 'synthetic-release' && {
    r8: {
      configurationSha256: r8Digest('configuration.txt'),
      mappingSha256: r8Digest('mapping.txt'),
    },
  }),
  ...(testSha256 && { testSha256 }),
}, null, 2) + '\n');
JS
candidate="$output_dir/$name"
sync "$pending"/* "$pending"
mv --update=none -T -- "$pending" "$candidate"
if [[ -d "$pending" ]]; then
  for file in "$pending"/*; do
    [[ ! -L "$candidate" ]] && cmp -s "$file" "$candidate/${file##*/}" ||
      { echo 'An existing Android candidate differs from the inspected publication.' >&2; exit 1; }
  done
fi
sync "$output_dir"
echo "SHA-256 APK: $digest"
echo "APK: $candidate/app.apk"
echo "Build report: $candidate/report.json"
