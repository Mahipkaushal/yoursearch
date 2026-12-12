/**
 * Playwright configuration for examples/basic (T-E1, T-E2): the built example page, served
 * by its own static server (scripts/serve.ts), in Chromium, Firefox, and WebKit. Run from
 * the repository root with `pnpm test:e2e`, which builds the workspace first; the global
 * setup then builds the example. Not part of `pnpm verify` (browsers are installed
 * separately); CI runs it on Linux in the "browsers" job of .github/workflows/ci-matrix.yml.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  outputDir: './test-results',
  fullyParallel: true,
  // No retries: a flaky browser test is a finding, not something to absorb.
  retries: 0,
  forbidOnly: process.env.CI !== undefined,
  // In CI, the github reporter also turns failures into check annotations, which are public.
  reporter: process.env.CI === undefined ? [['list']] : [['list'], ['github']],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
