#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd -P)
script_dir="$repo_root/apps/mobile/qualification/android"
usage() {
  echo 'Usage: pnpm android:build {standard|standard-release|synthetic|initialization|initialization-https [--ca /absolute/public-ca.pem]}' >&2
  exit 2
}

profile=${1:-}
[[ $# -ge 1 ]] || usage
shift
variant=debug
package=fr.bunnytalks.mobile
crypto=
case "$profile" in
  standard) ;;
  standard-release) variant=release ;;
  synthetic) crypto=synthetic; package+=.cryptoqualification ;;
  initialization|initialization-https) crypto=initialization; package+=.cryptoinitialization ;;
  *) usage ;;
esac
ca_path=
if [[ "$profile" == initialization-https ]]; then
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
[[ "$workers" =~ ^[1-9][0-9]?$ ]] || { echo 'BUNNY_ANDROID_WORKERS must be an integer from 1 to 99.' >&2; exit 2; }

work=$(mktemp -d /tmp/bunny-android-build.XXXXXXXX)
pending=
cleanup() {
  local result=$?
  if [[ "$result" != 0 ]]; then
    printf 'Android build failed (exit %s).\n' "$result" >&2
  fi
  if [[ -n "$pending" ]]; then rm -f -- "$pending"; fi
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
[[ -x "$aapt" ]] || { echo 'Android Build Tools 36.0.0 (aapt) are required.' >&2; exit 2; }

# Resolve the private output location before staging. Reject links and existing shared directories.
output_dir="$HOME/.cache/bunny-talks/android"
if [[ "$(realpath -m -- "$output_dir")" != "$output_dir" || "$output_dir" == "$repo_root"/* ]]; then
  echo 'Android output must be outside the repository in a directory without symbolic links.' >&2
  exit 2
fi
mkdir -p -- "$output_dir"
[[ "$(stat -c '%u:%a' -- "$output_dir")" == "$(id -u):700" ]] ||
  { echo 'Android output directory must belong to the current user with mode 0700.' >&2; exit 2; }
[[ ! -L "$output_dir/$profile.lock" ]] || exit 2
exec 9>>"$output_dir/$profile.lock"
flock -n 9 || { echo 'A build for this Android profile is already running.' >&2; exit 1; }

clean_env=(env -i "HOME=$HOME" "PATH=${PATH:?}" "LANG=${LANG:-C.UTF-8}" "ANDROID_HOME=$sdk" "ANDROID_SDK_ROOT=$sdk")
for name in USER LOGNAME JAVA_HOME; do
  if [[ -n "${!name:-}" ]]; then clean_env+=("$name=${!name}"); fi
done
printf '[android:build] Preparing a private stage for %s.\n' "$profile" >&2
"${clean_env[@]}" bash "$script_dir/stage-android.sh" "$work/stage"
cd "$work/stage/apps/mobile"
printf '[android:build] Running Expo prebuild.\n' >&2
"${clean_env[@]}" "${profile_env[@]}" node ./node_modules/expo/bin/cli prebuild --platform android --no-install \
  2>&1 | tee "$work/build.log" >&2
cd android
printf '[android:build] Compiling %s (x86_64) with %s Gradle workers.\n' "$variant" "$workers" >&2
"${clean_env[@]}" "${profile_env[@]}" ./gradlew --no-daemon "--max-workers=$workers" --console=plain --info \
  "${init_scripts[@]}" -PreactNativeArchitectures=x86_64 ":app:assemble${variant^}" \
  2>&1 | tee -a "$work/build.log" >&2

apk="$PWD/app/build/outputs/apk/$variant/app-$variant.apk"
printf '[android:build] Inspecting the APK.\n' >&2
"${clean_env[@]}" bash "$script_dir/inspect-android.sh" "$aapt" "$apk" "$package" "$variant" "$work" "$ca" > "$work/inspection"
if [[ -n "$ca" ]] && ! grep -E -- 'Command: .*export:embed .*--dev false([[:space:]]|$)' "$work/build.log" >/dev/null; then
  echo 'Gradle output does not confirm an embedded JS export with --dev false.' >&2
  exit 1
fi
digest=$(sha256sum -- "$apk")
# Publish with a rename on the cache filesystem. Interrupted builds keep the previous APK.
printf '[android:build] Publishing the inspected APK.\n' >&2
pending=$(mktemp "$output_dir/.$profile.XXXXXXXX")
cp -- "$apk" "$pending"
mv -fT -- "$pending" "$output_dir/$profile.apk"
cat "$work/inspection"
echo "SHA-256 APK: ${digest%% *}"
echo "APK: $output_dir/$profile.apk"
