import {
  androidEmulator,
  androidPlatform,
  physicalAndroidDevice,
} from '@react-native-harness/platform-android';
import { applePlatform, appleSimulator } from '@react-native-harness/platform-apple';

export default {
  entryPoint: './index.js',
  appRegistryComponentName: 'MontraExample',
  runners: [
    applePlatform({
      name: 'ios',
      device: appleSimulator(process.env.DEVICE_MODEL ?? 'iPhone 17 Pro', process.env.IOS_VERSION ?? '26.2'),
      bundleId: 'com.montra.example',
    }),
    androidPlatform({
      name: 'android',
      device: androidEmulator(process.env.AVD_NAME ?? 'Medium_Phone'),
      bundleId: 'com.montra.example',
    }),
    // A USB phone, e.g. ANDROID_DEVICE=samsung:SM-G998B; scripts/native-test.sh android-device.
    androidPlatform({
      name: 'android-device',
      device: physicalAndroidDevice(...(process.env.ANDROID_DEVICE ?? ':').split(':')),
      bundleId: 'com.montra.example',
    }),
  ],
  defaultRunner: 'ios',
  // Native media work (downloads, the 10-minute fixture) is far slower than unit tests.
  testTimeout: 600000,
  bridgeTimeout: 300000,
  // Auto-accepts Photos and other system prompts so library-source tests run unattended.
  permissions: true,
};
