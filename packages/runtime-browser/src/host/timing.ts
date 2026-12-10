/**
 * Load-phase User Timing measures (TD-28 M3-D14; planning review section 10.2).
 *
 * Each load phase records one `performance.measure` entry under a fixed name:
 * `yoursearch:manifest`, `yoursearch:index-fetch`, `yoursearch:verify`, `yoursearch:parse`,
 * and `yoursearch:open`. Names never contain query text, URLs, or other data. Inside a
 * Worker the entries appear in the Worker's own timeline.
 *
 * Internal and best effort: there is no public hook, and loading never depends on the
 * Performance API. Where it is missing, or a call throws, nothing is recorded.
 */

export type LoadPhase = 'manifest' | 'index-fetch' | 'verify' | 'parse' | 'open';

/** Start timing a phase. Call the returned function once the phase has completed. */
export function startPhase(phase: LoadPhase): () => void {
  const perf = performanceApi();
  if (perf === undefined) return noop;
  let start: number;
  try {
    start = perf.now();
  } catch {
    return noop;
  }
  return () => {
    try {
      perf.measure(`yoursearch:${phase}`, { start, end: perf.now() });
    } catch {
      // Best effort: an engine without measure options, or a full buffer.
    }
  };
}

function performanceApi(): Pick<Performance, 'now' | 'measure'> | undefined {
  // The DOM types declare `performance` as always present; some contexts lack it.
  const perf = (globalThis as { performance?: Partial<Performance> }).performance;
  return typeof perf?.now === 'function' && typeof perf.measure === 'function'
    ? (perf as Pick<Performance, 'now' | 'measure'>)
    : undefined;
}

function noop(): void {
  // Nothing to record.
}
