#!/bin/bash
set -euo pipefail
export PILOT_UID=$(id -u) PILOT_GID=$(id -g) APP_MODE=staging APP_ORIGIN=https://127.0.0.1:8443
export COMPOSE_PROJECT_NAME=fandem-ci-$$
export PILOT_DIR="$PWD/.local/staging"
test ! -e "$PILOT_DIR" || { echo 'Use a fresh CI checkout'; exit 1; }
# A separately labelled, known-good build of the same code, with a compatible schema.
export BUILD_ID=0000000000000000000000000000000000000000
dc(){ docker compose -f compose.pilot.yml "$@"; }
trap 'dc down' EXIT
dc config --quiet
if dc ps -aq | grep -q .; then trap - EXIT; echo 'Use an isolated Docker project'; exit 1; fi
dc build app maintenance
mkdir -p "$PILOT_DIR"
docker run --rm --user "$PILOT_UID:$PILOT_GID" -v "$PILOT_DIR:/private/staging" -e PILOT_DIR=/private/staging "fandem-api:$BUILD_ID" node ops/init-pilot.ts
node ops/check-storage.ts
printf 'S3_ENDPOINT=http://127.0.0.1:5000\nS3_BUCKET=fd-staging-test\nS3_REGION=us-east-1\n' > "$PILOT_DIR/media.env"
printf 'S3_ACCESS_KEY=app-ci\nS3_SECRET_KEY=app-ci-secret\n' > "$PILOT_DIR/transport.env"
printf 'S3_ACCESS_KEY=ops-ci\nS3_SECRET_KEY=ops-ci-secret\n' > "$PILOT_DIR/storage.env"
dc run --no-deps --rm storage-check
check='if(process.env.S3_BUCKET!=="fd-staging-test" || process.env.S3_REGION!=="us-east-1" || process.env.S3_ENDPOINT!=="http://127.0.0.1:5000" || process.env.S3_ACCESS_KEY!==process.argv[1] || process.env.S3_SECRET_KEY!==process.argv[1]+"-secret") process.exit(1)'
dc run --no-deps --rm app node -e "$check" app-ci
dc run --no-deps --rm --entrypoint node maintenance -e "$check" ops-ci
printf 'S3_BUCKET=wrong-staging\n' >> "$PILOT_DIR/storage.env"
if dc run --no-deps --rm storage-check; then exit 1; fi
for file in media.env storage.env transport.env; do : > "$PILOT_DIR/$file"; done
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

# Exercise both paths of the actual delivery script through the production proxy.
export NODE_EXTRA_CA_CERTS="$PILOT_DIR/keys/tls.pem"
docker run --rm -i --network host --user "$PILOT_UID:$PILOT_GID" -v "$PILOT_DIR:/private/staging" \
 -e NODE_EXTRA_CA_CERTS=/private/staging/keys/tls.pem "fandem-api:$BUILD_ID" node --input-type=module < tests/compose-user.mjs
printf '%s\n' "$BUILD_ID" > "$PILOT_DIR/current"
export CANARY_FILE="$PILOT_DIR/reject.json"
before=$(dc ps -q app)
printf 'S3_BUCKET=wrong-staging\n' > "$PILOT_DIR/storage.env"
if BUILD_ID=$(git rev-parse HEAD) bash ops/rollout.sh; then exit 1; fi
: > "$PILOT_DIR/storage.env"
test "$(dc ps -q app)" = "$before"
ready
if BUILD_ID=$(git rev-parse HEAD) bash ops/rollout.sh; then exit 1; fi
grep -q '"release"' "$PILOT_DIR/metrics/alerts.jsonl"
test "$(cat "$PILOT_DIR/current")" = "$BUILD_ID"
test "$(docker inspect -f '{{.Config.Image}}' "$(dc ps -q app)")" = "fandem-api:$BUILD_ID"
ready
export CANARY_FILE="$PILOT_DIR/check.json"
node ops/smoke.mjs
export BUILD_ID=$(git rev-parse HEAD)
bash ops/rollout.sh
test "$(cat "$PILOT_DIR/current")" = "$BUILD_ID"
ready
