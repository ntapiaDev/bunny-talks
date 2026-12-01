#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd -P)
if [[ $# == 0 ]]; then
  stage=$(mktemp -d "${TMPDIR:-/tmp}/bunny-android-stage.XXXXXXXX")
elif [[ $# == 1 && "$1" == /tmp/bunny-android-build.????????/stage ]]; then
  stage=$1
  mkdir -- "$stage"
else
  echo 'Invalid Android staging path.' >&2
  exit 2
fi
trap 'rm -rf -- "$stage"' EXIT

# Preserve pnpm's relative links and Metro's workspace root. Gradle and codegen can
# write inside native dependencies, so the installed files must be private copies.
tar -C "$repo_root" \
  --exclude='./apps/mobile/android' \
  --exclude='./apps/mobile/.expo' \
  --exclude='./apps/mobile/coverage' \
  --exclude='*.apk' --exclude='*.ipa' --exclude='*.key' --exclude='*.pem' \
  --exclude='*.p12' --exclude='*.pfx' --exclude='*.pkcs12' --exclude='*.pk8' --exclude='*.jks' --exclude='*.keystore' \
  --exclude='*/.env*' --exclude='*/.git' \
  --exclude='./apps/mobile/.npmrc' \
  --exclude='*/android/build' --exclude='*/android/.cxx' \
  --exclude='*/android/.gradle' --exclude='*/android/.kotlin' \
  --exclude='*gradle-plugin/.gradle' --exclude='*gradle-plugin/.kotlin' \
  --exclude='*gradle-plugin/build' --exclude='*gradle-plugin/*/build' \
  -cf - ./package.json ./pnpm-workspace.yaml ./pnpm-lock.yaml \
  ./tsconfig.base.json ./tsconfig.bundler.json ./tsconfig.node.json \
  ./packages ./node_modules ./apps/mobile | tar -C "$stage" -xf -

trap - EXIT
if [[ $# == 0 ]]; then printf '%s\n' "$stage"; fi
