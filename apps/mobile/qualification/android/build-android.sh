#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd -P)
script_dir="$repo_root/apps/mobile/qualification/android"
usage() {
  echo 'Usage: pnpm android:build {standard|standard-release|synthetic|synthetic-release|initialization|initialization-https [--argon2-contexts] [--ca /absolute/public-ca.pem]}' >&2
  exit 2
}

profile=${1:-}
[[ $# -ge 1 ]] || usage
shift
selection=$(env -i "PATH=$PATH" node --input-type=commonjs - "$script_dir/profiles.json" "$profile" <<'JS'
const [path, name] = process.argv.slice(2);
const { abi, profiles } = require(path);
if (!Object.hasOwn(profiles, name)) process.exit(2);
const { variant, package: id, crypto, https } = profiles[name];
console.log([variant, id, crypto ?? '', abi, https].join('\n'));
JS
) || usage
mapfile -t fields <<< "$selection"
variant=${fields[0]} package=${fields[1]} crypto=${fields[2]} abi=${fields[3]} https=${fields[4]}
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

# Keep the writable build tree on the private Linux filesystem used for publication.
output_dir="$HOME/.cache/bunny-talks/android"
if [[ "$(realpath -m -- "$output_dir")" != "$output_dir" ||
      "$output_dir" == "$repo_root" || "$output_dir" == "$repo_root"/* ]]; then
  echo 'Android output must be outside the repository in a directory without symbolic links.' >&2
  exit 2
fi
mkdir -p -- "$output_dir"
[[ "$(stat -c '%u:%a' -- "$output_dir")" == "$(id -u):700" ]] ||
  { echo 'Android output directory must belong to the current user with mode 0700.' >&2; exit 2; }
work=$(mktemp -d "$output_dir/.build.XXXXXXXX")
publication=
cleanup() {
  local result=$?
  if [[ "$result" != 0 ]]; then
    printf 'Android build failed (exit %s).\n' "$result" >&2
  fi
  if [[ -n "$publication" ]]; then rm -rf -- "$publication"; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

init_scripts=()
profile_env=(EXPO_NO_GIT_STATUS=1 EXPO_NO_DOTENV=1)
if [[ -n "$crypto" ]]; then
  init_scripts+=(-I ../qualification/crypto/android.init.gradle)
  profile_env+=("BUNNY_CRYPTO_QUALIFICATION=$crypto" "EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=$crypto")
fi
ca=
if [[ -n "$ca_path" ]]; then
  resources="$work/res"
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
  cp -- "$script_dir/initialization-https/res/xml/bunny_initialization_qualification_network_security.xml" "$resources/xml/"
  init_scripts+=(-I ../qualification/android/initialization-https.init.gradle "-PbunnyInitializationHttpsResources=$resources")
  profile_env+=(EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443)
fi

sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Android/Sdk"}}
sdk=$(realpath -e -- "$sdk")
if [[ -n "${ANDROID_HOME:-}" && -n "${ANDROID_SDK_ROOT:-}" ]] &&
    [[ "$(realpath -e -- "$ANDROID_SDK_ROOT")" != "$sdk" ]]; then
  echo 'ANDROID_HOME and ANDROID_SDK_ROOT must refer to the same SDK.' >&2
  exit 2
fi
aapt="$sdk/build-tools/36.0.0/aapt"
[[ -x "$aapt" && -x "${aapt%/*}/apksigner" ]] ||
  { echo 'Android Build Tools 36.0.0 (aapt and apksigner) are required.' >&2; exit 2; }
if [[ "$argon2_contexts" == true && ! -x "${aapt%/*}/dexdump" ]]; then
  echo 'Android Build Tools 36.0.0 (dexdump) are required for Argon2 context instrumentation.' >&2
  exit 2
fi

[[ ! -L "$output_dir/$profile.lock" ]] || exit 2
exec 9>>"$output_dir/$profile.lock"
flock -n 9 || { echo 'A build for this Android profile is already running.' >&2; exit 1; }

clean_env=(env -i "HOME=$HOME" "PATH=${PATH:?}" "LANG=${LANG:-C.UTF-8}" "ANDROID_HOME=$sdk" "ANDROID_SDK_ROOT=$sdk")
for name in USER LOGNAME JAVA_HOME; do
  if [[ -n "${!name:-}" ]]; then clean_env+=("$name=${!name}"); fi
done
printf '[android:build] Preparing a private stage for %s.\n' "$profile" >&2
"${clean_env[@]}" bash "$script_dir/stage-android.sh" "$work/stage"
gradle_tasks=(":app:assemble${variant^}")
test_apk=
if [[ "$argon2_contexts" == true ]]; then
  test_assets="$work/argon2-context-assets"
  mkdir -- "$test_assets"
  cp -- "$work/stage/packages/crypto/backup/tests/fixtures/password-derivation-v1.json" "$test_assets/"
  init_scripts+=(-I ../qualification/android/argon2-contexts.init.gradle "-PbunnyArgon2ContextAssets=$test_assets")
  gradle_tasks+=(:app:assembleDebugAndroidTest)
  test_apk="$work/stage/apps/mobile/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk"
fi
cd "$work/stage/apps/mobile"
printf '[android:build] Running Expo prebuild.\n' >&2
"${clean_env[@]}" "${profile_env[@]}" node ./node_modules/expo/bin/cli prebuild --platform android --no-install \
  2>&1 | tee "$work/build.log" >&2
cd android
printf '[android:build] Compiling %s (%s) with %s Gradle workers.\n' "$variant" "$abi" "$workers" >&2
"${clean_env[@]}" "${profile_env[@]}" ./gradlew --no-daemon "--max-workers=$workers" --console=plain --info \
  "${init_scripts[@]}" "-PreactNativeArchitectures=$abi" "${gradle_tasks[@]}" \
  2>&1 | tee -a "$work/build.log" >&2

apk="$PWD/app/build/outputs/apk/$variant/app-$variant.apk"
printf '[android:build] Inspecting the APK.\n' >&2
"${clean_env[@]}" bash "$script_dir/inspect-android.sh" "$aapt" "$apk" "$package" "$variant" "$work" "$ca" "$abi" "$test_apk" > "$work/inspection"
if [[ -n "$ca" ]] && ! grep -E -- 'Command: .*export:embed .*--dev false([[:space:]]|$)' "$work/build.log" >/dev/null; then
  echo 'Gradle output does not confirm an embedded JS export with --dev false.' >&2
  exit 1
fi
if [[ "$argon2_contexts" == true ]]; then
  publication=$(mktemp -d "$output_dir/.argon2-contexts.XXXXXXXX")
  cp -- "$apk" "$publication/app.apk"
  cp -- "$test_apk" "$publication/test.apk"
  cp -- "$work/inspection" "$work/"{signer,hermes,ca}.sha256 "$publication/"
  (cd "$publication" && sha256sum app.apk test.apk > SHA256SUMS)
  pair="$output_dir/${publication##*/.}"
  mv -T -- "$publication" "$pair"
  publication=
  cat "$pair/inspection" "$pair/SHA256SUMS"
  echo "APK pair: $pair"
  exit 0
fi
# The report is the commit point. Prepare the inactive slot without touching the
# one named by the previous report. The legacy APK path is a separate hard link.
printf '[android:build] Publishing the inspected APK.\n' >&2
report="$output_dir/$profile.apk.json"
publication=$(mktemp -d "$output_dir/.$profile.XXXXXXXX")
[[ ! -L "$report" ]] || { echo 'Build report is a symlink.' >&2; exit 1; }
cp -- "$apk" "$publication/apk"
digest=$(sha256sum < "$publication/apk")
digest=${digest%% *}
slot=$("${clean_env[@]}" node --input-type=commonjs - \
  "$report" "$publication/report" "$profile" "$package" "$variant" "$abi" "$digest" "$work" <<'JS'
const fs = require('node:fs');
const [report, pending, profile, id, variant, abi, sha256, work] = process.argv.slice(2);
const first = profile + '.a.apk';
const second = profile + '.b.apk';
let apk = first;
if (fs.existsSync(report)) {
  const previous = JSON.parse(fs.readFileSync(report, 'utf8'));
  if (previous.version !== 1 || previous.profile !== profile ||
      (previous.apk !== first && previous.apk !== second)) {
    throw new Error('Unrecognized previous Android build report');
  }
  apk = previous.apk === first ? second : first;
}
const inspection = (name) => {
  const path = work + '/' + name + '.sha256';
  return fs.existsSync(path) ? fs.readFileSync(path, 'utf8').trim() : null;
};
fs.writeFileSync(pending, JSON.stringify({
  version: 1, profile, package: id, variant, abi, apk, sha256,
  hermesSha256: inspection('hermes'),
  caSha256: inspection('ca'),
  signerSha256: inspection('signer'),
}, null, 2) + '\n');
console.log(apk);
JS
)
ln -- "$publication/apk" "$publication/legacy"
mv -fT -- "$publication/apk" "$output_dir/$slot"
mv -fT -- "$publication/report" "$report"
mv -fT -- "$publication/legacy" "$output_dir/$profile.apk"
cat "$work/inspection"
echo "SHA-256 APK: $digest"
echo "APK: $output_dir/$profile.apk"
echo "Build report: $report"
