import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

// Android back: `handler` returns true when it handled the press; otherwise the app's own handling runs.
export function useBackHandler(handler: () => boolean, enabled = true) {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => latest.current());
    return () => subscription.remove();
  }, [enabled]);
}
