#!/usr/bin/env bash
# Runs the Expo smoke on the packages as published on npm: example-expo is copied out of the workspace and
# installs @react-native-montra/core and /ui from the registry.
# Usage: scripts/published-smoke.sh ios|android [version], latest by default.
set -euo pipefail
platform=${1:?ios|android}
root=$(cd "$(dirname "$0")/.." && pwd)
version=${2:-$(npm view @react-native-montra/core version)}
app="$(mktemp -d)/app"
rsync -a --exclude node_modules --exclude ios --exclude android --exclude metro.config.js "$root/example-expo/" "$app/"
cd "$app"
VERSION="$version" node -e '
  const fs = require("fs");
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  for (const name of ["@react-native-montra/core", "@react-native-montra/ui"]) pkg.dependencies[name] = process.env.VERSION;
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
'
echo "· @react-native-montra/* $version from npm in $app"
npm install --no-audit --no-fund
npx tsc --noEmit
APP_DIR="$app" SHOT="${SHOT:-$root/.superpowers/published-$platform.png}" bash "$root/scripts/expo-smoke.sh" "$platform"
