/**
 * Playwright configuration for the runtime-browser suites (TD-13, TD-28 M3-D12): the built
 * standalone runtime in real Chromium, Firefox, and WebKit, against the in-house
 * fault-injecting server. Run from the repository root with `pnpm test:e2e`, which builds
 * first. Not part of `pnpm verify`: browsers are installed separately
 * (`pnpm exec playwright install chromium firefox webkit`), and the CI job arrives in S11.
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
  reporter: [['list']],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
