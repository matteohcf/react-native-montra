#!/usr/bin/env bash
# Runs example/__tests__/benchmark.harness.ts and prints one "<benchmark>: <ms>" line per test.
set -euo pipefail
platform="${1:?usage: scripts/bench.sh ios|android}"
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/.superpowers/bench-$platform.json"
mkdir -p "$root/.superpowers"
MONTRA_BENCH=1 bash "$root/scripts/native-test.sh" "$platform" --json --outputFile="$out" > "$root/.superpowers/bench-$platform.log" 2>&1 \
  || { tail -40 "$root/.superpowers/bench-$platform.log"; exit 1; }
node -e '
  const r = require(process.argv[1]);
  for (const s of r.testResults) for (const t of s.assertionResults) console.log(`${t.title}: ${t.duration} ms`);
' "$out"
