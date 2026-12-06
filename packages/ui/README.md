# @montra/ui

Ready-made, customizable video and photo editors for React Native, on top of [`@montra/core`](https://www.npmjs.com/package/@montra/core): `<VideoEditor>`, `<ImageEditor>`, `<ImageCropper>`, `<CarouselEditor>`, plus the building blocks to make your own.

```sh
yarn add @montra/core @montra/ui react-native-nitro-modules \
  react-native-reanimated react-native-worklets react-native-gesture-handler \
  react-native-safe-area-context react-native-svg
```

```tsx
import { VideoEditor } from '@montra/ui';

<VideoEditor source={uri} maxDurationMs={30_000} onDone={({ uri }) => upload(uri)} />
```

Docs, recipes and screenshots: [github.com/matteohcf/react-native-montra](https://github.com/matteohcf/react-native-montra).

MIT
