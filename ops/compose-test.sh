#!/bin/bash
set -euo pipefail
export PILOT_UID=$(id -u) PILOT_GID=$(id -g) APP_MODE=staging APP_ORIGIN=https://127.0.0.1:8443
export PILOT_DIR="$PWD/.local/staging"
export BUILD_ID=$(git rev-parse HEAD)
dc(){ docker compose -f compose.pilot.yml "$@"; }
trap 'dc down' EXIT
dc config --quiet
dc build app maintenance
mkdir -p "$PILOT_DIR"
docker run --rm --user "$PILOT_UID:$PILOT_GID" -v "$PILOT_DIR:/private/staging" -e PILOT_DIR=/private/staging "fandem-api:$BUILD_ID" node ops/init-pilot.ts
dc up --no-build -d --wait
ready(){ curl --cacert "$PILOT_DIR/keys/tls.pem" --retry 10 --retry-delay 2 --retry-all-errors -fsS "$APP_ORIGIN/api/v1/ready"; }
ready
dc exec -T app node apps/api/bootstrap.ts owner@example.test
test -n "$(find "$PILOT_DIR/mail" -name '*.json' -print -quit)"
dc run --rm --no-deps maintenance ops/vault.ts backup /copies/check
test -s "$PILOT_DIR/copies/check/manifest.enc"
dc stop db
if dc run --rm --no-deps maintenance ops/watch.ts; then exit 1; fi
grep -q 'database' "$PILOT_DIR/metrics/alerts.jsonl"
dc start db
ready
dc stop https app
if dc run --rm --no-deps -e DEMO_LOGIN=true app node db/setup.ts migrate; then exit 1; fi
dc up --no-build -d --wait
ready
test "$(curl --cacert "$PILOT_DIR/keys/tls.pem" -so /dev/null -w '%{http_code}' "$APP_ORIGIN/api/v1/demo/profiles")" = 404
