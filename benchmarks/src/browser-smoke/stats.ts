/** Percentiles, and the memory-growth check, of the browser harness. */

export const round = (value: number, digits = 2): number => Number(value.toFixed(digits));

export interface Summary {
  readonly count: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly maxMs: number;
}

export function summarize(samples: readonly number[]): Summary {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (p: number): number =>
    sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1))] ?? 0;
  return {
    count: sorted.length,
    p50Ms: round(at(50), 3),
    p95Ms: round(at(95), 3),
    p99Ms: round(at(99), 3),
    maxMs: round(sorted.at(-1) ?? 0, 3),
  };
}

/** Growth below this share of the settled value is noise. */
const NOISE_SHARE = 0.05;
/** ... and so is growth below this, which matters for small pages. */
const NOISE_BYTES = 1024 * 1024;

export interface Growth {
  /** Memory after each block of the same requests. */
  readonly bytesPerBlock: readonly number[];
  /** From the end of the second block to the end of the last. */
  readonly growthBytes: number;
  readonly toleratedBytes: number;
  readonly unbounded: boolean;
}

/**
 * Whether memory keeps growing while the same requests repeat. The first two blocks fill the
 * caches (the document store keeps up to `docStoreCacheBytes`), so growth counts from the end
 * of the second. It is unbounded when it is above the noise **and** still going on in the
 * second half of the remaining blocks: a cache that fills late levels off, a leak does not.
 */
export function memoryGrowth(bytesPerBlock: readonly number[]): Growth {
  if (bytesPerBlock.length < 5) throw new Error('memoryGrowth needs at least 5 blocks');
  const settled = bytesPerBlock.slice(1);
  const start = settled[0] ?? 0;
  const middle = settled[Math.floor((settled.length - 1) / 2)] ?? 0;
  const end = settled.at(-1) ?? 0;
  const toleratedBytes = Math.round(Math.max(NOISE_BYTES, start * NOISE_SHARE));
  return {
    bytesPerBlock,
    growthBytes: end - start,
    toleratedBytes,
    unbounded: end - start > toleratedBytes && end - middle > toleratedBytes / 2,
  };
}
