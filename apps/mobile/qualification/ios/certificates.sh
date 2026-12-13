#!/usr/bin/env bash
set -euo pipefail
umask 077
# Require a new directory; never overwrite existing private keys.
fixture_dir="${1:?Provide a new certificate directory outside the repository}"
case "$fixture_dir" in /tmp/*|/private/tmp/*) ;; *) echo "Use a new directory under /tmp" >&2; exit 1 ;; esac
fixture_name=${fixture_dir##*/}
case "$fixture_name" in ''|.|..) echo "Use a new directory under /tmp" >&2; exit 1 ;; esac
temp_root=$(cd /tmp && pwd -P)
fixture_parent=$(cd "${fixture_dir%/*}" && pwd -P)
case "$fixture_parent/" in "$temp_root/"*) ;; *) echo "Use a new directory under /tmp" >&2; exit 1 ;; esac
mkdir "$fixture_parent/$fixture_name"
cd "$fixture_parent/$fixture_name"
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -keyout ca.key -out ca.pem -subj '/CN=Bunny fixture ca' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj '/CN=fixture' 2>/dev/null
printf 'subjectAltName=IP:10.0.2.2,IP:127.0.0.1,DNS:localhost\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' > server.ext
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 7 -out server.pem -extfile server.ext 2>/dev/null
openssl verify -CAfile ca.pem -verify_ip 10.0.2.2 server.pem
