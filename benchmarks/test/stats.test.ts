import { describe, expect, it } from 'vitest';

import { memoryGrowth, summarize } from '../src/browser-smoke/stats.ts';

const MiB = 1024 * 1024;

describe('memoryGrowth', () => {
  it('accepts a cache that fills in the first blocks', () => {
    expect(memoryGrowth([20, 28, 28.2, 28.1, 28.3, 28.2].map((m) => m * MiB)).unbounded).toBe(
      false,
    );
  });

  it('accepts a cache that fills late and then levels off', () => {
    expect(memoryGrowth([20, 24, 30, 30.1, 30, 30.2].map((m) => m * MiB)).unbounded).toBe(false);
  });

  it('reports steady growth', () => {
    const growth = memoryGrowth([20, 22, 24, 26, 28, 30].map((m) => m * MiB));
    expect(growth.unbounded).toBe(true);
    expect(growth.growthBytes).toBe(8 * MiB);
  });

  it('needs enough blocks to tell the two apart', () => {
    expect(() => memoryGrowth([1, 2, 3, 4])).toThrow(/at least 5/);
  });
});

describe('summarize', () => {
  it('uses the nearest rank', () => {
    const samples = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(summarize(samples)).toEqual({ count: 100, p50Ms: 50, p95Ms: 95, p99Ms: 99, maxMs: 100 });
  });
});
