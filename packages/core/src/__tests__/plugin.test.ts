import plugin from '../../plugin';

const { applyPhotosPermission, raiseGradleProperties, raisePodfileProperties } = plugin;

type Item = { type: 'property'; key: string; value: string } | { type: 'comment'; value: string };
const prop = (key: string, value: string): Item => ({ type: 'property', key, value });
const valueOf = (items: Item[], key: string) =>
  items.filter((i) => i.type === 'property' && i.key === key).map((i) => i.value);

describe('plugin', () => {
  test('plugin: raises low values', () => {
    const gradle = raiseGradleProperties([
      prop('android.compileSdkVersion', '35'),
      prop('android.minSdkVersion', '23'),
    ]);
    expect(valueOf(gradle, 'android.compileSdkVersion')).toEqual(['36']);
    expect(valueOf(gradle, 'android.minSdkVersion')).toEqual(['24']);
    expect(raisePodfileProperties({ 'ios.deploymentTarget': '15.0' })['ios.deploymentTarget']).toBe('15.1');
  });

  test('plugin: keeps the template values when unset', () => {
    // Expo templates set their own, higher floors when the property is missing (SDK 58: compileSdk 37,
    // iOS 16.4); writing ours would lower them.
    const items: Item[] = [{ type: 'comment', value: 'x' }];
    expect(raiseGradleProperties(items)).toEqual(items);
    expect(raisePodfileProperties({})).toEqual({});
  });

  test('plugin: never lowers', () => {
    const gradle = raiseGradleProperties([
      prop('android.compileSdkVersion', '37'),
      prop('android.minSdkVersion', '26'),
    ]);
    expect(valueOf(gradle, 'android.compileSdkVersion')).toEqual(['37']);
    expect(valueOf(gradle, 'android.minSdkVersion')).toEqual(['26']);
    expect(raisePodfileProperties({ 'ios.deploymentTarget': '16.0' })['ios.deploymentTarget']).toBe('16.0');
    expect(raisePodfileProperties({ 'ios.deploymentTarget': '15.10' })['ios.deploymentTarget']).toBe('15.10');
  });

  test('plugin: idempotent', () => {
    const once = raiseGradleProperties([prop('android.minSdkVersion', '21')]);
    const twice = raiseGradleProperties(once);
    expect(twice).toEqual(once);
    expect(valueOf(twice, 'android.minSdkVersion')).toEqual(['24']);
    const pods = raisePodfileProperties({ 'ios.deploymentTarget': '13.4' });
    expect(raisePodfileProperties(pods)).toEqual(pods);
  });

  test('photosPermission', () => {
    const key = 'NSPhotoLibraryUsageDescription';
    expect(applyPhotosPermission({}, 'Pick videos')[key]).toBe('Pick videos');
    expect(applyPhotosPermission({}, false)).toEqual({});
    expect(applyPhotosPermission({}, undefined)).toEqual({});
    expect(applyPhotosPermission({ [key]: 'Mine' }, 'Pick videos')[key]).toBe('Mine');
  });
});
