/**
 * Browser smoke-performance harness (planning review section 10.2; TD-28 M3-D14). Non-gating
 * and not part of CI: it records labelled numbers from the machine it runs on. They are
 * **development-machine measurements, not a reference profile**, and never a capacity or
 * performance claim. Reference profiles and calibration are M5 work.
 *
 *   pnpm bench:browser            (builds first)
 *   node benchmarks/src/run-browser-smoke.ts [--warmup 1] [--passes 3] [--git-sha <sha>]
 *
 * Corpora: the M1 synthetic corpus at 1,000 documents (benchmarks/src/synthetic.ts, the
 * settings and query categories of the core benchmark), and fixtures/project-mixed built
 * with the workspace CLI. Each runs in Chromium, Firefox, and WebKit, in the Worker mode and
 * the main-thread mode (`worker: false`), each in a fresh browser context.
 *
 * Recorded per run: load time and time to first result (page clock); the runtime's
 * load-phase User Timing measures and resource timings from the context that loaded the
 * index (the Worker, or the page); query and suggestion round trips per category (p50, p95,
 * p99). Chromium only: steady memory, and the main-thread peak heap during loading (see
 * `method` in the output). A measurement a browser cannot provide is recorded as unavailable
 * with the reason, never estimated.
 *
 * Needs `pnpm build` (the standalone runtime and the CLI) and the Playwright browsers.
 * Writes benchmarks/results/<date>-<sha>-<platform>-node<major>-browser-smoke.json.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserType,
  type Page,
} from '@playwright/test';
import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  type FileRef,
  type IndexManifest,
  type SearchRequest,
  type SuggestRequest,
} from '@yoursearch/core';
import * as esbuild from 'esbuild';

import { DEV_CORPUS_SETTINGS } from '../../fixtures/corpus-dev/settings.ts';
import type { LoadResult, QueryResult, Timeline } from './browser-smoke/page.ts';
import { buildQueries } from './queries.ts';
import { GENERATOR_VERSION, generateCorpus } from './synthetic.ts';

const SCHEMA = 'yoursearch-browser-smoke/1';
const LABEL = 'development machine, not a reference profile';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const standaloneDir = join(root, 'packages', 'runtime-browser', 'dist', 'standalone');
const cli = join(root, 'packages', 'cli', 'dist', 'bin.js');

const { values } = parseArgs({
  options: {
    warmup: { type: 'string', default: '1' },
    passes: { type: 'string', default: '3' },
    'git-sha': { type: 'string' },
  },
});
const WARMUP = Number(values.warmup);
const PASSES = Number(values.passes);

const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');
const round = (value: number, digits = 2): number => Number(value.toFixed(digits));

/** Explicitly unavailable, with the reason; never an estimate. */
interface Unavailable {
  readonly available: false;
  readonly reason: string;
}
const unavailable = (reason: string): Unavailable => ({ available: false, reason });

// ---------------------------------------------------------------------------------------
// Corpora
// ---------------------------------------------------------------------------------------

interface Corpus {
  readonly name: string;
  readonly description: string;
  readonly documents: number;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly manifest: IndexManifest;
  readonly first: SearchRequest;
  readonly searches: ReadonlyArray<{ category: string; request: SearchRequest }>;
  readonly suggestions: ReadonlyArray<{ category: string; request: SuggestRequest }>;
  readonly provenance: Record<string, unknown>;
}

const encoder = new TextEncoder();

/** The M1 synthetic corpus at 1,000 documents, as static artifacts (core's public API). */
function syntheticCorpus(): Corpus {
  const count = 1_000;
  const { documents, vocabulary } = generateCorpus(count);
  const queries = buildQueries(documents, vocabulary);
  const built = buildIndex(documents, DEV_CORPUS_SETTINGS);
  const files = new Map<string, Uint8Array>();
  const ref = (name: string, text: string): FileRef => {
    const bytes = encoder.encode(text);
    const hash = sha256(bytes);
    const path = `${name}.${hash.slice(0, 16)}.json`;
    files.set(path, bytes);
    return { path, bytes: bytes.byteLength, sha256: hash };
  };
  const refs = new Map(
    built.partitions.map((p) => [
      p.id,
      {
        index: ref(`${p.id}.index`, p.index),
        chunks: p.docStoreChunks.map((c, i) =>
          ref(`${p.id}.docs.${String(i).padStart(4, '0')}`, c),
        ),
      },
    ]),
  );
  const unidentified = assembleManifest(
    built.manifest,
    { name: 'yoursearch', version: '0.0.0-bench', adapters: [] },
    refs,
  );
  const manifest: IndexManifest = {
    ...unidentified,
    buildId: sha256(serializeManifest(unidentified)),
  };
  files.set('manifest.json', encoder.encode(serializeManifest(manifest)));
  return {
    name: 'synthetic-1k',
    description: 'M1 synthetic corpus, 1,000 documents (benchmarks/src/synthetic.ts)',
    documents: count,
    files,
    manifest,
    first: { q: vocabulary.words[0] ?? 'x' },
    searches: queries
      .filter((q) => q.category !== 'type-ahead')
      .map((q) => ({ category: q.category, request: q.request })),
    suggestions: queries
      .filter((q) => q.category === 'type-ahead')
      .map((q) => ({ category: 'suggest-type-ahead', request: { q: q.request.q } })),
    provenance: {
      generatorVersion: GENERATOR_VERSION,
      corpusHash: sha256(JSON.stringify(documents)),
      querySetHash: sha256(JSON.stringify(queries)),
      settings: 'fixtures/corpus-dev/settings.ts (DEV_CORPUS_SETTINGS)',
    },
  };
}

/** fixtures/project-mixed, built with the workspace CLI in a temporary copy. */
function projectMixedCorpus(): Corpus {
  const project = join(root, 'fixtures', 'project-mixed');
  const dir = mkdtempSync(join(os.tmpdir(), 'yoursearch-smoke-'));
  try {
    cpSync(project, dir, {
      recursive: true,
      filter: (source) => !['public', '.yoursearch'].includes(basename(source)),
    });
    const built = spawnSync(process.execPath, [cli, 'build'], { cwd: dir, encoding: 'utf8' });
    if (built.status !== 0) throw new Error(`yoursearch build failed:\n${built.stderr}`);
    const out = join(dir, 'public', 'search');
    const files = new Map(readdirSync(out).map((name) => [name, readFileSync(join(out, name))]));
    const manifestBytes = files.get('manifest.json');
    if (manifestBytes === undefined) throw new Error('no manifest.json');
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as IndexManifest;
    const searches = ['search', 'install', 'configuration', 'cafe', 'tide tables', 'notes', 'zeta']
      .map((q) => ({ category: 'fixture-search', request: { q } }))
      .concat([
        { category: 'fixture-facets', request: { q: 'search', facets: true } as SearchRequest },
        {
          category: 'fixture-filter',
          request: { q: 'search', filters: { type: ['post'] } } as SearchRequest,
        },
      ]);
    return {
      name: 'project-mixed',
      description: 'fixtures/project-mixed (Markdown, MDX, JSON), built with the workspace CLI',
      documents: manifest.stats.documentCount,
      files,
      manifest,
      first: { q: 'search' },
      searches,
      suggestions: ['conf', 'ins', 'se', 'ti', 'caf'].map((q) => ({
        category: 'fixture-suggest',
        request: { q },
      })),
      provenance: { source: 'fixtures/project-mixed', config: 'unchanged (default chunking)' },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------------------
// Static server: cross-origin isolated, nothing cached
// ---------------------------------------------------------------------------------------

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
};

const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>YourSearch browser smoke</title>
<link rel="icon" href="data:,">
<script type="module" src="/bench.js"></script>
</html>
`;

function siteFiles(corpora: readonly Corpus[]): Map<string, Uint8Array> {
  const site = new Map<string, Uint8Array>();
  site.set('/', encoder.encode(PAGE));
  const source = readFileSync(join(here, 'browser-smoke', 'page.ts'), 'utf8');
  const { code } = esbuild.transformSync(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  site.set('/bench.js', encoder.encode(code));
  for (const name of readdirSync(standaloneDir)) {
    site.set(`/runtime/${name}`, readFileSync(join(standaloneDir, name)));
  }
  for (const corpus of corpora) {
    for (const [name, bytes] of corpus.files) site.set(`/corpus/${corpus.name}/${name}`, bytes);
  }
  return site;
}

async function serve(site: ReadonlyMap<string, Uint8Array>): Promise<{
  origin: string;
  server: Server;
}> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const body = site.get(path);
    const headers = {
      // Cross-origin isolation, needed for measureUserAgentSpecificMemory (Chromium).
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp',
      // Every load downloads the artifacts again.
      'cache-control': 'no-store',
    };
    if (body === undefined) {
      response.writeHead(404, headers).end();
      return;
    }
    response.writeHead(200, {
      ...headers,
      'content-type':
        TYPES[extname(path === '/' ? 'index.html' : path)] ?? 'application/octet-stream',
      'content-length': String(body.byteLength),
    });
    response.end(body);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

// ---------------------------------------------------------------------------------------
// Measurement
// ---------------------------------------------------------------------------------------

function summarize(samples: readonly number[]): Record<string, number> {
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

/** What `bench.steadyMemory()` returns: a measurement, a refusal, or `null` (no API). */
type MemoryReading = MemoryBreakdown | { refused: string } | null;

interface MemoryBreakdown {
  bytes: number;
  breakdown: Array<{ bytes: number; attribution: Array<{ scope?: string }>; types: string[] }>;
}

/** Bytes per attribution scope (`Window`, `DedicatedWorkerGlobalScope`, ...). */
function byScope(result: MemoryBreakdown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const entry of result.breakdown) {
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
 * (`Runtime.getHeapUsage`) as fast as the protocol answers while `load()` runs. It is a
 * sampled peak: allocations between two samples can be missed. It covers the page's V8
 * heap only, not the Worker, not array-buffer backing stores, not DOM memory.
 */
async function sampledPeakHeap<T>(
  page: Page,
  during: () => Promise<T>,
): Promise<{ result: T; peak: Record<string, number> }> {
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
  const result = await during();
  const elapsed = performance.now() - started;
  polling.running = false;
  await poller;
  await cdp.detach();
  return {
    result,
    peak: {
      baselineUsedBytes: baseline,
      peakUsedBytes: peak,
      peakAboveBaselineBytes: peak - baseline,
      samples,
      meanSampleIntervalMs: round(elapsed / Math.max(1, samples), 2),
    },
  };
}

type Mode = 'worker' | 'main-thread';

async function runOne(
  browserName: string,
  browser: Browser,
  origin: string,
  corpus: Corpus,
  mode: Mode,
): Promise<Record<string, unknown>> {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${origin}/`);
    await page.waitForFunction(() => 'bench' in window);
    const isChromium = browserName === 'chromium';
    const baselineMemory = (await page.evaluate(() =>
      window.bench.steadyMemory(),
    )) as MemoryReading;

    const spec = { manifestUrl: `/corpus/${corpus.name}/manifest.json`, mode, first: corpus.first };
    const loadInPage = (): Promise<LoadResult> => page.evaluate((s) => window.bench.load(s), spec);
    let load: LoadResult;
    let peak: Record<string, unknown> | Unavailable;
    if (isChromium && mode === 'main-thread') {
      const sampled = await sampledPeakHeap(page, loadInPage);
      load = sampled.result;
      peak = sampled.peak;
    } else {
      load = await loadInPage();
      peak = unavailable(
        isChromium
          ? 'Worker peak memory is deferred to M5 (planning review section 10.2)'
          : 'needs the Chromium DevTools Protocol',
      );
    }
    const state = load.state as { status: string; execution?: string; fallback?: string };

    const queries: QueryResult = await page.evaluate((s) => window.bench.queries(s), {
      searches: corpus.searches,
      suggestions: corpus.suggestions,
      warmupPasses: WARMUP,
      measuredPasses: PASSES,
    });

    // Load-phase measures and resource timings live where the index was loaded.
    const [worker] = page.workers();
    let timeline: Timeline | Unavailable;
    if (state.execution === 'worker') {
      timeline =
        worker === undefined
          ? unavailable('no Worker visible to Playwright')
          : await worker.evaluate(() => ({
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
    } else {
      timeline = await page.evaluate(() => window.bench.timeline());
    }

    const steadyMemory = (await page.evaluate(() => window.bench.steadyMemory())) as MemoryReading;

    const byCategory = new Map<string, number[]>();
    for (const { category, ms } of queries.timings) {
      const list = byCategory.get(category) ?? [];
      list.push(ms);
      byCategory.set(category, list);
    }
    const allSearches = queries.timings
      .filter((t) => !t.category.startsWith('suggest') && t.category !== 'fixture-suggest')
      .map((t) => t.ms);

    return {
      browser: browserName,
      corpus: corpus.name,
      mode,
      execution: state.execution ?? null,
      fallback: state.fallback ?? null,
      state,
      crossOriginIsolated: load.crossOriginIsolated,
      loadMs: round(load.loadMs),
      timeToFirstResultMs: round(load.timeToFirstResultMs),
      firstSearchTotal: load.firstSearchTotal,
      loadPhases:
        'available' in timeline
          ? timeline
          : Object.fromEntries(timeline.measures.map((m) => [m.name, round(m.duration)])),
      resources: 'available' in timeline ? timeline : timeline.resources,
      queryFailures: queries.failures,
      queries: {
        ...Object.fromEntries([...byCategory].map(([c, list]) => [c, summarize(list)])),
        'search-all': summarize(allSearches),
      },
      memory: {
        steady:
          steadyMemory === null
            ? unavailable(
                isChromium
                  ? 'measureUserAgentSpecificMemory needs a cross-origin-isolated page'
                  : 'measureUserAgentSpecificMemory is Chromium-only',
              )
            : 'refused' in steadyMemory
              ? unavailable(`the browser refused the measurement: ${steadyMemory.refused}`)
              : {
                  totalBytes: steadyMemory.bytes,
                  byScope: byScope(steadyMemory),
                  pageBaselineBytes:
                    baselineMemory !== null && 'bytes' in baselineMemory
                      ? baselineMemory.bytes
                      : null,
                  aboveBaselineBytes:
                    baselineMemory !== null && 'bytes' in baselineMemory
                      ? steadyMemory.bytes - baselineMemory.bytes
                      : null,
                },
        mainThreadPeakDuringLoad: peak,
      },
    };
  } finally {
    await page.evaluate(() => {
      window.bench.destroy();
    });
    await context.close();
  }
}

function gitSha(): string {
  if (values['git-sha'] !== undefined) return values['git-sha'];
  try {
    const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
    return dirty === '' ? sha : `${sha}-dirty`;
  } catch {
    return 'unknown';
  }
}

async function main(): Promise<void> {
  for (const required of [cli, join(standaloneDir, 'client.js')]) {
    if (!existsSync(required)) throw new Error(`${required} is missing: run \`pnpm build\` first.`);
  }
  const corpora = [syntheticCorpus(), projectMixedCorpus()];
  const { origin, server } = await serve(siteFiles(corpora));
  const browsers: Array<[string, BrowserType, string[]]> = [
    // Measure memory at once instead of at the next garbage collection (Chromium flag).
    ['chromium', chromium, ['--enable-blink-features=ForceEagerMeasureMemory']],
    ['firefox', firefox, []],
    ['webkit', webkit, []],
  ];
  const runs: Array<Record<string, unknown>> = [];
  const browserVersions: Record<string, string> = {};
  try {
    for (const [name, type, args] of browsers) {
      // Chromium: the full build in new headless mode (channel chromium); the default headless
      // shell refuses measureUserAgentSpecificMemory.
      const browser = await type.launch(
        name === 'chromium' ? { args, channel: 'chromium' } : { args },
      );
      browserVersions[name] = browser.version();
      try {
        for (const corpus of corpora) {
          for (const mode of ['worker', 'main-thread'] as const) {
            const run = await runOne(name, browser, origin, corpus, mode);
            runs.push(run);
            const all = (run.queries as Record<string, Record<string, number>>)['search-all'];
            console.log(
              `${name.padEnd(9)} ${corpus.name.padEnd(14)} ${mode.padEnd(12)} ` +
                `execution=${String(run.execution)} load=${String(run.loadMs)}ms ` +
                `first=${String(run.timeToFirstResultMs)}ms search p50=${String(all?.p50Ms)} ` +
                `p95=${String(all?.p95Ms)}ms`,
            );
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
  const sha = gitSha();
  const playwright = JSON.parse(
    readFileSync(join(root, 'node_modules', '@playwright', 'test', 'package.json'), 'utf8'),
  ) as { version: string };
  const report = {
    schema: SCHEMA,
    label: LABEL,
    gating: false,
    note:
      'Measured on one development machine. Not a reference profile and not a performance ' +
      'guarantee; reference profiles and calibration are M5 work. Compare only runs from the ' +
      'same machine and session.',
    generatedAt: new Date().toISOString(),
    gitSha: sha,
    environment: {
      os: `${os.type()} ${os.release()} (${process.platform}, ${process.arch})`,
      cpu: cpus[0]?.model.trim() ?? 'unknown',
      logicalCores: cpus.length,
      totalMemGb: round(os.totalmem() / 1024 ** 3, 1),
      node: process.version,
      playwright: playwright.version,
      browsers: browserVersions,
    },
    method: {
      server:
        'In-process static server on 127.0.0.1: cache-control no-store (every load downloads ' +
        'again), COOP same-origin and COEP require-corp (cross-origin isolation) on every response.',
      runs: 'One fresh browser context per (browser, corpus, mode). Worker mode: the bundled standalone Worker. Main-thread mode: worker: false.',
      browsers:
        'Chromium runs use the full Chromium build in new headless mode (Playwright channel "chromium"): the default headless shell refuses measureUserAgentSpecificMemory. Firefox and WebKit: Playwright defaults.',
      clock: 'performance.now() in the page; resolution is the browser timer resolution.',
      load: 'loadMs: preload() call to settling. timeToFirstResultMs: preload() call to the first resolved search.',
      loadPhases:
        'The runtime User Timing measures (yoursearch:*), read from the Worker in the Worker mode and from the page in the main-thread mode.',
      queries: `Sequential round trips of client.search/suggest in the page; ${String(WARMUP)} warm-up pass(es), then ${String(PASSES)} measured pass(es) over the query set; percentiles over all measured samples.`,
      steadyMemory:
        'Chromium only: performance.measureUserAgentSpecificMemory() after loading and the queries, with --enable-blink-features=ForceEagerMeasureMemory; covers the page and its Worker; same instrumentation in both modes. pageBaselineBytes is the measurement before the client was created.',
      mainThreadPeakDuringLoad:
        'Chromium, main-thread mode only: V8 heap usedSize polled through CDP Runtime.getHeapUsage during load(); a sampled peak that can miss short spikes; page JS heap only. Not comparable with the Worker mode, whose peak is not measured (deferred to M5).',
    },
    corpora: corpora.map((c) => ({
      name: c.name,
      description: c.description,
      documents: c.documents,
      buildId: c.manifest.buildId,
      indexBytes: c.manifest.partitions.reduce((sum, p) => sum + p.index.bytes, 0),
      docStoreChunks: c.manifest.partitions.reduce((sum, p) => sum + p.docStore.chunks.length, 0),
      docStoreBytes: c.manifest.partitions.reduce(
        (sum, p) => sum + p.docStore.chunks.reduce((s, ch) => s + ch.bytes, 0),
        0,
      ),
      searches: c.searches.length,
      suggestions: c.suggestions.length,
      ...c.provenance,
    })),
    runs,
  };
  const dir = join(root, 'benchmarks', 'results');
  mkdirSync(dir, { recursive: true });
  const file = join(
    dir,
    `${report.generatedAt.slice(0, 10)}-${sha}-${process.platform}-node${process.versions.node.split('.')[0] ?? ''}-browser-smoke.json`,
  );
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nWrote ${file}\n${LABEL}.`);
}

await main();
