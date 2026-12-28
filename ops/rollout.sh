#!/bin/bash
set -euo pipefail
: "${APP_MODE:?}" "${PILOT_DIR:?}" "${APP_ORIGIN:?}" "${BUILD_ID:?}" "${CANARY_FILE:?}"
test "$APP_MODE" = staging || test "$APP_MODE" = production
test "$(git rev-parse HEAD)" = "$BUILD_ID"
test -s "$PILOT_DIR/current"
test -s "$CANARY_FILE"
old=$(cat "$PILOT_DIR/current")
[[ "$old" =~ ^[0-9a-f]{40}$ ]]
docker image inspect "fandem-api:$old" >/dev/null
dc(){ docker compose -f compose.pilot.yml "$@"; }
docker image inspect "fandem-ops:$old" >/dev/null
test -d "$PILOT_DIR/metrics"
node ops/check-storage.ts
dc config --quiet
if ! node --input-type=module -e 'await import("otpauth")' 2>/dev/null; then
  npm ci --ignore-scripts --no-audit --no-fund
fi
export STORAGE_CHECK_BUILD="$BUILD_ID"
dc build app maintenance
rollback(){
 trap - ERR
 printf '{"at":%s,"alarms":["release"],"status":"alert"}\n' "$(date +%s%3N)" >> "$PILOT_DIR/metrics/alerts.jsonl" || true
 dc stop https app maintenance
 export BUILD_ID="$old"
 if dc up --no-build -d --wait; then
  echo 'Previous image restored. Check canary and alerts.'
 else
  dc stop https app maintenance
  echo 'Keep both databases. Restore pre-update copy into an isolated database per restore.md.'
 fi
 exit 1
}
trap rollback ERR
BUILD_ID="$old" dc stop https app maintenance
# Freeze writes before the snapshot. Use the last accepted toolchain.
BUILD_ID="$old" dc run --no-deps --rm maintenance ops/vault.ts backup "/copies/pre-$BUILD_ID-$(date +%s%N)"
dc run --no-deps --rm app node db/setup.ts migrate
dc up --no-build -d --wait
node ops/smoke.mjs
printf '%s\n' "$BUILD_ID" >"$PILOT_DIR/current.next"
mv "$PILOT_DIR/current.next" "$PILOT_DIR/current"
trap - ERR
