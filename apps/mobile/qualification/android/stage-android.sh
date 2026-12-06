#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd -P)
if ! cmp -s "$repo_root/pnpm-lock.yaml" "$repo_root/node_modules/.pnpm/lock.yaml"; then
  echo 'The Android stage requires a pnpm install matching the workspace lockfile and native patch.' >&2
  exit 1
fi
stage_root="$HOME/.cache/bunny-talks/android"
if [[ $# == 0 && -n ${TMPDIR:-} ]]; then stage_root=$(realpath -e -- "$TMPDIR"); fi
if [[ "$(realpath -m -- "$stage_root")" != "$stage_root" ||
      "$stage_root" == "$repo_root" || "$stage_root" == "$repo_root"/* ]]; then
  echo 'Android staging requires a private directory outside the repository.' >&2
  exit 2
fi
if [[ $# == 0 ]]; then mkdir -p -- "$stage_root"; fi
[[ "$(stat -c '%u:%a' -- "$stage_root")" == "$(id -u):700" ]] ||
  { echo 'Android staging directory must belong to the current user with mode 0700.' >&2; exit 2; }
case $(findmnt -no FSTYPE --target "$stage_root") in
  ''|tmpfs|ramfs|9p|drvfs)
    echo 'Android staging requires a Linux disk filesystem, outside tmpfs and Windows mounts.' >&2
    exit 2
    ;;
esac

if [[ $# == 0 ]]; then
  stage=$(mktemp -d "$stage_root/bunny-android-stage.XXXXXXXX")
elif [[ $# == 1 && "$1" == */stage ]]; then
  work=${1%/stage}
  if [[ "${work%/*}" != "$stage_root" || "${work##*/}" != .build.???????? ||
        ! -d "$work" || -L "$work" ||
        "$(stat -c '%u:%a' -- "$work")" != "$(id -u):700" ]]; then
    echo 'Invalid Android staging path.' >&2
    exit 2
  fi
  stage=$1
  mkdir -- "$stage"
else
  echo 'Invalid Android staging path.' >&2
  exit 2
fi
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Preserve pnpm's relative links and Metro's workspace root. Gradle and codegen can
# write inside native dependencies, so the installed files must be private copies.
exclusions=(
  --exclude='./apps/mobile/android'
  --exclude='./apps/mobile/ios'
  --exclude='./apps/mobile/.expo'
  --exclude='./apps/mobile/coverage'
  --exclude='*.apk' --exclude='*.ipa' --exclude='*.key' --exclude='*.pem'
  --exclude='*.p12' --exclude='*.pfx' --exclude='*.pkcs12' --exclude='*.pk8' --exclude='*.jks' --exclude='*.keystore'
  --exclude='*/.env*' --exclude='*/.git'
  --exclude='./apps/mobile/.npmrc'
  --exclude='*/android/build' --exclude='*/android/.cxx'
  --exclude='*/android/.gradle' --exclude='*/android/.kotlin'
  --exclude='*gradle-plugin/.gradle' --exclude='*gradle-plugin/.kotlin'
  --exclude='*gradle-plugin/build' --exclude='*gradle-plugin/*/build'
)
inputs=(./package.json ./pnpm-workspace.yaml ./pnpm-lock.yaml ./patches
  ./tsconfig.base.json ./tsconfig.bundler.json ./tsconfig.node.json
  ./packages ./node_modules ./apps/mobile)
cd "$repo_root"
# Size the staging copy from filesystem metadata, before writing any dependency.
required_kib=$(du -skc "${exclusions[@]}" -- "${inputs[@]}" | awk 'END { print $1 }')
available_kib=$(df -Pk -- "$stage" | awk 'END { print $4 }')
if [[ ! "$required_kib" =~ ^[0-9]+$ || ! "$available_kib" =~ ^[0-9]+$ ]] ||
   (( available_kib <= required_kib )); then
  echo 'Insufficient or unverified free disk space for the Android staging copy.' >&2
  exit 2
fi
tar "${exclusions[@]}" -cf - "${inputs[@]}" | tar -C "$stage" -xf -

trap - EXIT
if [[ $# == 0 ]]; then printf '%s\n' "$stage"; fi
