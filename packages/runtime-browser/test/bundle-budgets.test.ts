/**
 * The approved M3 bundle budgets (TD-28 M3-D11, amended 2026-12-11). This pins the values
 * and the policy the size report records. It does not gate on sizes: the authoritative size
 * check is `pnpm bundle-size` in the Ubuntu Node 24 CI job (T5).
 */
import { describe, expect, it } from 'vitest';

import {
  BUDGET_POLICY,
  BUDGETS,
  BUNDLE_SETTINGS,
  GZIP_LEVEL,
} from '../../../scripts/build-runtime-browser.ts';

describe('M3 bundle budgets', () => {
  it('are the approved values, in gzip bytes', () => {
    expect(BUDGETS).toEqual({ worker: 22_000, fallback: 21_500, clientInitial: 6_750 });
  });

  it('are measured with the approved settings', () => {
    expect(BUNDLE_SETTINGS).toEqual({
      bundle: true,
      minify: true,
      format: 'esm',
      target: 'es2022',
      platform: 'browser',
    });
    expect(GZIP_LEVEL).toBe(9);
  });

  it('carry the policy: M3 budgets, reviewed at M5, never raised to absorb an overrun', () => {
    expect(BUDGET_POLICY).toMatch(/M3 budgets/);
    expect(BUDGET_POLICY).toMatch(/reviewed again at M5/);
    expect(BUDGET_POLICY).toMatch(/separate review and approval/);
  });
});
