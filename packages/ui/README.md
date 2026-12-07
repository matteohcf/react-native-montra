# @react-native-montra/ui

Ready-made, customizable video and photo editors for React Native, on top of [`@react-native-montra/core`](https://www.npmjs.com/package/@react-native-montra/core): `<VideoEditor>`, `<ImageEditor>`, `<ImageCropper>`, `<CarouselEditor>`, plus the building blocks to make your own.

```sh
yarn add @react-native-montra/core @react-native-montra/ui react-native-nitro-modules \
  react-native-reanimated react-native-worklets react-native-gesture-handler \
  react-native-safe-area-context react-native-svg
```

```tsx
import { VideoEditor } from '@react-native-montra/ui';

<VideoEditor source={uri} maxDurationMs={30_000} onDone={({ uri }) => upload(uri)} />
```

Docs, recipes and screenshots: [github.com/matteohcf/react-native-montra](https://github.com/matteohcf/react-native-montra).

MIT
