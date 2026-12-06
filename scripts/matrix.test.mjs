import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { ENTRIES, canRun, loggerCommand, packProblems, selectEntries } from './matrix.mjs';

test('matrix: refuses below floor', () => {
  assert.equal(canRun(70), true);
  assert.equal(canRun(62), true);
  assert.equal(canRun(61.9), false);
  assert.equal(canRun(43), false);
});

test('matrix: entry selection', () => {
  assert.deepEqual(
    selectEntries(ENTRIES).map((e) => e.id),
    ['rn-latest', 'rn-latest-core-only', 'rn-0.81', 'expo-58', 'expo-54'],
  );
  assert.deepEqual(
    selectEntries(ENTRIES, 'expo-54').map((e) => e.id),
    ['expo-54'],
  );
  assert.throws(() => selectEntries(ENTRIES, 'nope'), /unknown entry nope/);
});

test('pack: contents', () => {
  const core = [
    'package.json',
    'src/index.ts',
    'nitrogen/generated/ios/MontraCore+autolinking.rb',
    'MontraCore.podspec',
    'android/build.gradle',
    'android/src/main/java/com/margelo/nitro/montra/Engine.kt',
    'ios/Engine.swift',
    'app.plugin.js',
    'plugin/index.js',
  ];
  assert.deepEqual(packProblems('core', core), []);
  assert.deepEqual(packProblems('core', [...core, 'src/__tests__/cache.test.ts']), [
    'unexpected src/__tests__/cache.test.ts',
  ]);
  assert.deepEqual(
    packProblems(
      'core',
      core.filter((f) => f !== 'app.plugin.js'),
    ),
    ['missing app.plugin.js'],
  );
  assert.deepEqual(packProblems('ui', ['package.json', 'src/index.ts']), []);
});

test('matrix: UI entries satisfy the UI peer ranges', () => {
  const peers = JSON.parse(
    readFileSync(new URL('../packages/ui/package.json', import.meta.url)),
  ).peerDependencies;
  const minMajor = Number(peers['react-native-gesture-handler'].match(/\d+/)[0]);
  for (const entry of ENTRIES.filter((e) => e.ui && e.kind === 'rn')) {
    const gh = entry.deps.find((d) => d.startsWith('react-native-gesture-handler@'));
    assert.ok(Number(gh.split('@')[1].match(/\d+/)[0]) >= minMajor, `${entry.id}: ${gh}`);
  }
});

test('matrix: iOS logger sees console.log', () => {
  assert.match(loggerCommand('ios', '/tmp/x.log'), /--level debug/);
  assert.match(loggerCommand('android', '/tmp/x.log'), /ReactNativeJS/);
});
