#!/usr/bin/env bash
set -euo pipefail

aapt=$1 apk=$2 package=$3 variant=$4 work=$5 ca=$6 abi=$7 test_apk=$8 profile=$9
embedded=${10} origin=${11}
fail() { echo "APK inspection failed: $1" >&2; exit 1; }
signer_digest() {
  "${aapt%/*}/apksigner" verify --print-certs "$1" |
    awk 'match($0, /^V([12]|3\.[01]|3\.2 Hybrid (Classical|PQC)) Signer( #[0-9]+)?:( \(minSdkVersion=[0-9]+( \(dev release=true\))?, maxSdkVersion=[0-9]+\))? certificate SHA-256 digest: /) {
      print tolower(substr($0, RLENGTH + 1))
    }' | LC_ALL=C sort -u
}
[[ -s "$apk" ]] || fail 'missing APK'
"$aapt" dump badging "$apk" > "$work/badging"
"$aapt" dump xmltree "$apk" AndroidManifest.xml > "$work/manifest"
"$aapt" dump resources "$apk" > "$work/resources"
unzip -Z1 "$apk" > "$work/inventory"
grep -F "package: name='$package' " "$work/badging" >/dev/null || fail 'application identity'
grep -Fx "native-code: '$abi'" "$work/badging" >/dev/null || fail 'native ABI'
if [[ "$variant" == debug ]]; then
  grep -Fx 'application-debuggable' "$work/badging" >/dev/null || fail 'Debug flag'
elif grep -Fx 'application-debuggable' "$work/badging" >/dev/null; then
  fail 'Release is debuggable'
fi
if grep -Ei '\.(key|p12|pfx|pkcs12|jks|keystore|pk8)$' "$work/inventory" >/dev/null ||
    grep -qi bunny_https_qualification "$work/resources" "$work/inventory"; then
  fail 'unexpected private-key filename or historical fixture resource'
fi
if ! signer=$(signer_digest "$apk") || [[ ! "$signer" =~ ^[0-9a-f]{64}$ ]]; then
  fail 'APK signature or signer digest'
fi
echo "${signer,,}" > "$work/signer.sha256"

if [[ "$embedded" == true ]]; then
  unzip -p "$apk" assets/index.android.bundle > "$work/hermes" || fail 'missing embedded bundle'
  magic=$(od -An -N8 -tx1 "$work/hermes" | tr -d ' \n')
  [[ "$magic" == c61fbc03c103191f ]] || fail 'bundle is not Hermes bytecode'
  digest=$(sha256sum -- "$work/hermes")
  echo "${digest%% *}" > "$work/hermes.sha256"
  echo "SHA-256 Hermes: ${digest%% *}"
elif grep -Fx assets/index.android.bundle "$work/inventory" >/dev/null; then
  fail 'unexpected embedded bundle in a Metro profile'
fi

if [[ -z "$ca" ]]; then
  if grep -qiE 'networkSecurityConfig|EXDevClientEmbeddedBundle|BunnyApplicationHttpsOrigin' "$work/manifest" ||
      grep -qi bunny_initialization "$work/resources" "$work/inventory"; then
    fail 'unexpected qualification configuration'
  fi
  if [[ "$profile" == synthetic-release ]]; then
    [[ "$variant" == release && -s "$work/hermes" ]] || fail 'missing synthetic Release bundle'
    grep -aFq 'Qualification native Argon2id' "$work/hermes" || fail 'missing synthetic KDF entry'
    if grep -aFq "$origin" "$work/hermes" || grep -aEq '/v1/(vault/bootstrap|auth/registration)' "$work/hermes"; then
      fail 'synthetic KDF bundle contains Initialization or registration'
    fi
  elif [[ -s "$work/hermes" ]] && grep -aFq 'Qualification native Argon2id' "$work/hermes"; then
    fail 'unexpected qualification KDF entry'
  fi
  echo "APK inspected: $package, $variant, $abi."
  exit 0
fi

xml=bunny_initialization_qualification_network_security
raw=bunny_initialization_qualification_ca
resource_id() {
  local type=$1 name=$2
  awk -v resource="$package:$type/$name:" '$1 == "spec" && $2 == "resource" && $4 == resource { print $3 }' "$work/resources"
}
xml_id=$(resource_id xml "$xml")
ca_id=$(resource_id raw "$raw")
[[ "$xml_id" =~ ^0x[0-9a-f]{8}$ && "$ca_id" =~ ^0x[0-9a-f]{8}$ ]] || fail 'missing qualification resources'
awk -v xml="$xml_id" -v ca="$ca_id" '
  $1 == "resource" && $2 == xml { xmlEntries++ }
  $1 == "resource" && $2 == ca { caEntries++ }
  END { exit !(xmlEntries == 1 && caEntries == 1) }
' "$work/resources" || fail 'unexpected qualification resource variants'
grep -E "A: android:networkSecurityConfig\(0x[0-9a-f]+\)=@$xml_id$" "$work/manifest" >/dev/null || fail 'wrong network configuration reference'
grep -E 'A: android:usesCleartextTraffic\(0x[0-9a-f]+\)=\(type 0x12\)0x0$' "$work/manifest" >/dev/null || fail 'manifest cleartext policy'
awk -v origin="$origin" '
  /A: android:name.*="BunnyApplicationHttpsOrigin"/ {
    count++
    if (getline && /A: android:value\(0x[0-9a-f]+\)=/ && index($0, "=\"" origin "\"")) exact++
  }
  END { exit !(count == 1 && exact == 1) }
' "$work/manifest" || fail 'wrong native application origin'
if [[ "$embedded" == true ]]; then
  awk '/A: android:name.*="EXDevClientEmbeddedBundle"/ { if (getline && /A: android:value.*=\(type 0x12\)0xffffffff$/) found++ } END { exit found != 1 }' "$work/manifest" ||
    fail 'missing embedded bundle marker'
  grep -aFq "$origin" "$work/hermes" || fail 'missing qualification origin in Hermes'
elif grep -Fq EXDevClientEmbeddedBundle "$work/manifest"; then
  fail 'unexpected embedded bundle marker in a Metro profile'
fi
"$aapt" dump xmltree "$apk" "res/xml/$xml.xml" > "$work/network"
# Compare Android's compiled trust tree, keeping indentation and normalizing aapt's line metadata.
sed -E 's/ \(line=[0-9]+\)$//; s/ \(Raw: "[^"]*"\)$//; s/ \(Raw: [^)]*\)$//' "$work/network" > "$work/network-normalized"
authority=${origin#https://}
cat > "$work/network-expected" <<EOF_POLICY
E: network-security-config
  E: base-config
    A: cleartextTrafficPermitted=(type 0x12)0x0
    E: trust-anchors
      E: certificates
        A: src="system"
  E: domain-config
    A: cleartextTrafficPermitted=(type 0x12)0x0
    E: domain
      A: includeSubdomains=(type 0x12)0x0
      C: "${authority%:*}"
    E: trust-anchors
      E: certificates
        A: src="system"
      E: certificates
        A: src=@$ca_id
EOF_POLICY
if [[ "$profile" == standard ]]; then
  cat >> "$work/network-expected" <<'EOF_LOOPBACK'
  E: domain-config
    A: cleartextTrafficPermitted=(type 0x12)0xffffffff
    E: domain
      A: includeSubdomains=(type 0x12)0x0
      C: "127.0.0.1"
EOF_LOOPBACK
fi
cmp -s "$work/network-expected" "$work/network-normalized" || fail 'compiled network trust policy differs'
unzip -p "$apk" "res/raw/$raw.pem" > "$work/apk-ca" || fail 'missing packaged CA'
cmp -s "$ca" "$work/apk-ca" || fail 'packaged CA does not match the supplied public certificate'
fingerprint=$(openssl x509 -in "$work/apk-ca" -noout -fingerprint -sha256)
digest=${fingerprint#*=}
digest=${digest//:/}
[[ "$digest" =~ ^[0-9a-fA-F]{64}$ ]] || fail 'invalid public CA digest'
echo "${digest,,}" > "$work/ca.sha256"
echo "$fingerprint"
echo "APK inspected: $package, $variant, $abi, embedded Hermes: $embedded, scoped CA."

if [[ -n "$test_apk" ]]; then
  test_class='Lfr/bunnytalks/qualification/Argon2ContextsTest;'
  runner='androidx.test.runner.AndroidJUnitRunner'
  vector='assets/password-derivation-v1.json'
  [[ -s "$test_apk" ]] || fail 'missing instrumentation APK'
  if ! test_signer=$(signer_digest "$test_apk") || [[ "$test_signer" != "$signer" ]]; then
    fail 'instrumentation signer'
  fi
  "$aapt" dump badging "$test_apk" > "$work/test-badging"
  "$aapt" dump xmltree "$test_apk" AndroidManifest.xml > "$work/test-manifest"
  grep -F "package: name='$package.test' " "$work/test-badging" >/dev/null || fail 'test APK identity'
  awk -v runner="$runner" -v target="$package" '
    /E: / { inInstrumentation = /E: instrumentation /; count += inInstrumentation }
    inInstrumentation && /A: android:name\(/ && index($0, "=\"" runner "\"") { runners++ }
    inInstrumentation && /A: android:targetPackage\(/ && index($0, "=\"" target "\"") { targets++ }
    END { exit !(count == 1 && runners == 1 && targets == 1) }
  ' "$work/test-manifest" || fail 'instrumentation runner or target'
  if grep -Eq 'E: instrumentation |A: android:targetProcesses' "$work/manifest" ||
      grep -Fq 'A: android:targetProcesses' "$work/test-manifest" ||
      grep -Fxq "$vector" "$work/inventory"; then
    fail 'instrumentation escaped its test package or process'
  fi
  unzip -Z1 "$test_apk" > "$work/test-inventory"
  if grep -Eq '^lib/|^assets/index\.android\.bundle$' "$work/test-inventory"; then
    fail 'application native libraries or bundle packaged in instrumentation APK'
  fi
  unzip -p "$test_apk" "$vector" > "$work/test-vector"
  cmp -s "$work/test-vector" "$work/argon2-context-assets/password-derivation-v1.json" || fail 'packaged test vector'

  dex_classes() {
    local archive=$1 dex
    unzip -Z1 "$archive" | awk '/^classes([0-9]+)?\.dex$/' > "$work/dex-list"
    [[ -s "$work/dex-list" ]] || fail 'missing DEX files'
    while IFS= read -r dex; do
      unzip -p "$archive" "$dex" > "$work/inspect.dex"
      "${aapt%/*}/dexdump" "$work/inspect.dex" | awk -F "'" '/Class descriptor[[:space:]]*:/ { print $2 }'
    done < "$work/dex-list"
  }
  dex_classes "$apk" > "$work/app-classes"
  dex_classes "$test_apk" > "$work/test-classes"
  if grep -Eq '^L(fr/bunnytalks/qualification/Argon2ContextsTest|androidx/test/|org/junit/)' "$work/app-classes" ||
      grep -Eq '^L(expo/modules/(argon2|kotlin)/|com/facebook/react/runtime/ReactHostImpl)' "$work/test-classes"; then
    fail 'test or application classes packaged in the wrong APK'
  fi
  grep -Fxq "$test_class" "$work/test-classes" || fail 'missing qualification class'
  grep -Fxq 'Landroidx/test/runner/AndroidJUnitRunner;' "$work/test-classes" || fail 'missing test runner class'
  grep -Fxq 'Lexpo/modules/argon2/ExpoArgon2Module;' "$work/app-classes" || fail 'missing Argon2 module'
  echo "Instrumentation APK inspected: $package.test -> $package, matching signer and isolated DEX."
fi
