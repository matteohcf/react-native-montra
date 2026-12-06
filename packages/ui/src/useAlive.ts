import { useEffect, useState } from 'react';

// False once unmounted, so late async results are dropped. A getter, not a ref: it is safe to call during
// render (slots), and StrictMode's second mount revives it.
export function useAlive(): () => boolean {
  const [state] = useState(() => {
    let alive = true;
    return {
      get: () => alive,
      mount: () => {
        alive = true;
        return () => void (alive = false);
      },
    };
  });
  useEffect(() => state.mount(), [state]);
  return state.get;
}
