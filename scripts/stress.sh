#!/usr/bin/env bash
# Heavy-media stress suite: generates fixtures/heavy, serves it, runs example/__tests__/stress.harness.tsx
# and prints the STRESS timings. `--clean` also deletes the set and the device copies.
# Usage: scripts/stress.sh ios|android [--clean | extra harness args, e.g. -t hdr]
set -euo pipefail
platform="${1:?usage: scripts/stress.sh ios|android [--clean]}"
root="$(cd "$(dirname "$0")/.." && pwd)"
heavy=(h264_720p30_30min.mp4 hevc_2160p60_30s.mp4 hevc_hdr10_2160p_10s.mov h264_2160p30_rot90_20s.mp4 h264_1080p_vfr_2min.mp4 img_8000x6000.png)

# The emulator's /data is a few GB: device copies and exports never outlive a run.
clean_device() {
  if [ "$platform" = ios ]; then
    data="$(xcrun simctl get_app_container booted com.montra.example data 2>/dev/null)" || return 0
    for f in "${heavy[@]}"; do rm -f "$data/Documents/fixtures/$f"; done
    rm -rf "$data/Library/Caches/montra/exports" "$data/Library/Caches/montra/tmp"
  else
    for f in "${heavy[@]}"; do adb shell run-as com.montra.example rm -f "files/fixtures/$f"; done
    adb shell run-as com.montra.example rm -rf cache/montra/exports cache/montra/tmp
  fi
}

if [ "${2:-}" = --clean ]; then
  clean_device
  node "$root/scripts/heavy-fixtures.mjs" --clean
  exit 0
fi
trap clean_device EXIT

node "$root/scripts/heavy-fixtures.mjs"
log="$root/.superpowers/stress-$platform.log"
out="$root/.superpowers/stress-$platform.json"
mkdir -p "$root/.superpowers"
status=0
MONTRA_STRESS=1 FIXTURE_DIR=fixtures/heavy bash "$root/scripts/native-test.sh" "$platform" --json --outputFile="$out" "${@:2}" \
  > "$log" 2>&1 || status=$?
if [ -f "$out" ]; then
  node -e '
    const r = require(process.argv[1]);
    for (const s of r.testResults) {
      for (const t of s.assertionResults) console.log(`${{ passed: "ok  ", failed: "FAIL" }[t.status] ?? "skip"} ${t.title}: ${t.duration} ms`);
      if (s.message) console.log(s.message.split("\n").slice(0, 8).join("\n"));
    }
  ' "$out"
else
  tail -40 "$log"
fi
exit $status
