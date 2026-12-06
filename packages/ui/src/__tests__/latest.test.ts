import { latestOnly } from '../latest';

describe('latestOnly', () => {
  it('runs one job at a time and only the newest pending one', async () => {
    const calls: number[] = [];
    const results: number[] = [];
    const resolvers: (() => void)[] = [];
    const run = latestOnly(
      (n: number) =>
        new Promise<number>((resolve) => {
          calls.push(n);
          resolvers.push(() => resolve(n * 10));
        }),
      (r) => results.push(r),
    );
    for (let i = 1; i <= 10; i++) run(i);
    expect(calls).toEqual([1]);
    resolvers.shift()!();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([1, 10]);
    resolvers.shift()!();
    await new Promise<void>((r) => setTimeout(r, 0));
    // The first result is stale by then: only the newest is delivered.
    expect(results).toEqual([100]);
  });

  it('drops results after cancel', async () => {
    const results: number[] = [];
    const run = latestOnly(
      async (n: number) => n,
      (r) => results.push(r),
    );
    run(1);
    run.cancel();
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(results).toEqual([]);
  });
});
