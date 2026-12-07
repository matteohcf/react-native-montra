# @react-native-montra/core

Headless video and photo editing engine for React Native: trim, crop, rotate, straighten, speed, adjust, compress, thumbnails and export on the platform encoders (AVFoundation, Media3). No FFmpeg, New Architecture only.

```sh
yarn add @react-native-montra/core react-native-nitro-modules
```

```ts
import { compressVideo } from '@react-native-montra/core';

const { uri: upload } = await compressVideo(uri, { maxDimension: 1920 }).promise;
```

Editor UI: [`@react-native-montra/ui`](https://www.npmjs.com/package/@react-native-montra/ui). Docs, recipes and examples: [github.com/matteohcf/react-native-montra](https://github.com/matteohcf/react-native-montra).

MIT
