export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Polls until read() returns a value.
export function waitFor<T>(read: () => T | undefined, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const value = read();
      if (value !== undefined) return resolve(value);
      if (Date.now() - start > timeoutMs) return reject(new Error('timed out'));
      setTimeout(tick, 50);
    };
    tick();
  });
}
