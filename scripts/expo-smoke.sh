#!/usr/bin/env bash
# Builds example-expo as a dev build, launches it, and waits for its MONTRA_SMOKE line.
# Usage: scripts/expo-smoke.sh ios|android. The native folders are regenerated and deleted afterwards.
# APP_DIR runs it on another copy of the app; SHOT moves the final screenshot.
set -euo pipefail
platform=${1:?ios|android}
root=$(cd "$(dirname "$0")/.." && pwd)
cd "${APP_DIR:-$root/example-expo}"
log=$(mktemp)
shot="${SHOT:-$root/docs/assets/expo/$platform-editor.png}"
metro=""
logger=""
export CI=1
cleanup() {
  for pid in $metro $logger; do kill "$pid" 2>/dev/null || true; done
  rm -rf ios android "$log"
}
trap cleanup EXIT

npx expo prebuild --clean --platform "$platform" --no-install
npx expo start --dev-client --port 8081 >/dev/null 2>&1 &
metro=$!

if [ "$platform" = ios ]; then
  (cd ios && pod install)
  xcrun simctl spawn booted log stream --level debug --predicate 'eventMessage CONTAINS "MONTRA_SMOKE"' >"$log" &
  logger=$!
  npx expo run:ios --no-bundler --configuration Debug
else
  adb logcat -c
  adb logcat -s ReactNativeJS:V >"$log" &
  logger=$!
  adb reverse tcp:8081 tcp:8081
  npx expo run:android --no-bundler --variant debug
  # Android 17 asks the dev client for local network access before it reaches Metro.
  if adb shell pm grant com.montra.expo android.permission.ACCESS_LOCAL_NETWORK 2>/dev/null; then
    adb shell am force-stop com.montra.expo
    adb shell am start -a android.intent.action.VIEW \
      -d 'exp+montra-expo://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081' >/dev/null
  fi
fi

for _ in $(seq 120); do
  line=$(grep -o 'MONTRA_SMOKE .*' "$log" | head -1 || true)
  [ -n "$line" ] && break
  sleep 1
done
echo "${line:-MONTRA_SMOKE fail TIMEOUT}"
mkdir -p "$(dirname "$shot")"
sleep 3
if [ "$platform" = ios ]; then xcrun simctl io booted screenshot "$shot"; else adb exec-out screencap -p >"$shot"; fi
[[ "${line:-}" == "MONTRA_SMOKE ok"* ]]
