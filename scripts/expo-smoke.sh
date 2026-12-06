#!/usr/bin/env bash
# Builds example-expo as a dev build, launches it, and waits for its MONTRA_SMOKE line.
# Usage: scripts/expo-smoke.sh ios|android. The native folders are regenerated and deleted afterwards.
set -euo pipefail
platform=${1:?ios|android}
cd "$(dirname "$0")/../example-expo"
log=$(mktemp)
shot="../docs/assets/expo/$platform-editor.png"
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
