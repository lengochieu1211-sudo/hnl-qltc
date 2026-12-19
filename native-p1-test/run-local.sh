#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
jar="${HNL_P1_FIRESTORE_JAR:-.local/firestore.jar}"
port="${HNL_P1_FIRESTORE_PORT:-4800}"
logs="$(mktemp -d)"
emulator_pid= bridge_pid=
cleanup() {
  if [[ -n "$bridge_pid" ]]; then kill "$bridge_pid" 2>/dev/null || true; fi
  if [[ -n "$emulator_pid" ]]; then kill "$emulator_pid" 2>/dev/null || true; fi
  wait 2>/dev/null || true
  if [[ "${HNL_P1_KEEP_LOGS:-0}" = 1 ]]; then printf 'Test logs: %s\n' "$logs"; else rm -rf "$logs"; fi
}
trap cleanup EXIT
test -s "$jar"
java -jar "$jar" --host 127.0.0.1 --port "$port" --project_id demo-hnl-native-p1-fixture > "$logs/firestore.log" 2>&1 &
emulator_pid=$!
ready=0
for i in $(seq 1 80); do
  if grep -q 'Dev App Server is now running' "$logs/firestore.log"; then ready=1; break; fi
  kill -0 "$emulator_pid" 2>/dev/null || break
  sleep .25
done
if [[ "$ready" != 1 ]]; then cat "$logs/firestore.log"; exit 1; fi
HNL_P1_TEST_CONTROL=1 HNL_P1_FIRESTORE_PORT="$port" node bridge.mjs > "$logs/bridge.log" 2>&1 &
bridge_pid=$!
ready=0
for i in $(seq 1 120); do
  if grep -q 'TEST Firestore emulator bridge listening' "$logs/bridge.log"; then ready=1; break; fi
  kill -0 "$bridge_pid" 2>/dev/null || break
  sleep .25
done
if [[ "$ready" != 1 ]]; then cat "$logs/bridge.log"; exit 1; fi
if ! node golden.mjs; then cat "$logs/bridge.log"; tail -60 "$logs/firestore.log"; exit 1; fi
