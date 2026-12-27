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
dc config --quiet
dc build app maintenance
# Use the known-good toolchain before changing schema or containers.
BUILD_ID="$old" dc run --no-deps --rm maintenance ops/vault.ts backup "/copies/pre-$BUILD_ID-$(date +%s)"
BUILD_ID="$old" dc stop https app maintenance
rollback(){
 trap - ERR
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
dc run --no-deps --rm app node db/setup.ts migrate
dc up --no-build -d --wait
node ops/smoke.mjs
printf '%s\n' "$BUILD_ID" >"$PILOT_DIR/current.next"
mv "$PILOT_DIR/current.next" "$PILOT_DIR/current"
trap - ERR
