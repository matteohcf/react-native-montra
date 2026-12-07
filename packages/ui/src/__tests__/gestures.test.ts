import { requireGestureHandler3 } from '../gestures';

describe('gestures', () => {
  test('Gesture Handler 2 fails with an actionable error', () => {
    expect(() => requireGestureHandler3({})).toThrow(
      /@react-native-montra\/ui needs react-native-gesture-handler >= 3/,
    );
  });

  test('Gesture Handler 3 passes its hook through', () => {
    const usePanGesture = () => ({});
    expect(requireGestureHandler3({ usePanGesture })).toBe(usePanGesture);
  });
});
