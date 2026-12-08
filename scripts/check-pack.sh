#!/usr/bin/env bash
# Fails when a published package would miss a source file: every tracked file under the folders a package
# ships must be in its tarball (a bare "android/src" in "files" once left the Android sources out).
set -euo pipefail
cd "$(dirname "$0")/.."
status=0
check() {
  local pkg=$1
  shift
  local packed missing
  packed=$(cd "packages/$pkg" && yarn pack --dry-run --json | sed -n 's/^{"location":"\(.*\)"}$/\1/p')
  missing=$(cd "packages/$pkg" && git ls-files "$@" | grep -v '__tests__' | grep -vxF -f <(echo "$packed") || true)
  if [ -n "$missing" ]; then
    echo "@react-native-montra/$pkg would publish without:"
    echo "$missing" | sed 's/^/  /'
    status=1
  fi
}
check core src android/src ios nitrogen plugin nitro.json MontraCore.podspec app.plugin.js
check ui src
[ $status = 0 ] && echo "· packages complete"
exit $status
