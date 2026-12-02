#!/usr/bin/env bash
set -euo pipefail

aapt=$1 apk=$2 package=$3 variant=$4 work=$5 ca=$6 abi=$7
fail() { echo "APK inspection failed: $1" >&2; exit 1; }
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
if ! signer=$("${aapt%/*}/apksigner" verify --print-certs "$apk" |
  awk '/^Signer #[0-9]+ certificate SHA-256 digest: / { print $NF }') ||
  [[ ! "$signer" =~ ^[0-9a-fA-F]{64}$ ]]; then
  fail 'APK signature or signer digest'
fi
echo "${signer,,}" > "$work/signer.sha256"

if [[ "$variant" == release || -n "$ca" ]]; then
  unzip -p "$apk" assets/index.android.bundle > "$work/hermes" || fail 'missing embedded bundle'
  magic=$(od -An -N8 -tx1 "$work/hermes" | tr -d ' \n')
  [[ "$magic" == c61fbc03c103191f ]] || fail 'bundle is not Hermes bytecode'
  digest=$(sha256sum -- "$work/hermes")
  echo "${digest%% *}" > "$work/hermes.sha256"
  echo "SHA-256 Hermes: ${digest%% *}"
fi

if [[ -z "$ca" ]]; then
  if grep -qiE 'networkSecurityConfig|EXDevClientEmbeddedBundle' "$work/manifest" ||
      grep -qi bunny_initialization "$work/resources" "$work/inventory"; then
    fail 'unexpected qualification configuration'
  fi
  if [[ "$variant" == debug ]] && grep -Fx assets/index.android.bundle "$work/inventory" >/dev/null; then
    fail 'unexpected embedded bundle in a Metro profile'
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
awk '/A: android:name.*="EXDevClientEmbeddedBundle"/ { if (getline && /A: android:value.*=\(type 0x12\)0xffffffff$/) found++ } END { exit found != 1 }' "$work/manifest" ||
  fail 'missing embedded bundle marker'
grep -aF 'https://10.0.2.2:30443' "$work/hermes" >/dev/null || fail 'missing qualification origin'
"$aapt" dump xmltree "$apk" "res/xml/$xml.xml" > "$work/network"
# Compare Android's compiled trust tree, keeping indentation and normalizing aapt's line metadata.
sed -E 's/ \(line=[0-9]+\)$//; s/ \(Raw: "[^"]*"\)$//; s/ \(Raw: [^)]*\)$//' "$work/network" > "$work/network-normalized"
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
      C: "10.0.2.2"
    E: trust-anchors
      E: certificates
        A: src="system"
      E: certificates
        A: src=@$ca_id
EOF_POLICY
cmp -s "$work/network-expected" "$work/network-normalized" || fail 'compiled network trust policy differs'
unzip -p "$apk" "res/raw/$raw.pem" > "$work/apk-ca" || fail 'missing packaged CA'
cmp -s "$ca" "$work/apk-ca" || fail 'packaged CA does not match the supplied public certificate'
fingerprint=$(openssl x509 -in "$work/apk-ca" -noout -fingerprint -sha256)
digest=${fingerprint#*=}
digest=${digest//:/}
[[ "$digest" =~ ^[0-9a-fA-F]{64}$ ]] || fail 'invalid public CA digest'
echo "${digest,,}" > "$work/ca.sha256"
echo "$fingerprint"
echo "APK inspected: $package, $variant, $abi, embedded Hermes, scoped CA."
