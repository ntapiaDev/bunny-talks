#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 ]]; then
  echo 'Usage: build-initialization-debug.sh /absolute/path/to/public-ca.pem' >&2
  exit 2
fi
exec bash "$(dirname "${BASH_SOURCE[0]}")/build-android.sh" initialization-https --ca "$1"
