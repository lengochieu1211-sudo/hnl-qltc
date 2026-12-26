#!/usr/bin/env bash
# Synthetic local QA only. Never accepts a live Firebase project or real credentials.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
: "${FIRESTORE_EMULATOR_JAR:?Pinned official 1.19.8 emulator jar required}"
: "${CHROMIUM_EXECUTABLE:?Pinned Playwright Chromium headless shell required}"
printf '9b43a6daa590678de9b7df6d68260395  %s\n' "$FIRESTORE_EMULATOR_JAR" | md5sum --check --strict -
mkdir -p .catalog-ui-test .catalog-ui-output
f=scripts/fixtures/prod-child-promotion
cp "$f"/{index.html,vite.config.mjs,seed.mjs,material-tree.mjs,catalog-room.mjs,quick-payment.mjs,review.mjs,urgent-hotfix.mjs} .catalog-ui-test/
cp "$f/view.tsx.fixture" .catalog-ui-test/view.tsx
cp "$f/auth.ts.fixture" .catalog-ui-test/auth.ts
java -jar "$FIRESTORE_EMULATOR_JAR" --host 127.0.0.1 --port 4814 --project_id demo-hnl-child-rules >.catalog-ui-output/emulator.log 2>&1 &
jp=$!; trap 'kill "$jp" "${vp:-$jp}" 2>/dev/null || true' EXIT
for i in $(seq 1 80); do grep -q 'Dev App Server is now running' .catalog-ui-output/emulator.log && break; sleep .25; done
grep 'Dev App Server is now running' .catalog-ui-output/emulator.log
FIRESTORE_EMULATOR_HOST=127.0.0.1:4814 node scripts/fixtures/child-catalog-qa/rules-catalog.mjs
FIRESTORE_EMULATOR_HOST=127.0.0.1:4814 node .catalog-ui-test/seed.mjs
VITE_APP_ENV=DEV VITE_USE_FIREBASE_EMULATORS=true VITE_FIREBASE_EMULATOR_PROJECT_ID=demo-hnl-qltc-dev node node_modules/vite/bin/vite.js --config .catalog-ui-test/vite.config.mjs --host 127.0.0.1 --port 4815 >.catalog-ui-output/vite.log 2>&1 &
vp=$!
for i in $(seq 1 80); do curl -fsS http://127.0.0.1:4815/.catalog-ui-test/ >/dev/null 2>&1 && break; sleep .25; done
curl -fsS http://127.0.0.1:4815/.catalog-ui-test/ >/dev/null
node .catalog-ui-test/material-tree.mjs
node .catalog-ui-test/catalog-room.mjs
node .catalog-ui-test/quick-payment.mjs
node .catalog-ui-test/review.mjs

node .catalog-ui-test/urgent-hotfix.mjs
