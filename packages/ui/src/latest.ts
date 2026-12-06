// Runs `job` one call at a time; calls made meanwhile collapse into the newest, and only the newest
// call's result is delivered. Errors of superseded calls are dropped; `discard` receives results
// that were superseded or arrived after cancel.
export function latestOnly<A, R>(
  job: (arg: A) => Promise<R>,
  deliver: (result: R) => void,
  fail?: (e: unknown) => void,
  discard?: (result: R) => void,
) {
  let running = false;
  let pending: { arg: A } | undefined;
  let seq = 0;
  let cancelled = false;

  const next = () => {
    if (!pending || cancelled) return;
    const { arg } = pending;
    pending = undefined;
    running = true;
    const mine = ++seq;
    job(arg)
      .then(
        (r) => {
          if (!cancelled && mine === seq && !pending) deliver(r);
          else discard?.(r);
        },
        (e) => {
          if (!cancelled && mine === seq && !pending) fail?.(e);
        },
      )
      .finally(() => {
        running = false;
        next();
      });
  };

  const run = (arg: A) => {
    pending = { arg };
    if (!running) next();
  };
  run.cancel = () => {
    cancelled = true;
  };
  // Drops the pending call and makes the running one's result stale.
  run.stale = () => {
    pending = undefined;
    seq++;
  };
  return run;
}
