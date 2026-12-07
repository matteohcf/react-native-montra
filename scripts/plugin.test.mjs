import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

// Loads the plugin the way `expo prebuild` does from example-expo, where `expo` lives in the app, not in core.
test('plugin: loads from an Expo app in the monorepo', () => {
  const out = execFileSync(
    'node',
    [
      '-e',
      "const p = require('@react-native-montra/core/app.plugin.js'); const c = p({ name: 'a', slug: 'a', _internal: { projectRoot: process.cwd() } }, {}); console.log(Object.keys(c.mods).sort().join(','))",
    ],
    { cwd: new URL('../example-expo', import.meta.url), encoding: 'utf8' },
  );
  assert.equal(out.trim(), 'android,ios');
});
