import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'examples/*/test/**/*.test.ts'],
    // Determinism and benchmark-style tests build real indexes; keep generous timeouts.
    testTimeout: 60_000,
  },
});
