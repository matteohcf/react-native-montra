// Compatibility matrix: for each entry, creates a throwaway app outside the repo, installs the packed
// @react-native-montra packages, builds it for the iOS simulator and the Android emulator, waits for the
// MONTRA_SMOKE line, and deletes the app. Results go to docs/operations/02_compatibility.md.
// Usage: node scripts/matrix.mjs [--only <id>] [--platform ios|android]
import { execFileSync, execSync, spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPORT = join(REPO, 'docs/operations/02_compatibility.md');

// The machine keeps FLOOR_GB free; one entry peaks at about PEAK_GB (node_modules, Pods, both native builds).
export const FLOOR_GB = 50;
export const PEAK_GB = 12;
export const canRun = (freeGb) => freeGb - PEAK_GB >= FLOOR_GB;

const UI_DEPS = (reanimated, worklets, gh) => [
  `react-native-reanimated@${reanimated}`,
  `react-native-worklets@${worklets}`,
  `react-native-gesture-handler@${gh}`,
];

export const ENTRIES = [
  {
    id: 'rn-latest',
    kind: 'rn',
    rn: '0.88.1',
    ui: true,
    deps: ['react-native-nitro-modules@0.37.2', ...UI_DEPS('4.8.1', '0.14.1', '3.5.1')],
  },
  {
    id: 'rn-latest-core-only',
    kind: 'rn',
    rn: '0.88.1',
    ui: false,
    deps: ['react-native-nitro-modules@0.37.2'],
  },
  {
    id: 'rn-0.81',
    kind: 'rn',
    rn: '0.81.5',
    ui: true,
    deps: ['react-native-nitro-modules@0.37.2', ...UI_DEPS('~4.1.0', '~0.8.3', '3.5.1')],
  },
  { id: 'expo-58', kind: 'expo', sdk: 58, ui: true, deps: ['react-native-nitro-modules@0.37.2'] },
  {
    id: 'expo-54',
    kind: 'expo',
    sdk: 54,
    ui: true,
    deps: ['react-native-nitro-modules@0.37.2', 'react-native-gesture-handler@3.5.1'],
  },
];

export function selectEntries(entries, only) {
  if (!only) return entries;
  const picked = entries.filter((e) => e.id === only);
  if (!picked.length) throw new Error(`unknown entry ${only}`);
  return picked;
}

const REQUIRED = {
  core: [
    'package.json',
    'src/index.ts',
    'MontraCore.podspec',
    'android/build.gradle',
    'app.plugin.js',
    'plugin/index.js',
    /^nitrogen\/generated\/ios\/.+\.rb$/,
    /^android\/src\/main\/.+\.kt$/,
    /^ios\/.+\.swift$/,
  ],
  ui: ['package.json', 'src/index.ts'],
};

export function packProblems(pkg, files) {
  const missing = REQUIRED[pkg]
    .filter((need) => !files.some((f) => (typeof need === 'string' ? f === need : need.test(f))))
    .map((need) => `missing ${need}`);
  const unexpected = files.filter((f) => /__tests__|(^|\/)fixtures\//.test(f)).map((f) => `unexpected ${f}`);
  return [...missing, ...unexpected];
}

const freeGb = () => {
  const s = statfsSync('/');
  return (s.bavail * s.bsize) / 1e9;
};

const sh = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1' } });

function pack(out) {
  const tarballs = {};
  for (const pkg of ['core', 'ui']) {
    const dir = join(REPO, 'packages', pkg);
    const [info] = JSON.parse(
      execFileSync('npm', ['pack', '--json', '--pack-destination', out], { cwd: dir }),
    );
    const problems = packProblems(
      pkg,
      info.files.map((f) => f.path),
    );
    if (problems.length)
      throw new Error(`pack: contents of @react-native-montra/${pkg}: ${problems.join(', ')}`);
    tarballs[pkg] = join(out, info.filename);
  }
  return tarballs;
}

const APP_RN = (ui) => `import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
${ui ? "import { GestureHandlerRootView } from 'react-native-gesture-handler';\nimport { VideoEditor } from '@react-native-montra/ui';\n" : ''}import { runSmoke } from './smoke';

const HOST = Platform.OS === 'android' ? 'http://10.0.2.2:8099' : 'http://localhost:8099';

async function download(file: string): Promise<string> {
  const path = ReactNativeBlobUtil.fs.dirs.DocumentDir + '/' + file;
  await ReactNativeBlobUtil.config({ path }).fetch('GET', HOST + '/' + file);
  return 'file://' + path;
}

export default function App() {
  const [status, setStatus] = useState('Running smoke…');
  const [video, setVideo] = useState<string>();
  useEffect(() => {
    (async () => {
      const v = await download('quadrants_1280x720_3s.mp4');
      const line = await runSmoke(v, await download('img_quadrants_1200x800.jpg'));
      console.log(line);
      setStatus(line);
      setVideo(v);
    })().catch((e) => console.log('MONTRA_SMOKE fail SETUP ' + String(e)));
  }, []);
  const body = (
    <View style={{ flex: 1, paddingTop: 60, backgroundColor: '#000' }}>
      <Text style={{ color: '#fff' }}>{status}</Text>
      ${ui ? '{video && <VideoEditor source={video} onDone={() => {}} />}' : '{video ? null : null}'}
    </View>
  );
  return ${ui ? '<GestureHandlerRootView style={{ flex: 1 }}>{body}</GestureHandlerRootView>' : 'body'};
}
`;

function createApp(entry, dir, tarballs) {
  const app = join(dir, 'MatrixApp');
  const tars = [
    `@react-native-montra/core@file:${tarballs.core}`,
    ...(entry.ui ? [`@react-native-montra/ui@file:${tarballs.ui}`] : []),
  ];
  if (entry.kind === 'rn') {
    sh(
      `npx --yes @react-native-community/cli@latest init MatrixApp --version ${entry.rn} --skip-install --skip-git-init --pm npm`,
      dir,
    );
    sh(`npm install ${[...tars, ...entry.deps, 'react-native-blob-util@1.2.0'].join(' ')}`, app);
    writeFileSync(join(app, 'App.tsx'), APP_RN(entry.ui));
    if (entry.ui)
      writeFileSync(
        join(app, 'babel.config.js'),
        "module.exports = { presets: ['module:@react-native/babel-preset'], plugins: ['react-native-worklets/plugin'] };\n",
      );
    sh('bundle install && bundle exec pod install', join(app, 'ios'));
  } else {
    sh(
      `npx --yes create-expo-app@latest MatrixApp --template blank-typescript@sdk-${entry.sdk} --no-install`,
      dir,
    );
    sh(`npm install`, app);
    sh(
      `npx expo install expo-dev-client expo-asset react-native-reanimated react-native-worklets react-native-gesture-handler`,
      app,
    );
    sh(`npm install ${[...tars, ...entry.deps].join(' ')}`, app);
    for (const f of ['App.tsx', 'assets.d.ts', 'assets/clip.mp4', 'assets/photo.jpg'])
      cpSync(join(REPO, 'example-expo', f), join(app, f));
    const config = JSON.parse(readFileSync(join(app, 'app.json'), 'utf8'));
    config.expo.plugins = [...(config.expo.plugins ?? []), '@react-native-montra/core'];
    config.expo.ios = { ...config.expo.ios, bundleIdentifier: 'com.montra.matrix' };
    config.expo.android = { ...config.expo.android, package: 'com.montra.matrix' };
    writeFileSync(join(app, 'app.json'), JSON.stringify(config, null, 2));
  }
  cpSync(join(REPO, 'example-expo/smoke.ts'), join(app, 'smoke.ts'));
  return app;
}

// RN logs console.log at the info level, which `log stream` hides unless asked for.
export const loggerCommand = (platform, logPath) =>
  platform === 'ios'
    ? `xcrun simctl spawn booted log stream --level debug --predicate 'eventMessage CONTAINS "MONTRA_SMOKE"' > ${logPath}`
    : `adb logcat -c && adb logcat -s ReactNativeJS:V > ${logPath}`;

// Detached process groups (Metro, log readers) outlive us unless killed, also on Ctrl-C.
const children = new Set();
function killGroup(p) {
  children.delete(p);
  try {
    process.kill(-p.pid);
  } catch {
    // already exited
  }
}

async function smoke(entry, app, platform) {
  const logPath = join(app, `smoke-${platform}.log`);
  const metro = spawn(
    'npx',
    entry.kind === 'expo' ? ['expo', 'start', '--dev-client', '--port', '8081'] : ['react-native', 'start'],
    { cwd: app, stdio: 'ignore', detached: true },
  );
  const log = spawn('sh', ['-c', loggerCommand(platform, logPath)], { detached: true, stdio: 'ignore' });
  children.add(metro).add(log);
  try {
    if (platform === 'android') sh('adb reverse tcp:8081 tcp:8081 && adb reverse tcp:8099 tcp:8099', app);
    if (entry.kind === 'expo') sh(`npx expo run:${platform} --no-bundler`, app);
    else
      sh(
        platform === 'ios'
          ? 'npx react-native run-ios --no-packager'
          : 'npx react-native run-android --no-packager',
        app,
      );
    for (let i = 0; i < 120; i++) {
      const line = readFileSync(logPath, 'utf8').match(/MONTRA_SMOKE .*/)?.[0];
      if (line) return line;
      await sleep(1000);
    }
    return 'MONTRA_SMOKE fail TIMEOUT';
  } finally {
    for (const p of [metro, log]) killGroup(p);
  }
}

// Only the matrix app's own Xcode build folders: other projects' DerivedData stays.
function removeDerivedData() {
  const root = join(process.env.HOME, 'Library/Developer/Xcode/DerivedData');
  if (!existsSync(root)) return;
  for (const d of readdirSync(root))
    if (d.startsWith('MatrixApp-')) rmSync(join(root, d), { recursive: true, force: true });
}

function writeReport(rows) {
  const table = [
    '| entry | iOS | Android |',
    '|---|---|---|',
    ...rows.map((r) => `| \`${r.id}\` | ${r.ios ?? '—'} | ${r.android ?? '—'} |`),
  ].join('\n');
  const text = readFileSync(REPORT, 'utf8');
  writeFileSync(
    REPORT,
    text.replace(
      /<!-- matrix:start -->[\s\S]*<!-- matrix:end -->/,
      `<!-- matrix:start -->\n${table}\n<!-- matrix:end -->`,
    ),
  );
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const platforms = arg('--platform') ? [arg('--platform')] : ['ios', 'android'];
  const entries = selectEntries(ENTRIES, arg('--only'));
  const work = mkdtempSync(join(tmpdir(), 'montra-matrix-'));
  const fixtures = spawn(
    'node',
    [join(REPO, 'scripts/fixture-server.mjs'), join(REPO, 'fixtures/generated'), '8099'],
    {
      stdio: 'ignore',
    },
  );
  const rows = [];
  let failed = false;
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      for (const p of [...children]) killGroup(p);
      fixtures.kill();
      rmSync(work, { recursive: true, force: true });
      removeDerivedData();
      process.exit(130);
    });
  try {
    const tarballs = pack(work);
    for (const entry of entries) {
      const free = freeGb();
      if (!canRun(free)) {
        console.error(`✗ ${entry.id}: ${free.toFixed(0)} GB free, needs ${FLOOR_GB + PEAK_GB} GB; stopping`);
        failed = true;
        break;
      }
      const dir = mkdtempSync(join(work, `${entry.id}-`));
      const row = { id: entry.id };
      let current = platforms[0];
      try {
        const app = createApp(entry, dir, tarballs);
        for (const platform of platforms) {
          current = platform;
          const line = await smoke(entry, app, platform);
          console.log(`${entry.id} ${platform}: ${line}`);
          row[platform] = line.startsWith('MONTRA_SMOKE ok')
            ? 'pass'
            : `fail: ${line.replace('MONTRA_SMOKE fail ', '')}`;
          failed ||= !line.startsWith('MONTRA_SMOKE ok');
        }
      } catch (e) {
        row[current] = `fail: ${String(e.message).split('\n')[0]}`;
        failed = true;
      } finally {
        rmSync(dir, { recursive: true, force: true });
        removeDerivedData();
        rows.push(row);
      }
    }
  } finally {
    fixtures.kill();
    rmSync(work, { recursive: true, force: true });
  }
  if (rows.length) writeReport(rows);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
