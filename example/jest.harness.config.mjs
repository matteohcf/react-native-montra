// MONTRA_BENCH=1 runs only the benchmarks, MONTRA_STRESS=1 only the heavy-media stress suite.
// Both stay out of the regular suite and `yarn ci`.
const only = process.env.MONTRA_BENCH
  ? 'benchmark.harness.ts'
  : process.env.MONTRA_STRESS
    ? 'stress.harness.tsx'
    : undefined;

export default {
  preset: 'react-native-harness',
  testMatch: only
    ? [`<rootDir>/__tests__/**/${only}`]
    : ['<rootDir>/__tests__/**/*.harness.{ts,tsx}', '!**/benchmark.harness.ts', '!**/stress.harness.tsx'],
};
