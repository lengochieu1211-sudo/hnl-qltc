#!/usr/bin/env bash
# A network-free local build fallback using an already installed Gradle 8.9 Kotlin toolset and Android SDK.
# This produces the same native Kotlin sources using bundled Kotlin 1.9.23 rather than the Gradle plugin 2.0.21.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${JAVA_HOME:?JDK 17 is required}" "${ANDROID_HOME:?Android SDK is required}" "${GRADLE_HOME:?Unpacked Gradle 8.9 is required}"
java="$JAVA_HOME/bin/java"
lib="$GRADLE_HOME/lib"
std="$lib/kotlin-stdlib-1.9.23.jar"
junit="$lib/junit-4.13.2.jar"
hamcrest="$lib/hamcrest-core-1.3.jar"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
bt="$ANDROID_HOME/build-tools/35.0.0"
export PATH="$JAVA_HOME/bin:$PATH"
root="$(pwd)"
work="$root/build/direct-sdk"
package=vn.hnl.qltc.nativep0
mkdir -p "$work"/{main,test,unit,dex,test-dex}
rm -f "$work"/{app,test}-{unsigned,aligned,debug}.apk
compile() {
  "$java" -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -jvm-target 17 "$@"
}
compile -classpath "$sdk:$std" -d "$work/main" app/src/main/java/vn/hnl/qltc/nativep0/*.kt
compile -classpath "$sdk:$std:$work/main" -d "$work/test" app/src/androidTest/java/vn/hnl/qltc/nativep0/*.kt
compile -classpath "$std:$junit:$work/main" -d "$work/unit" app/src/test/java/vn/hnl/qltc/nativep0/*.kt
"$java" -cp "$std:$junit:$hamcrest:$work/main:$work/unit" org.junit.runner.JUnitCore "$package.DomainTest"
"$JAVA_HOME/bin/jar" cf "$work/main.jar" -C "$work/main" .
"$JAVA_HOME/bin/jar" cf "$work/test.jar" -C "$work/test" .
"$bt/d8" --min-api 23 --lib "$sdk" --output "$work/dex" "$work/main.jar" "$std"
"$bt/d8" --min-api 23 --lib "$sdk" --classpath "$work/main.jar" --classpath "$std" --output "$work/test-dex" "$work/test.jar"
sed "s/<manifest xmlns:android=/<manifest package=\"$package\" xmlns:android=/;s/android:allowBackup=/android:debuggable=\"true\" android:allowBackup=/" app/src/main/AndroidManifest.xml >"$work/main.xml"
cat >"$work/test.xml" <<XML
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$package.test">
  <application android:debuggable="true" />
  <instrumentation android:name="$package.P0Instrumentation" android:targetPackage="$package" />
</manifest>
XML
"$bt/aapt2" compile --dir app/src/main/res -o "$work/res.zip"
"$bt/aapt2" link -I "$sdk" --manifest "$work/main.xml" --min-sdk-version 23 --target-sdk-version 35 --version-code 1 --version-name 0.1.0-native-p0-test -o "$work/app-unsigned.apk" "$work/res.zip"
"$bt/aapt2" link -I "$sdk" --manifest "$work/test.xml" --min-sdk-version 23 --target-sdk-version 35 --version-code 1 -o "$work/test-unsigned.apk"
(cd "$work/dex"; zip -q "$work/app-unsigned.apk" classes*.dex)
(cd "$work/test-dex"; zip -q "$work/test-unsigned.apk" classes*.dex)
keystore="${HNL_TEST_KEYSTORE:-${TMPDIR:-/tmp}/hnl-qltc-native-p0-local-test.keystore}"
umask 077
if [[ ! -f "$keystore" ]]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$keystore" -storepass android -keypass android -alias androiddebugkey -dname 'CN=HNL QLTC Native TEST' -keyalg RSA -keysize 2048 -validity 3650
fi
for name in app test; do
  "$bt/zipalign" -f -p 4 "$work/$name-unsigned.apk" "$work/$name-aligned.apk"
  "$bt/apksigner" sign --ks "$keystore" --ks-pass pass:android --ks-key-alias androiddebugkey --out "$work/$name-debug.apk" "$work/$name-aligned.apk"
  "$bt/apksigner" verify --verbose --print-certs "$work/$name-debug.apk"
done
if "$bt/aapt" dump permissions "$work/app-debug.apk" | grep -q android.permission.INTERNET; then
  echo 'Unexpected android.permission.INTERNET on native P0 APK' >&2; exit 1
fi
sha256sum "$work"/{app,test}-debug.apk
