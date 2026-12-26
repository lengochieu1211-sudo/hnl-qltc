#!/usr/bin/env bash
# Synthetic loopback acceptance only; no SDK config, credentials or GCP deployment.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
fixture=scripts/fixtures/child-catalog-qa
mkdir -p .catalog-ui-test .catalog-ui-output
cp "$fixture"/{index.html,vite.config.mjs} .catalog-ui-test/
cp "$fixture/view.tsx.fixture" .catalog-ui-test/view.tsx
cp "$fixture/auth.ts.fixture" .catalog-ui-test/auth.ts
java -jar "$FIRESTORE_EMULATOR_JAR" --host 127.0.0.1 --port 4814 --project_id demo-hnl-child-rules >.catalog-ui-output/firestore.log 2>&1 &
jp=$!
trap 'kill "$jp" "${vp:-$jp}" 2>/dev/null || :' EXIT
for i in $(seq 1 80); do grep -q 'Dev App Server is now running' .catalog-ui-output/firestore.log && break; sleep .25; done
grep -q 'Dev App Server is now running' .catalog-ui-output/firestore.log
FIRESTORE_EMULATOR_HOST=127.0.0.1:4814 node "$fixture/rules-catalog.mjs"
FIRESTORE_EMULATOR_HOST=127.0.0.1:4814 node "$fixture/seed-ui.mjs"
VITE_APP_ENV=DEV VITE_USE_FIREBASE_EMULATORS=true VITE_FIREBASE_EMULATOR_PROJECT_ID=demo-hnl-qltc-dev node node_modules/vite/bin/vite.js --config .catalog-ui-test/vite.config.mjs --host 127.0.0.1 --port 4815 >.catalog-ui-output/vite.log 2>&1 &
vp=$!
for i in $(seq 1 80); do curl -fsS http://127.0.0.1:4815/.catalog-ui-test/ >/dev/null 2>&1 && break; sleep .25; done
curl -fsS http://127.0.0.1:4815/.catalog-ui-test/ >/dev/null
node "$fixture/catalog-restore.mjs"
node "$fixture/native-sheet-geometry.mjs"
node "$fixture/empty-link-disclosure.mjs"
node "$fixture/append-room.mjs"
node "$fixture/delete-main-room.mjs"
node "$fixture/progress.mjs"
node "$fixture/mounted.mjs"
node "$fixture/mobile-quantity.mjs"
node "$fixture/findability.mjs"
REQUIRE_FORM_PARITY=true node "$fixture/save-cancel-style.mjs"

node "$fixture/create-parent-stage.mjs"
node "$fixture/preset-room.mjs"
node "$fixture/catalog-scroll.mjs"

node "$fixture/material-tree.mjs"
