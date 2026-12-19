#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
mode=${1:-}
[[ $# != 0 ]] && shift
local_env=(env -i "HOME=$HOME" "PATH=$PATH" "LANG=${LANG:-C.UTF-8}")
clean_env=("${local_env[@]}" CI=true EXPO_NO_DOTENV=1 EXPO_OFFLINE=1 EXPO_NO_GIT_STATUS=1)
api=(pnpm --filter @bunny-talks/api)

# Keep the same inode while this checkout is in use. Readers and writers hold
# the descriptor for their entire command, including after a signal.
(umask 077; mkdir -p .tmp)
[[ -d .tmp && -O .tmp && ! -L .tmp && $(stat -c '%a' .tmp) == 700 ]] ||
  { echo 'Workspace needs an owned, private .tmp directory.' >&2; exit 1; }
[[ ! -L .tmp/workspace.lock && ( ! -e .tmp/workspace.lock || -f .tmp/workspace.lock ) ]] || exit 1
exec 9<>.tmp/workspace.lock
if [[ "$mode" == prepare || ( "$mode" == check && $# -ne 0 ) ]]; then
  lock=--exclusive
else
  lock=--shared
fi
flock --nonblock "$lock" 9 ||
  { echo 'Workspace outputs are in use. Wait for the build or stop the readers first.' >&2; exit 1; }

require_prepared() {
  [[ -f .tmp/workspace-ready && -f apps/api/generated/prisma/client.ts ]] ||
    { echo 'Run pnpm workspace:prepare successfully before using its outputs.' >&2; exit 1; }
}

require_isolated_checkout() {
  # Prisma and compiled HTTP fixtures can load local configuration implicitly.
  local path
  shopt -s nullglob
  for path in .env .env.* apps/{api,mobile}/.env apps/{api,mobile}/.env.*; do
    [[ "${path##*/}" == .env.example || ( ! -e "$path" && ! -L "$path" ) ]] ||
      { echo 'Run this campaign in a clean checkout without local .env files.' >&2; exit 1; }
  done
  shopt -u nullglob
}

prepare() {
  rm -f -- .tmp/workspace-ready
  cmp -s pnpm-lock.yaml node_modules/.pnpm/lock.yaml ||
    { echo 'Install dependencies with the frozen lockfile first.' >&2; exit 1; }

  # pnpm closes extra descriptors and pipes stdin in parallel builds. Pass
  # the lock on stdin to sequential scripts and to the direct removal command.
  "${clean_env[@]}" pnpm --fail-if-no-match --filter "$1" exec rm -rf -- dist <&9
  "${clean_env[@]}" pnpm --fail-if-no-match --filter "$1" --workspace-concurrency=1 --if-present build <&9
  "${clean_env[@]}" CHECKPOINT_DISABLE=1 "${api[@]}" prisma:generate <&9
  "${clean_env[@]}" "${api[@]}" build <&9
}

check_sources() {
  for command in typecheck lint format:check; do
    "${clean_env[@]}" pnpm "$command" <&9
  done
}

case "$mode" in
  prepare)
    [[ $# == 0 ]] || exit 2
    prepare './packages/**'
    touch .tmp/workspace-ready
    ;;
  api)
    require_prepared
    if [[ -v BUNNY_OBSERVABILITY_STORAGE_MOUNT ]]; then
      local_env+=("BUNNY_OBSERVABILITY_STORAGE_MOUNT=$BUNNY_OBSERVABILITY_STORAGE_MOUNT")
    fi
    exec "${local_env[@]}" node --import ./scripts/dev-api.mjs apps/api/scripts/server.mjs "$@"
    ;;
  metro)
    require_prepared
    cd apps/mobile
    metro=(EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_GIT_STATUS=1)
    origin=$("${local_env[@]}" node -p 'require("./qualification/android/profiles.json").qualificationOrigin')
    port=8082
    if [[ "${1:-}" == --initialization && $# == 1 ]]; then
      port=8083
      metro+=(BUNNY_CRYPTO_QUALIFICATION=initialization EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization
        "EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=$origin")
    elif [[ $# != 0 ]]; then
      exit 2
    else
      metro+=("EXPO_PUBLIC_BUNNY_API_ORIGIN=$origin")
    fi
    listeners=$(ss -H -ltn "sport = :$port")
    [[ -z "$listeners" ]] ||
      { echo "Metro port $port is already in use." >&2; exit 1; }
    exec "${local_env[@]}" "${metro[@]}" node node_modules/expo/bin/cli start --dev-client --localhost --port "$port"
    ;;
  read)
    require_prepared
    exec "$@"
    ;;
  check)
    case "${*:-}" in
      '')
        require_prepared
        check_sources
        ;;
      all)
        require_isolated_checkout
        prepare './packages/**'
        check_sources
        "${clean_env[@]}" pnpm test <&9
        "${clean_env[@]}" "${api[@]}" exec vitest run tests/integration/http/compiled-esm.test.mjs <&9
        "${local_env[@]}" BUNNY_OBSERVE_UID="$(id -u)" BUNNY_OBSERVE_GID="$(id -g)" \
          BUNNY_OBSERVE_CONFIG=/tmp/observe-config BUNNY_OBSERVE_STORAGE=/tmp/observe-storage \
          BUNNY_OBSERVE_FEED=/tmp/observe-feed \
          docker compose --env-file /dev/null -f observability/compose.yaml config --quiet
        for suite in apps/mobile/tests/qualification/ios/*.test.py; do
          "${local_env[@]}" python3 -IB "$suite"
        done
        for vector in verify-key-envelope verify-account-vault; do
          "${local_env[@]}" /usr/bin/python3 -IB "packages/crypto/backup/tests/fixtures/$vector.py"
        done
        ;;
      postgres)
        require_isolated_checkout
        prepare '@bunny-talks/api^...'
        exec node scripts/check-postgres.mjs <&9
        ;;
      *) echo 'Usage: pnpm check [all|postgres]' >&2; exit 2 ;;
    esac
    ;;
  *) exit 2 ;;
esac
