import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'examples/*/test/**/*.test.ts',
      'benchmarks/test/**/*.test.ts',
      // Tests of the repository scripts (M5 S2: package and licence checks).
      'scripts/test/**/*.test.ts',
    ],
    // Determinism and benchmark-style tests build real indexes; keep generous timeouts.
    testTimeout: 60_000,
  },
});
