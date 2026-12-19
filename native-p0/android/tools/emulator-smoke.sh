#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
package=vn.hnl.qltc.nativep0
: "${ANDROID_SERIAL:?Set ANDROID_SERIAL to a disposable running emulator; physical devices are rejected.}"
[[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = "1" ]]
runner="$package.test/$package.P0Instrumentation"
app="${HNL_APP_APK:-$root/app/build/outputs/apk/debug/app-debug.apk}"
test_apk="${HNL_TEST_APK:-$root/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk}"
adb install -r "$app"
adb install -r "$test_apk"
# Intentional clean state for this TEST package and this emulator only.
adb shell pm clear "$package"
run_phase() {
  result="$(adb shell am instrument -w -r -e phase "$1" "$runner")"
  printf '%s\n' "$result"
  grep -Fq "PASS native Android SQLite/UTF-8 JSON phase=$1" <<<"$result"
  grep -Fq 'INSTRUMENTATION_CODE: -1' <<<"$result"
}
run_phase initial
adb shell am force-stop "$package"
run_phase resume
adb exec-out run-as "$package" cat files/p0-smoke-export.json > "${HNL_SMOKE_JSON:-/tmp/hnl-qltc-android-smoke.json}"
adb shell am force-stop "$package"
adb shell am start -W "$package/.MainActivity"
