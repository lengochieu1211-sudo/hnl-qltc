#!/bin/sh
set -eu
cd "$(dirname "$0")"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
KEY="$(python -c 'import hashlib,json;print(hashlib.sha256(json.dumps(["uid","project","device"],separators=(",",":")).encode()).hexdigest())')"
javac -d "$OUT" src/com/qlct/app/PushGate.java test/com/qlct/app/PushGateTest.java
java -cp "$OUT" com.qlct.app.PushGateTest "$KEY"
