import { render as harnessRender } from 'react-native-harness';

// Slow CI emulators take seconds to mount an editor; the harness default is 1 s.
export const render: typeof harnessRender = (element, options) =>
  harnessRender(element, { timeout: 10_000, ...options });
