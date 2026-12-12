/**
 * The in-page part of the browser smoke-performance harness (run-browser-smoke.ts). Served
 * as /bench.js with its types stripped by esbuild. It loads the built standalone client from
 * /runtime/client.js and uses only the public API of @yoursearch/runtime-browser.
 *
 * Times are `performance.now()` differences in the page, so in the Worker mode they include
 * the Worker round trip. Their resolution is the browser's timer resolution in a
 * cross-origin-isolated page. Load-phase measures and resource timings belong to the context
 * that did the loading: this page in the main-thread mode (`timeline()` here), the Worker in
 * the Worker mode (the runner reads those from the Worker).
 */
import type { SearchRequest, SuggestRequest } from '@yoursearch/core';

import type * as Api from '../../../packages/runtime-browser/src/index.ts';

const api = (await import(new URL('/runtime/client.js', location.href).href)) as typeof Api;

export interface LoadSpec {
  readonly manifestUrl: string;
  readonly mode: 'worker' | 'main-thread';
  /** The first search, timed from just before `preload()` (time to first result). */
  readonly first: SearchRequest;
}

export interface LoadResult {
  readonly state: unknown;
  /** From just before `preload()` until it settles. */
  readonly loadMs: number;
  /** From just before `preload()` until the first search resolves. */
  readonly timeToFirstResultMs: number;
  readonly firstSearchTotal: number;
  readonly crossOriginIsolated: boolean;
}

export interface QuerySpec {
  readonly searches: ReadonlyArray<{ readonly category: string; readonly request: SearchRequest }>;
  readonly suggestions: ReadonlyArray<{
    readonly category: string;
    readonly request: SuggestRequest;
  }>;
  readonly warmupPasses: number;
  readonly measuredPasses: number;
}

export interface QueryResult {
  readonly timings: ReadonlyArray<{ readonly category: string; readonly ms: number }>;
  readonly failures: number;
}

export interface ResourceRecord {
  readonly name: string;
  readonly transferSize: number;
  readonly encodedBodySize: number;
  readonly decodedBodySize: number;
  readonly duration: number;
}

export interface Timeline {
  readonly measures: ReadonlyArray<{ readonly name: string; readonly duration: number }>;
  readonly resources: readonly ResourceRecord[];
}

let client: Api.SearchClient | undefined;

function current(): Api.SearchClient {
  if (client === undefined) throw new Error('load() first');
  return client;
}

const bench = {
  async load(spec: LoadSpec): Promise<LoadResult> {
    client?.destroy();
    client = api.createSearchClient({
      manifestUrl: spec.manifestUrl,
      ...(spec.mode === 'main-thread' ? { worker: false as const } : {}),
    });
    const start = performance.now();
    await client.preload();
    const loadMs = performance.now() - start;
    const first = await client.search(spec.first);
    return {
      state: client.state,
      loadMs,
      timeToFirstResultMs: performance.now() - start,
      firstSearchTotal: first.total,
      crossOriginIsolated: globalThis.crossOriginIsolated,
    };
  },

  /** Every request in turn (latest-wins would supersede concurrent ones); warm-up passes first. */
  async queries(spec: QuerySpec): Promise<QueryResult> {
    const searchClient = current();
    const timings: Array<{ category: string; ms: number }> = [];
    let failures = 0;
    for (let pass = 0; pass < spec.warmupPasses + spec.measuredPasses; pass++) {
      const measured = pass >= spec.warmupPasses;
      const run = async (category: string, call: () => Promise<unknown>): Promise<void> => {
        const t0 = performance.now();
        try {
          await call();
          if (measured) timings.push({ category, ms: performance.now() - t0 });
        } catch {
          failures += 1;
        }
      };
      for (const { category, request } of spec.searches) {
        await run(category, () => searchClient.search(request));
      }
      for (const { category, request } of spec.suggestions) {
        await run(category, () => searchClient.suggest(request));
      }
    }
    return { timings, failures };
  },

  /** Load-phase measures and corpus resource timings of this page (main-thread mode). */
  timeline(): Timeline {
    return {
      measures: performance
        .getEntriesByType('measure')
        .filter((e) => e.name.startsWith('yoursearch:'))
        .map((e) => ({ name: e.name, duration: e.duration })),
      resources: (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
        .filter((e) => new URL(e.name).pathname.startsWith('/corpus/'))
        .map((e) => ({
          name: new URL(e.name).pathname,
          transferSize: e.transferSize,
          encodedBodySize: e.encodedBodySize,
          decodedBodySize: e.decodedBodySize,
          duration: e.duration,
        })),
    };
  },

  /**
   * `performance.measureUserAgentSpecificMemory()`: the whole agent (this page and its
   * Worker). Only Chromium has it, and only in cross-origin-isolated pages; `null` elsewhere, and
   * `{ refused }` when the browser refuses the call.
   */
  async steadyMemory(): Promise<unknown> {
    const measure = (
      performance as Performance & { measureUserAgentSpecificMemory?: () => Promise<unknown> }
    ).measureUserAgentSpecificMemory;
    if (typeof measure !== 'function' || !globalThis.crossOriginIsolated) return null;
    try {
      return await measure.call(performance);
    } catch (error) {
      return { refused: String(error) };
    }
  },

  destroy(): void {
    client?.destroy();
    client = undefined;
  },
};

export type Bench = typeof bench;

declare global {
  interface Window {
    bench: Bench;
  }
}

window.bench = bench;
