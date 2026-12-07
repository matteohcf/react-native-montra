#!/usr/bin/env bash
# Full CI: everything must pass before work is handed back. GitHub Actions runs the same stages per platform.
# STAGES picks a subset (js, ios, android); all by default.
# Native stages use the newest iPhone simulator on the newest iOS runtime and the first AVD, unless
# DEVICE_MODEL / IOS_VERSION / AVD_NAME are set. IOS_MAJOR limits the pick to one iOS major version.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${DEVICE_MODEL:-}" ] && [[ " ${STAGES:-ios} " == *" ios "* ]]; then
  read -r DEVICE_MODEL IOS_VERSION < <(xcrun simctl list devices available -j | node -e '
    const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const version = (k) => (k.match(/iOS-(\d+)-(\d+)/) || []).slice(1).map(Number);
    const major = Number(process.env.IOS_MAJOR) || 0;
    const runtime = Object.keys(devices)
      .filter((k) => version(k).length && (!major || version(k)[0] === major) && devices[k].some((d) => d.name.startsWith("iPhone")))
      .sort((a, b) => version(a)[0] - version(b)[0] || version(a)[1] - version(b)[1]).pop();
    const phone = devices[runtime].filter((d) => d.name.startsWith("iPhone")).pop();
    console.log(phone.name.replace(/ /g, " "), version(runtime).join("."));
  ')
  DEVICE_MODEL="${DEVICE_MODEL//$' '/ }"
fi
export DEVICE_MODEL IOS_VERSION
export AVD_NAME="${AVD_NAME:-$(emulator -list-avds 2>/dev/null | head -1 || true)}"

timings=()
summary() {
  echo
  echo "── yarn ci timings ──"
  printf '  %s\n' "${timings[@]}"
}
trap summary EXIT

stage() {
  local name=$1 start=$SECONDS
  shift
  echo "▶ $name"
  if "$@"; then
    timings+=("✓ $name $((SECONDS - start))s")
  else
    timings+=("✗ $name $((SECONDS - start))s")
    exit 1
  fi
}

# CI shards: about equal halves of the engine suites, and the editor UI. Real media, HDR, stress and benchmarks
# only run without a shard.
case "${SHARD:-}" in
  engine-a) NATIVE_TEST_ARGS='__tests__/(image|transcode|probe|quadrants|compress)\.' ;;
  engine-b) NATIVE_TEST_ARGS='__tests__/(preview|export|thumbnails|cache|formats|sources|endurance)\.' ;;
  ui) NATIVE_TEST_ARGS='__tests__/(ui|editors|screen)\.' ;;
  custom) NATIVE_TEST_ARGS="$TESTS" ;;
esac

STAGES="${STAGES:-js ios android}"
if [[ " $STAGES " == *" js "* ]]; then
  stage lint yarn lint
  stage typecheck yarn typecheck
  stage test yarn test
fi
stage fixtures yarn fixtures
[[ " $STAGES " == *" ios "* ]] && stage "native ios ($DEVICE_MODEL, iOS $IOS_VERSION)" yarn test:native:ios ${NATIVE_TEST_ARGS:-}
[[ " $STAGES " == *" android "* ]] && stage "native android ($AVD_NAME)" yarn test:native:android ${NATIVE_TEST_ARGS:-}
exit 0
