#!/usr/bin/env bash
# Runs the harness tests (example/__tests__/*.harness.ts) against the real native engine.
# Usage: scripts/native-test.sh ios|android|android-device [extra react-native-harness args]
# android-device runs on the USB phone named by ANDROID_DEVICE=manufacturer:model (and ANDROID_SERIAL when
# several devices are attached).
# SKIP_BUILD=1 reuses the last debug build; BUILD_ONLY=1 builds and stops. ANDROID_ARCH picks the ABI (x86_64 on
# Linux CI emulators).
set -euo pipefail
platform="${1:?usage: native-test.sh ios|android|android-device}"
shift
cd "$(dirname "$0")/.."
root="$PWD"
mkdir -p "$root/.superpowers"
library_fixture="$root/fixtures/generated/h264_rot90_6s.mp4"

if [ -z "${SKIP_BUILD:-}" ]; then
  if [ "$platform" = ios ]; then
    (cd example/ios && xcodebuild -workspace MontraExample.xcworkspace -scheme MontraExample -configuration Debug \
      -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build \
      CODE_SIGNING_ALLOWED=NO build > "$root/.superpowers/native-build-ios.log" 2>&1) \
      || { tail -40 "$root/.superpowers/native-build-ios.log"; exit 1; }
  else
    (cd example/android && ./gradlew assembleDebug -PreactNativeArchitectures="${ANDROID_ARCH:-arm64-v8a}" \
      > "$root/.superpowers/native-build-android.log" 2>&1) \
      || { tail -40 "$root/.superpowers/native-build-android.log"; exit 1; }
  fi
fi
[ -n "${BUILD_ONLY:-}" ] && exit 0

yarn fixtures > /dev/null

# Fixture and screenshot server, see scripts/fixture-server.mjs.
node scripts/fixture-server.mjs "${FIXTURE_DIR:-fixtures/generated}" 8099 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT

cd example
if [ "$platform" = ios ]; then
  model="${DEVICE_MODEL:-iPhone 17 Pro}" version="${IOS_VERSION:-26.2}"
  udid=$(xcrun simctl list devices available -j | node -e '
    const [model, version] = process.argv.slice(1);
    const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const key = Object.keys(devices).find((k) => k.endsWith(`iOS-${version.replace(".", "-")}`));
    const d = (devices[key] || []).find((d) => d.name === model);
    if (!d) { console.error(`no simulator "${model}" on iOS ${version}`); process.exit(1); }
    console.log(d.udid);
  ' "$model" "$version")
  xcrun simctl bootstatus "$udid" -b > /dev/null
  export HARNESS_APP_PATH="$root/example/ios/build/Build/Products/Debug-iphonesimulator/MontraExample.app"
  # Install ourselves: harness reuses an installed app (a stale one included), and privacy grants need it installed.
  xcrun simctl install "$udid" "$HARNESS_APP_PATH"
  # Test outputs would otherwise pile up in the simulator across runs.
  container=$(xcrun simctl get_app_container "$udid" com.montra.example data)
  rm -rf "${container:?}/Library/Caches/montra/exports"
  # iOS 26 Photos ignores `privacy grant photos`; reset so the prompt shows and harness (permissions: true) accepts it.
  xcrun simctl privacy "$udid" reset photos com.montra.example
  # Seeds the photo library for sources.harness.ts.
  xcrun simctl addmedia "$udid" "$library_fixture"
else
  avd="${AVD_NAME:-Medium_Phone}"
  if [ "$platform" = android ] && ! adb devices | grep -q "^emulator-.*device$"; then
    emulator -avd "$avd" -no-window -no-audio -no-boot-anim > /dev/null 2>&1 &
    adb wait-for-device
    until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do sleep 2; done
  fi
  # adb can hang on a struggling emulator (seen on API 24); where `timeout` exists, each step gets 3 minutes.
  bounded() { if command -v timeout > /dev/null; then timeout 180 "$@"; else "$@"; fi; }
  export HARNESS_APP_PATH="$root/example/android/app/build/outputs/apk/debug/app-debug.apk"
  bounded adb install -r -g "$HARNESS_APP_PATH" > /dev/null
  # Test outputs would otherwise pile up on the emulator across runs.
  bounded adb shell run-as com.montra.example rm -rf cache/montra/exports
  # Seeds MediaStore for sources.harness.ts.
  bounded adb push "$library_fixture" /storage/emulated/0/Movies/montra_rot90.mp4 > /dev/null
  # Android 11+ scans with scan_volume, older versions with the broadcast; both run, each ignored where unsupported.
  # The broadcast needs the canonical path: Android 10 ignores /sdcard.
  bounded adb shell content call --uri content://media/external/file --method scan_volume --arg external_primary > /dev/null 2>&1 || true
  bounded adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///storage/emulated/0/Movies/montra_rot90.mp4 > /dev/null 2>&1 || true
  # Android 8-10 drop the implicit broadcast to the scanner's manifest receiver; name the receiver.
  bounded adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -n com.android.providers.media/.MediaScannerReceiver -d file:///storage/emulated/0/Movies/montra_rot90.mp4 > /dev/null 2>&1 || true
  bounded adb reverse tcp:8099 tcp:8099 > /dev/null
  echo "· device ready"
fi

node_modules/.bin/react-native-harness --harnessRunner "$platform" "$@"
