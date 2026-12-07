// Expo config plugin: lifts the app's native floors to what @react-native-montra/core needs (Media3 needs compileSdk 36).
const GRADLE_FLOORS = { 'android.compileSdkVersion': 36, 'android.minSdkVersion': 24 };
const IOS_DEPLOYMENT_TARGET = '15.1';

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function raiseGradleProperties(items) {
  const out = items.map((item) => {
    const floor = item.type === 'property' ? GRADLE_FLOORS[item.key] : undefined;
    return floor && !(Number(item.value) >= floor) ? { ...item, value: String(floor) } : item;
  });
  for (const [key, floor] of Object.entries(GRADLE_FLOORS)) {
    if (!out.some((i) => i.type === 'property' && i.key === key))
      out.push({ type: 'property', key, value: String(floor) });
  }
  return out;
}

function raisePodfileProperties(props) {
  const current = props['ios.deploymentTarget'];
  return current && compareVersions(current, IOS_DEPLOYMENT_TARGET) >= 0
    ? props
    : { ...props, 'ios.deploymentTarget': IOS_DEPLOYMENT_TARGET };
}

function applyPhotosPermission(plist, value) {
  if (!value || plist.NSPhotoLibraryUsageDescription) return plist;
  return { ...plist, NSPhotoLibraryUsageDescription: value };
}

function withMontra(config, props) {
  // Resolved from the app: in a monorepo, core's real path has no `expo` next to it.
  const from = config._internal?.projectRoot ?? process.cwd();
  const { createRunOncePlugin, withGradleProperties, withInfoPlist, withPodfileProperties } = require(
    require.resolve('expo/config-plugins', { paths: [from] }),
  );
  const plugin = (cfg, { photosPermission } = {}) => {
    cfg = withGradleProperties(cfg, (c) => ({ ...c, modResults: raiseGradleProperties(c.modResults) }));
    cfg = withPodfileProperties(cfg, (c) => ({ ...c, modResults: raisePodfileProperties(c.modResults) }));
    return withInfoPlist(cfg, (c) => ({
      ...c,
      modResults: applyPhotosPermission(c.modResults, photosPermission),
    }));
  };
  return createRunOncePlugin(plugin, '@react-native-montra/core')(config, props);
}

module.exports = Object.assign(withMontra, {
  raiseGradleProperties,
  raisePodfileProperties,
  applyPhotosPermission,
});
