#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd -P)
script_dir="$repo_root/apps/mobile/qualification/android"
ca_path=${1:?Usage: build-initialization-debug.sh /absolute/path/to/public-ca.pem}
if [[ "$ca_path" != /* || ! -f "$ca_path" || -L "$ca_path" ]]; then
  echo 'Provide an existing, non-symlink public CA PEM by absolute path.' >&2
  exit 2
fi
ca_real=$(realpath -e -- "$ca_path")
if [[ "$ca_real" == "$repo_root"/* ]]; then
  echo 'The qualification CA must remain outside the repository.' >&2
  exit 2
fi
case "$ca_real" in /tmp/*) ;; *) echo 'The existing public CA must be under /tmp.' >&2; exit 2 ;; esac

run_dir=$(mktemp -d /tmp/bunny-talks-3c2c.XXXXXXXX)
stage=
trap '[[ -z "$stage" ]] || rm -rf -- "$stage"; rm -rf -- "$run_dir/work"; rmdir "$run_dir" 2>/dev/null || true' EXIT
resources="$run_dir/work/res"
ca="$resources/raw/bunny_initialization_qualification_ca.pem"
mkdir -p "$resources/raw" "$resources/xml"

# Parse exactly one CERTIFICATE envelope, with no other PEM block or payload.
# Compare its decoded bytes to the parsed DER to reject ignored trailing bytes.
awk '
  BEGIN { state = 0 }
  { sub(/\r$/, "") }
  /^-----BEGIN CERTIFICATE-----$/ && state == 0 { state = 1; next }
  /^-----END CERTIFICATE-----$/ && state == 1 { state = 2; next }
  state == 1 && /^[A-Za-z0-9+\/=]+$/ { print; next }
  /^[[:blank:]]*$/ && state != 1 { next }
  { exit 1 }
  END { if (state != 2) exit 1 }
' "$ca_real" | base64 --decode > "$run_dir/work/input.der" &&
  openssl x509 -inform DER -in "$run_dir/work/input.der" -out "$ca" &&
  openssl x509 -in "$ca" -outform DER | cmp -s "$run_dir/work/input.der" - &&
  openssl x509 -in "$ca" -noout -ext basicConstraints | grep -Eq '^[[:space:]]+CA:TRUE(,|$)' || {
  echo 'Provide exactly one public CA certificate in PEM format.' >&2
  exit 2
}
cp -- "$script_dir/initialization-https/res/xml/bunny_initialization_qualification_network_security.xml" \
  "$resources/xml/"
openssl x509 -in "$ca" -noout -fingerprint -sha256 > "$run_dir/ca-fingerprint.txt"

stage=$(bash "$script_dir/stage-android.sh")
project="$stage/apps/mobile"

clean_env=(env -i "HOME=${HOME:?}" "PATH=${PATH:?}" "LANG=${LANG:-C.UTF-8}")
for name in USER LOGNAME JAVA_HOME ANDROID_HOME ANDROID_SDK_ROOT; do
  if [[ -n "${!name:-}" ]]; then clean_env+=("$name=${!name}"); fi
done
profile_env=(
  BUNNY_CRYPTO_QUALIFICATION=initialization
  EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization
  EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443
  EXPO_NO_GIT_STATUS=1
  EXPO_NO_DOTENV=1
)

cd "$project"
"${clean_env[@]}" "${profile_env[@]}" node ./node_modules/expo/bin/cli prebuild --platform android --no-install
cd "$project/android"
"${clean_env[@]}" "${profile_env[@]}" ./gradlew --info \
  -I ../qualification/crypto/android.init.gradle \
  -I ../qualification/android/initialization-https.init.gradle \
  -PbunnyInitializationHttpsResources="$resources" \
  -PreactNativeArchitectures=x86_64 :app:assembleDebug \
  2>&1 | tee "$run_dir/gradle.log"
apk="$project/android/app/build/outputs/apk/debug/app-debug.apk"
manifest="$project/android/app/build/intermediates/merged_manifests/debug/processDebugManifest/AndroidManifest.xml"
test -s "$apk"
test -s "$manifest"
cp -- "$apk" "$run_dir/app-debug.apk"
cp -- "$manifest" "$run_dir/merged-AndroidManifest.xml"
{
  "${clean_env[@]}" node --version
  "${clean_env[@]}" node -p "require('expo/package.json').version"
  "${clean_env[@]}" node -p "require('react-native/package.json').version"
} > "$run_dir/build-metadata.txt"
(cd "$run_dir" && sha256sum app-debug.apk) > "$run_dir/SHA256SUMS"
echo "Debug APK: $run_dir/app-debug.apk"
echo "Merged manifest: $run_dir/merged-AndroidManifest.xml"
echo "Checksums and versions: $run_dir/SHA256SUMS and $run_dir/build-metadata.txt"
echo "Gradle log: $run_dir/gradle.log"
echo "Public CA fingerprint: $run_dir/ca-fingerprint.txt"
