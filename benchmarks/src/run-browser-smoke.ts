/**
 * Browser performance harness (M3, planning review section 10.2; extended in M5 S6, M5
 * planning review section 5.F). Not part of CI. It records labelled numbers from the machine
 * it runs on, never a capacity or a performance guarantee.
 *
 *   pnpm bench:browser                                  (builds first)
 *   node benchmarks/src/run-browser-smoke.ts [options]
 *
 *   --profile desktop|mobile   mobile: Chromium only, with 4x CPU throttling and the "Fast 4G"
 *                              network of Chrome DevTools, through CDP. Default desktop.
 *   --corpora a,b              see CORPUS_NAMES in browser-smoke/corpora.ts.
 *                              Default documentation,synthetic-1k.
 *   --browsers a,b             Default chromium,firefox,webkit (mobile: chromium).
 *   --modes a,b                Default worker,main-thread.
 *   --loads 5 --passes 4       Loads in fresh contexts; passes over the queries and words.
 *   --git-sha <sha>
 *
 * **Chromium does not slow Workers down.** `Emulation.setCPUThrottlingRate` works on pages
 * only; the network emulation reaches both. In the mobile profile, the search in a Worker
 * therefore runs at full speed, and its times are a lower bound. The main-thread mode, where
 * the search runs on the slowed page, shows what the search costs on a slow CPU. Each result
 * records the slowdown that was measured on the page and in a Worker (`calibration`).
 *
 * **Release blockers** (TD-31 open item 6) are functional failures only: a failed load, an
 * unexpected fallback, a crash, a failed search, or memory that keeps growing while the same
 * 100 searches repeat. They are listed in `functionalFailures`, and the process then exits
 * with 1. Times never fail a run.
 *
 * Writes one file per corpus:
 * benchmarks/results/<date>-<sha>-<platform>-node<major>-browser-<profile>-<corpus>.json.
 * Needs `pnpm build` and the Playwright browsers. Run nothing else at the same time.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';

import {
  buildCorpus,
  cli,
  CORPUS_NAMES,
  indexBytes,
  root,
  type Corpus,
  type CorpusName,
} from './browser-smoke/corpora.ts';
import type { LoadResult, QueryResult, Timeline } from './browser-smoke/page.ts';
import { buildSite, serve, standaloneDir, uiDir, type Site } from './browser-smoke/server.ts';
import { memoryGrowth, round, summarize } from './browser-smoke/stats.ts';
import type { UiSample } from './browser-smoke/ui-page.tsx';

const SCHEMA = 'yoursearch-browser-smoke/2';
const MiB = 1024 * 1024;
/** The client's default `maxIndexRawBytes`. */
const DEFAULT_MAX_INDEX_RAW_BYTES = 25 * MiB;
const CPU_SLOWDOWN = 4;
/** "Fast 4G" of Chrome DevTools (front_end/core/sdk/NetworkManager.ts), in bytes per second and ms. */
const FAST_4G = {
  offline: false,
  downloadThroughput: ((9 * 1000 * 1000) / 8) * 0.9,
  uploadThroughput: ((1.5 * 1000 * 1000) / 8) * 0.9,
  latency: 60 * 2.75,
};
const DEBOUNCE_MS = 120;
/** Time between two keys in the fast-typing measurement: shorter than the debounce. */
const FAST_TYPING_MS = 100;
const GROWTH_BLOCKS = 6;
const GROWTH_SEARCHES = 100;

const BROWSERS = { chromium, firefox, webkit } as const;
type BrowserName = keyof typeof BROWSERS;
const MODES = ['worker', 'main-thread'] as const;
type Mode = (typeof MODES)[number];
type Profile = 'desktop' | 'mobile';

const { values: args } = parseArgs({
  options: {
    profile: { type: 'string', default: 'desktop' },
    corpora: { type: 'string', default: 'documentation,synthetic-1k' },
    browsers: { type: 'string' },
    modes: { type: 'string', default: MODES.join(',') },
    loads: { type: 'string', default: '5' },
    passes: { type: 'string', default: '4' },
    'git-sha': { type: 'string' },
  },
});

function oneOf<T extends string>(value: string, allowed: readonly T[]): T {
  const found = allowed.find((candidate) => candidate === value);
  if (found === undefined) throw new Error(`"${value}" is not one of ${allowed.join(', ')}`);
  return found;
}
const listOf = <T extends string>(value: string, allowed: readonly T[]): T[] =>
  value.split(',').map((item) => oneOf(item, allowed));
function atLeast(name: string, value: string, minimum: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error(`--${name} must be an integer of at least ${String(minimum)}`);
  }
  return parsed;
}

const PROFILE: Profile = oneOf(args.profile, ['desktop', 'mobile']);
const CORPORA: CorpusName[] = listOf(args.corpora, CORPUS_NAMES);
const BROWSER_NAMES: BrowserName[] = listOf(
  args.browsers ?? (PROFILE === 'mobile' ? 'chromium' : 'chromium,firefox,webkit'),
  ['chromium', 'firefox', 'webkit'],
);
if (PROFILE === 'mobile' && BROWSER_NAMES.some((name) => name !== 'chromium')) {
  throw new Error('the mobile profile needs the DevTools Protocol: Chromium only');
}
const RUN_MODES: Mode[] = listOf(args.modes, MODES);
const LOADS = atLeast('loads', args.loads, 1);
const PASSES = atLeast('passes', args.passes, 2);

/** Explicitly unavailable, with the reason; never an estimate. */
interface Unavailable {
  readonly available: false;
  readonly reason: string;
}
const unavailable = (reason: string): Unavailable => ({ available: false, reason });

// ---------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------

/** A page in a fresh context, slowed down in the mobile profile. Problems go to `failures`. */
async function openPage(
  browser: Browser,
  url: string,
  ready: 'bench' | 'ui',
  where: string,
  failures: string[],
): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext(
    PROFILE === 'mobile' ? { viewport: { width: 390, height: 844 } } : {},
  );
  const page = await context.newPage();
  page.on('crash', () => failures.push(`${where}: the page crashed`));
  page.on('pageerror', (error) => failures.push(`${where}: uncaught ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(`${where}: console: ${message.text()}`);
  });
  if (PROFILE === 'mobile') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', FAST_4G);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
  }
  await page.goto(url);
  await page.waitForFunction((name) => name in window, ready);
  return { page, context };
}

/** The raised client limit an index over the defaults needs, or nothing. */
function raisedLimit(corpus: Corpus): { maxIndexRawBytes?: number } {
  const bytes = indexBytes(corpus);
  return bytes > DEFAULT_MAX_INDEX_RAW_BYTES
    ? { maxIndexRawBytes: Math.ceil(bytes / MiB) * MiB }
    : {};
}

/** A load has to end ready, verified, and where it was asked to run. */
function checkState(
  state: LoadResult['state'],
  mode: Mode,
  where: string,
  failures: string[],
): void {
  if (state.status !== 'ready') {
    failures.push(`${where}: not ready: ${JSON.stringify(state)}`);
  } else if (
    state.execution !== mode ||
    state.fallback !== undefined ||
    state.integrity !== 'verified'
  ) {
    failures.push(`${where}: unexpected fallback or integrity: ${JSON.stringify(state)}`);
  }
}

const spread = (samples: readonly number[]): Record<string, number> => {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    count: sorted.length,
    medianMs: round(sorted[Math.floor((sorted.length - 1) / 2)] ?? 0),
    minMs: round(sorted[0] ?? 0),
    maxMs: round(sorted.at(-1) ?? 0),
  };
};

// ---------------------------------------------------------------------------------------
// Runtime: load, queries, memory
// ---------------------------------------------------------------------------------------

/** What `bench.steadyMemory()` returns: a measurement, a refusal, or `null` (no API). */
type MemoryReading =
  | {
      bytes: number;
      breakdown: Array<{ bytes: number; attribution: Array<{ scope?: string }> }>;
    }
  | { refused: string }
  | null;

const readMemory = async (page: Page): Promise<MemoryReading> =>
  (await page.evaluate(() => window.bench.steadyMemory())) as MemoryReading;

/** Bytes per attribution scope (`Window`, `DedicatedWorkerGlobalScope`, ...). */
function byScope(reading: Extract<MemoryReading, { bytes: number }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const entry of reading.breakdown) {
    const scope =
      entry.attribution.length === 0
        ? 'unattributed'
        : [...new Set(entry.attribution.map((a) => a.scope ?? 'unknown'))].join('+');
    out[scope] = (out[scope] ?? 0) + entry.bytes;
  }
  return out;
}

/**
 * Main-thread JS heap during loading, Chromium only: V8 `usedSize` polled through CDP
 * (`Runtime.getHeapUsage`) as fast as the protocol answers. It is a sampled peak: allocations
 * between two samples can be missed. It covers the page's V8 heap only, not the Worker, not
 * array-buffer backing stores, not DOM memory. Polling costs time, so this is a load of its
 * own and gives no load time.
 */
async function peakHeap(page: Page, load: () => Promise<unknown>): Promise<Record<string, number>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  const usage = async (): Promise<number> => (await cdp.send('Runtime.getHeapUsage')).usedSize;
  const baseline = await usage();
  let peak = baseline;
  let samples = 0;
  // An object, so the type checker does not narrow the flag across the await below.
  const polling = { running: true };
  const poller = (async () => {
    while (polling.running) {
      peak = Math.max(peak, await usage());
      samples += 1;
    }
  })();
  const started = performance.now();
  await load();
  const elapsed = performance.now() - started;
  polling.running = false;
  await poller;
  await cdp.detach();
  return {
    baselineUsedBytes: baseline,
    peakUsedBytes: peak,
    peakAboveBaselineBytes: peak - baseline,
    samples,
    meanSampleIntervalMs: round(elapsed / Math.max(1, samples), 2),
  };
}

/** Load-phase measures and resource timings, from the context that loaded the index. */
async function readTimeline(page: Page, execution: Mode): Promise<Timeline | Unavailable> {
  if (execution === 'main-thread') return page.evaluate(() => window.bench.timeline());
  const [worker] = page.workers();
  if (worker === undefined) return unavailable('no Worker visible to Playwright');
  return worker.evaluate(() => ({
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
  }));
}

/** `count` searches, spread evenly over the query set (repeated when it is smaller). */
function sampleSearches(corpus: Corpus, count: number): Corpus['searches'] {
  const step = Math.max(1, corpus.searches.length / count);
  return Array.from({ length: count }, (_, i) => {
    const search = corpus.searches[Math.floor(i * step) % corpus.searches.length];
    if (search === undefined) throw new Error('the corpus has no searches');
    return search;
  });
}

async function runRuntime(
  browserName: BrowserName,
  browser: Browser,
  origin: string,
  corpus: Corpus,
  mode: Mode,
  failures: string[],
): Promise<Record<string, unknown>> {
  const where = `${browserName} ${corpus.name} ${mode}`;
  const isChromium = browserName === 'chromium';
  const spec = {
    manifestUrl: `/corpus/${corpus.name}/manifest.json`,
    mode,
    first: corpus.first,
    ...raisedLimit(corpus),
  };
  const open = () => openPage(browser, `${origin}/`, 'bench', where, failures);
  const load = (page: Page): Promise<LoadResult> =>
    page.evaluate((s) => window.bench.load(s), spec);

  const loads: LoadResult[] = [];
  for (let i = 1; i < LOADS; i++) {
    const { page, context } = await open();
    const result = await load(page);
    checkState(result.state, mode, where, failures);
    loads.push(result);
    await context.close();
  }

  let peak: Record<string, number> | Unavailable = unavailable(
    isChromium
      ? 'the peak of a Worker is not measured (deferred after v0.1, M5 planning review F-6)'
      : 'needs the Chromium DevTools Protocol',
  );
  if (isChromium && mode === 'main-thread') {
    const { page, context } = await open();
    peak = await peakHeap(page, () => load(page));
    await context.close();
  }

  // The last load stays open for the queries and the memory.
  const { page, context } = await open();
  try {
    const calibration = await page.evaluate(() => window.bench.calibrate());
    const baseline = await readMemory(page);
    const last = await load(page);
    checkState(last.state, mode, where, failures);
    loads.push(last);
    const timeline = await readTimeline(page, mode);

    const queries: QueryResult = await page.evaluate((s) => window.bench.queries(s), {
      searches: corpus.searches,
      suggestions: corpus.suggestions,
      passes: PASSES,
    });
    for (const failure of queries.failures) failures.push(`${where}: ${failure}`);
    const isSuggestion = (category: string): boolean => category.startsWith('suggest-');
    const ms = (filter: (t: QueryResult['timings'][number]) => boolean) =>
      summarize(queries.timings.filter(filter).map((t) => t.ms));
    const categories = [...new Set(queries.timings.map((t) => t.category))];

    const steady = await readMemory(page);
    let growth: ReturnType<typeof memoryGrowth> | Unavailable = unavailable(
      'measureUserAgentSpecificMemory is Chromium-only',
    );
    if (steady !== null && 'bytes' in steady) {
      const block = { searches: sampleSearches(corpus, GROWTH_SEARCHES), suggestions: [] };
      const bytes: number[] = [];
      for (let i = 0; i < GROWTH_BLOCKS; i++) {
        const result = await page.evaluate((s) => window.bench.queries(s), { ...block, passes: 1 });
        for (const failure of result.failures) failures.push(`${where}: ${failure}`);
        const reading = await readMemory(page);
        if (reading === null || 'refused' in reading) throw new Error(`${where}: no memory value`);
        bytes.push(reading.bytes);
      }
      growth = memoryGrowth(bytes);
      if (growth.unbounded) {
        failures.push(`${where}: memory keeps growing: ${bytes.join(', ')} bytes`);
      }
    } else if (isChromium) {
      // The check is a release criterion: never skip it silently.
      failures.push(`${where}: Chromium gave no memory measurement: ${JSON.stringify(steady)}`);
    }

    return {
      browser: browserName,
      mode,
      state: last.state,
      crossOriginIsolated: last.crossOriginIsolated,
      calibration: {
        pageMs: round(calibration.pageMs),
        workerMs: round(calibration.workerMs),
      },
      load: spread(loads.map((l) => l.loadMs)),
      timeToFirstResult: spread(loads.map((l) => l.timeToFirstResultMs)),
      firstSearchTotal: last.firstSearchTotal,
      loadPhases:
        'available' in timeline
          ? timeline
          : Object.fromEntries(timeline.measures.map((m) => [m.name, round(m.duration)])),
      resources: 'available' in timeline ? timeline : timeline.resources,
      queries: {
        firstPass: ms((t) => t.pass === 0 && !isSuggestion(t.category)),
        repeated: ms((t) => t.pass > 0 && !isSuggestion(t.category)),
        repeatedByCategory: Object.fromEntries(
          categories.map((category) => [
            category,
            ms((t) => t.pass > 0 && t.category === category),
          ]),
        ),
      },
      memory: {
        steady:
          steady === null
            ? unavailable('measureUserAgentSpecificMemory is Chromium-only')
            : 'refused' in steady
              ? unavailable(`the browser refused the measurement: ${steady.refused}`)
              : {
                  totalBytes: steady.bytes,
                  byScope: byScope(steady),
                  pageBaselineBytes:
                    baseline !== null && 'bytes' in baseline ? baseline.bytes : null,
                },
        growth,
        mainThreadPeakDuringLoad: peak,
      },
    };
  } finally {
    await context.close();
  }
}

/** An index over the default limit must be refused with a clear error, not crash the page. */
async function checkDefaultLimit(
  browserName: BrowserName,
  browser: Browser,
  origin: string,
  corpus: Corpus,
  failures: string[],
): Promise<unknown> {
  const where = `${browserName} ${corpus.name} default limit`;
  const { page, context } = await openPage(browser, `${origin}/`, 'bench', where, failures);
  const { state } = await page.evaluate((s) => window.bench.load(s), {
    manifestUrl: `/corpus/${corpus.name}/manifest.json`,
    mode: 'worker' as const,
    first: corpus.first,
  });
  if (state.status !== 'error' || state.error.code !== 'INDEX_TOO_LARGE') {
    failures.push(`${where}: expected INDEX_TOO_LARGE, got ${JSON.stringify(state)}`);
  }
  await context.close();
  return state;
}

// ---------------------------------------------------------------------------------------
// The search box: from the key press to the results on the page (Chromium)
// ---------------------------------------------------------------------------------------

function describeSamples(samples: readonly UiSample[]): Record<string, unknown> {
  const painted = (filter: (s: UiSample) => boolean) =>
    summarize(samples.filter(filter).map((s) => s.paintedMs));
  return {
    painted: painted(() => true),
    committed: summarize(samples.map((s) => s.committedMs)),
    sent: summarize(samples.map((s) => s.sentMs)),
    // Without the debounce, whose timer the CPU throttling delays (METHOD.debounceUnderThrottling).
    sentToPainted: summarize(samples.map((s) => s.paintedMs - s.sentMs)),
    // Prefix matching starts at 3 characters, where a prefix is the least selective.
    paintedByLength: {
      '1-2': painted((s) => s.value.length < 3),
      '3': painted((s) => s.value.length === 3),
      '4+': painted((s) => s.value.length > 3),
    },
  };
}

async function runUi(
  browser: Browser,
  origin: string,
  corpus: Corpus,
  mode: Mode,
  debounceMs: number,
  failures: string[],
): Promise<Record<string, unknown>> {
  const where = `chromium ${corpus.name} ${mode} ui debounce=${String(debounceMs)}`;
  const { page, context } = await openPage(browser, `${origin}/ui`, 'ui', where, failures);
  try {
    const state = await page.evaluate((s) => window.ui.mount(s), {
      manifestUrl: `/corpus/${corpus.name}/manifest.json`,
      mode,
      debounceMs,
      ...raisedLimit(corpus),
    });
    checkState(state, mode, where, failures);
    if (state.status !== 'ready') return { mode, debounceMs, state };
    const box = page.getByRole('combobox');
    await box.focus();
    const settled = (value: string): Promise<void> =>
      page.evaluate((v) => window.ui.settled(v), value);
    const take = async (): Promise<UiSample[]> => {
      const taken = await page.evaluate(() => window.ui.take());
      for (const error of taken.errors) failures.push(`${where}: ${error}`);
      for (const s of taken.samples) {
        if (s.options !== s.results) {
          failures.push(
            `${where}: "${s.value}" has ${String(s.results)} results but shows ${String(s.options)}`,
          );
        }
      }
      return taken.samples;
    };
    /** One key after the other, each when the results of the one before are there. */
    const typeSlowly = async (): Promise<UiSample[]> => {
      for (const word of corpus.words) {
        await box.fill('');
        for (let i = 0; i < word.length; i++) {
          await page.keyboard.press(word[i] ?? '');
          await settled(word.slice(0, i + 1));
        }
      }
      return take();
    };

    const first = await typeSlowly();
    const repeated: UiSample[] = [];
    for (let pass = 1; pass < PASSES; pass++) repeated.push(...(await typeSlowly()));

    // Fast typing: only the last key counts, and older requests are superseded.
    const last: number[] = [];
    let keys = 0;
    let shown = 0;
    for (const word of corpus.words) {
      await box.fill('');
      await page.keyboard.type(word, { delay: FAST_TYPING_MS });
      await settled(word);
      const samples = await take();
      keys += word.length;
      shown += samples.length;
      last.push(samples.at(-1)?.paintedMs ?? Number.NaN);
    }

    // The same words again and again must not make the page grow.
    let growth: ReturnType<typeof memoryGrowth> | Unavailable = unavailable(
      'measured without the debounce only: it sends the most searches',
    );
    if (debounceMs === 0) {
      const bytes: number[] = [];
      for (let i = 0; i < GROWTH_BLOCKS; i++) {
        await typeSlowly();
        const value = await page.evaluate(() => window.ui.memory());
        if (value === null) throw new Error(`${where}: no memory value`);
        bytes.push(value);
      }
      growth = memoryGrowth(bytes);
      if (growth.unbounded) {
        failures.push(`${where}: memory keeps growing: ${bytes.join(', ')} bytes`);
      }
    }

    return {
      mode,
      debounceMs,
      keystrokeToResults: {
        firstPass: describeSamples(first),
        repeated: describeSamples(repeated),
      },
      fastTyping: {
        msBetweenKeys: FAST_TYPING_MS,
        lastKeyToResults: summarize(last),
        keys,
        keysWithResultsShown: shown,
      },
      memoryGrowth: growth,
    };
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------

const git = (...command: string[]): string =>
  execFileSync('git', command, { cwd: root, encoding: 'utf8' }).trim();

function describeCorpus(corpus: Corpus, site: Site): Record<string, unknown> {
  const { partitions } = corpus.manifest;
  const gzipBytes = (path: string): number =>
    site.gzip.get(`/corpus/${corpus.name}/${path}`)?.byteLength ?? Number.NaN;
  const bytes = indexBytes(corpus);
  return {
    name: corpus.name,
    description: corpus.description,
    documents: corpus.documents,
    buildId: corpus.manifest.buildId,
    indexBytes: bytes,
    indexGzipBytes: partitions.reduce((sum, p) => sum + gzipBytes(p.index.path), 0),
    docStoreChunks: partitions.reduce((sum, p) => sum + p.docStore.chunks.length, 0),
    docStoreBytes: partitions.reduce(
      (sum, p) => sum + p.docStore.chunks.reduce((s, chunk) => s + chunk.bytes, 0),
      0,
    ),
    overDefaultClientLimit: bytes > DEFAULT_MAX_INDEX_RAW_BYTES,
    clientLimit: raisedLimit(corpus).maxIndexRawBytes ?? 'default (25 MiB)',
    searches: corpus.searches.length,
    suggestions: corpus.suggestions.length,
    words: corpus.words,
    ...corpus.provenance,
  };
}

interface CorpusResult {
  readonly failures: string[];
  /** Per browser: the state after a load with the default client limit (over-budget corpora). */
  readonly limit: Record<string, unknown>;
  readonly runs: Array<Record<string, unknown>>;
  readonly ui: Array<Record<string, unknown>>;
}

const METHOD = {
  server:
    'In-process static server on 127.0.0.1: gzip level 6, the cache headers of docs/guide/hosting.md, COOP same-origin and COEP require-corp on every response. (Schema 1 sent uncompressed files with no-store.)',
  contexts:
    'Every load is in a fresh browser context, so nothing is cached. Chromium is the full build in new headless mode (Playwright channel "chromium"); Firefox and WebKit are the Playwright defaults.',
  clock: 'performance.now() in the page; resolution is the browser timer resolution.',
  calibration: 'The same loop on the page and in a Worker, median of 5 runs, in milliseconds.',
  load: `preload() to ready, and to the first resolved search, over ${String(LOADS)} fresh contexts. Loading the page and the client script is not included.`,
  loadPhases: 'The User Timing measures (yoursearch:*) of the last load.',
  queries: `Sequential round trips of client.search and client.suggest, ${String(PASSES)} passes. firstPass: every request for the first time, so document-store chunks are downloaded. repeated: the later passes, with a warm JIT and warm caches.`,
  ui: 'Chromium. SearchBox and SearchResults with production React, real key events from Playwright. From the time stamp of the keydown event to the results in the document (committed), and to the first task after the next frame (painted).',
  debounceUnderThrottling:
    'With CPU throttling, Chromium fires timers late: on an empty page, setTimeout(120) took 233 ms (p50) and 420 ms (p95) at 4x, and 132 and 134 ms without throttling (2026-12-28). In the mobile profile, the times with the debounce include that delay of the emulation. Read sentToPainted there, and add the debounce.',
  fastTyping: `Words typed with ${String(FAST_TYPING_MS)} ms between keys; from the last key to its results.`,
  memory:
    'Chromium: performance.measureUserAgentSpecificMemory() with --enable-blink-features=ForceEagerMeasureMemory; the page and its Worker.',
  memoryGrowth: `The same requests in ${String(GROWTH_BLOCKS)} blocks (${String(GROWTH_SEARCHES)} searches each for the client; all words for the search box), memory after each. See memoryGrowth in browser-smoke/stats.ts.`,
  mainThreadPeakDuringLoad:
    'Chromium, main-thread mode: V8 heap usedSize polled through CDP during a load of its own; a sampled lower bound.',
};

async function main(): Promise<void> {
  for (const file of [cli, join(standaloneDir, 'client.js'), join(uiDir, 'dist', 'styles.css')]) {
    if (!existsSync(file)) throw new Error(`${file} is missing: run \`pnpm build\` first.`);
  }
  const sha =
    args['git-sha'] ??
    `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain') === '' ? '' : '-dirty'}`;
  const corpora = CORPORA.map(buildCorpus);
  const site = await buildSite(corpora);
  const { origin, server } = await serve(site);
  const versions: Record<string, string> = {};
  const results = new Map(
    corpora.map((corpus): [Corpus, CorpusResult] => [
      corpus,
      { failures: [], limit: {}, runs: [], ui: [] },
    ]),
  );
  const since = Date.now();
  const log = (text: string): void => {
    console.log(`[${String(Math.round((Date.now() - since) / 1000)).padStart(4)} s] ${text}`);
  };
  try {
    for (const name of BROWSER_NAMES) {
      const browser = await BROWSERS[name].launch(
        name === 'chromium'
          ? {
              // Measure memory at once instead of at the next garbage collection.
              args: ['--enable-blink-features=ForceEagerMeasureMemory'],
              channel: 'chromium',
            }
          : {},
      );
      versions[name] = browser.version();
      try {
        for (const [corpus, result] of results) {
          if (indexBytes(corpus) > DEFAULT_MAX_INDEX_RAW_BYTES) {
            result.limit[name] = await checkDefaultLimit(
              name,
              browser,
              origin,
              corpus,
              result.failures,
            );
          }
          for (const mode of RUN_MODES) {
            const run = await runRuntime(name, browser, origin, corpus, mode, result.failures);
            result.runs.push(run);
            log(
              `${name} ${corpus.name} ${mode}: load ${JSON.stringify(run.load)} ` +
                `repeated ${JSON.stringify((run.queries as { repeated: unknown }).repeated)}`,
            );
            if (name !== 'chromium') continue;
            for (const debounceMs of [0, DEBOUNCE_MS]) {
              const ui = await runUi(browser, origin, corpus, mode, debounceMs, result.failures);
              result.ui.push(ui);
              log(
                `${name} ${corpus.name} ${mode} ui debounce=${String(debounceMs)}: ` +
                  JSON.stringify(
                    (ui.keystrokeToResults as { repeated: { painted: unknown } } | undefined)
                      ?.repeated.painted,
                  ),
              );
            }
          }
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
  }

  const cpus = os.cpus();
  const playwright = JSON.parse(
    readFileSync(join(root, 'node_modules', '@playwright', 'test', 'package.json'), 'utf8'),
  ) as { version: string };
  const generatedAt = new Date().toISOString();
  const dir = join(root, 'benchmarks', 'results');
  mkdirSync(dir, { recursive: true });
  for (const [corpus, result] of results) {
    const report = {
      schema: SCHEMA,
      label: 'development machine, not a performance guarantee',
      profile:
        PROFILE === 'desktop'
          ? { name: 'desktop', throttling: 'none' }
          : {
              name: 'mobile',
              throttling: {
                cpuSlowdown: CPU_SLOWDOWN,
                cpuAppliesTo: 'the page only: Chromium does not throttle Workers',
                network: { name: 'Fast 4G (Chrome DevTools)', ...FAST_4G },
              },
            },
      generatedAt,
      gitSha: sha,
      packagesDifferFromCommit: git('status', '--porcelain', '--', 'packages') !== '',
      environment: {
        os: `${os.type()} ${os.release()} (${process.platform}, ${process.arch})`,
        cpu: cpus[0]?.model.trim() ?? 'unknown',
        logicalCores: cpus.length,
        totalMemGb: round(os.totalmem() / 1024 ** 3, 1),
        node: process.version,
        playwright: playwright.version,
        browsers: versions,
      },
      method: METHOD,
      corpus: describeCorpus(corpus, site),
      functionalFailures: result.failures,
      ...(Object.keys(result.limit).length === 0 ? {} : { withDefaultClientLimit: result.limit }),
      runs: result.runs,
      ui: result.ui,
    };
    const major = process.versions.node.split('.')[0] ?? '';
    const file = join(
      dir,
      `${generatedAt.slice(0, 10)}-${sha}-${process.platform}-node${major}-browser-${PROFILE}-${corpus.name}.json`,
    );
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Wrote ${file}`);
    if (result.failures.length > 0) {
      process.exitCode = 1;
      console.error(`FUNCTIONAL FAILURES (${corpus.name}):\n  ${result.failures.join('\n  ')}`);
    }
  }
}

await main();
