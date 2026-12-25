#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."
: "${JAVA_HOME:?请设置 JDK 17 的 JAVA_HOME}"
: "${ANDROID_HOME:=${LOCALAPPDATA:-$HOME/AppData/Local}/Android/Sdk}"
export ANDROID_HOME
./gradlew testDebugUnitTest assembleDebug assembleRelease --no-daemon --console=plain
echo "APK_DEBUG=app/build/outputs/apk/debug/app-debug.apk"
echo "APK_RELEASE_UNSIGNED=app/build/outputs/apk/release/app-release-unsigned.apk"
