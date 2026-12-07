import * as GestureHandler from 'react-native-gesture-handler';

type PanHook = typeof GestureHandler.usePanGesture;

// Gesture Handler 2 has no hook API; without this check the first editor render throws "usePanGesture is not a function".
export function requireGestureHandler3(module: { usePanGesture?: unknown }): PanHook {
  if (typeof module.usePanGesture !== 'function')
    throw new Error(
      '@react-native-montra/ui needs react-native-gesture-handler >= 3 (hook API). See docs/operations/02_compatibility.md in the Montra repo.',
    );
  return module.usePanGesture as PanHook;
}

export const usePanGesture: PanHook = (config) => requireGestureHandler3(GestureHandler)(config);

type PinchHook = typeof GestureHandler.usePinchGesture;

export const usePinchGesture: PinchHook = (config) => {
  requireGestureHandler3(GestureHandler);
  return GestureHandler.usePinchGesture(config);
};
