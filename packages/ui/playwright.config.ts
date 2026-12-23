/**
 * Playwright configuration for the ui suites (M4 planning review section 11.3): the built
 * React bindings in real Chromium, Firefox, and WebKit with React 19, plus the required
 * React 18.3 lane in Chromium (R-15, TD-29 M4-D4), which runs the tests tagged
 * `@react-18`. The test pages are bundled with esbuild once per run (e2e/global-setup.ts).
 * Needs `pnpm build` first, and browsers installed separately (`pnpm exec playwright install
 * chromium firefox webkit`).
 */
import { defineConfig, devices } from '@playwright/test';

import type { ReactLane } from './e2e/fixtures.ts';

export default defineConfig<{ reactLane: ReactLane }>({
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
    {
      name: 'chromium-react-18',
      use: { ...devices['Desktop Chrome'], reactLane: '18' },
      grep: /@react-18/,
    },
  ],
});
