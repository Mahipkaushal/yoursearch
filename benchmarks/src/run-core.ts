/**
 * M1 core algorithm benchmarks, run in Node.js against the built @yoursearch/core.
 *
 * These measure the CORE ALGORITHMS only: index build, Node-side parse + open, and
 * query latency by category. Browser download, JSON parsing, deserialization, and
 * memory are measured separately in M5 (SECURITY_AND_PERFORMANCE section 5), and Node
 * numbers must not be compared directly with browser numbers. Results are
 * measurements on one machine, not capacity claims.
 *
 * Method (schema version 2):
 * - cold: the first execution of each query on a freshly opened index
 * - warm: after WARMUP_PASSES full passes, MEASURED_PASSES measured passes
 * - keystroke: search(q) immediately followed by suggest(q) for every prefix of a word
 * - memory: heap after forced garbage collection (requires --expose-gc)
 *
 * Usage: node --expose-gc benchmarks/src/run-core.ts [--sizes 1000,10000,50000]
 *        [--warmup 2] [--passes 5] [--git-sha <sha>]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import v8 from 'node:v8';
import { brotliCompressSync, gzipSync } from 'node:zlib';

import {
  assembleManifest,
  buildIndex,
  openIndex,
  parseManifest,
  parseSerializedPartition,
  serializeManifest,
  type FileRef,
  type IndexManifest,
  type IndexSettings,
  type SearchIndex,
  type SearchRequest,
  type StoredDocument,
} from '@yoursearch/core';

import { DEV_CORPUS_SETTINGS } from '../../fixtures/corpus-dev/settings.ts';
import { buildQueries } from './queries.ts';
import { GENERATOR_VERSION, generateCorpus } from './synthetic.ts';

/** Schema 3 (after the M1 review): search-all aggregate, cold suggestions, completion terms. */
const RESULTS_SCHEMA_VERSION = 3;
const OPEN_RUNS = 5;
const MIB = 1024 * 1024;
/** Initial size budgets (SECURITY_AND_PERFORMANCE section 3.4); reported, not enforced here. */
const BUDGETS = { indexRawBytes: 25 * MIB, indexTransferGzipBytes: 5 * MIB };

const { values } = parseArgs({
  options: {
    sizes: { type: 'string', default: '1000,10000,50000' },
    warmup: { type: 'string', default: '2' },
    passes: { type: 'string', default: '5' },
    'git-sha': { type: 'string' },
    // A/B override of query.prefixMinLength (default from settings: 3).
    'prefix-min-length': { type: 'string' },
  },
});
const sizes = values.sizes.split(',').map(Number);
const WARMUP_PASSES = Number(values.warmup);
const MEASURED_PASSES = Number(values.passes);
const SETTINGS: IndexSettings =
  values['prefix-min-length'] === undefined
    ? DEV_CORPUS_SETTINGS
    : { ...DEV_CORPUS_SETTINGS, query: { prefixMinLength: Number(values['prefix-min-length']) } };

const gc = (globalThis as { gc?: () => void }).gc;
if (gc === undefined) console.warn('warning: run with --expose-gc; memory figures will be null');
const heapMb = (): number | null => {
  if (gc === undefined) return null;
  gc();
  gc();
  return round(process.memoryUsage().heapUsed / MIB);
};
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const round = (value: number, digits = 2): number => Number(value.toFixed(digits));
const delta = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : round(b - a);

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function summarize(samples: readonly number[]): Record<string, number> {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length);
  return {
    count: sorted.length,
    meanMs: round(mean, 3),
    p50Ms: round(percentile(sorted, 50), 3),
    p95Ms: round(percentile(sorted, 95), 3),
    p99Ms: round(percentile(sorted, 99), 3),
    maxMs: round(sorted.at(-1) ?? 0, 3),
  };
}

function gitSha(): string {
  if (values['git-sha'] !== undefined) return values['git-sha'];
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

class Samples {
  private readonly data = new Map<string, number[]>();
  add(key: string, value: number): void {
    const list = this.data.get(key);
    if (list === undefined) this.data.set(key, [value]);
    else list.push(value);
  }
  summary(): Record<string, Record<string, number>> {
    return Object.fromEntries([...this.data].map(([key, list]) => [key, summarize(list)]));
  }
}

async function timeSearch(index: SearchIndex, request: SearchRequest): Promise<[number, number]> {
  const t0 = performance.now();
  const response = await index.search(request);
  return [performance.now() - t0, response.total];
}

async function benchSize(count: number): Promise<Record<string, unknown>> {
  console.log(`\n== ${count} documents ==`);
  const { documents, vocabulary } = generateCorpus(count);
  const corpusHash = sha256(JSON.stringify(documents));
  const queries = buildQueries(documents, vocabulary);
  const querySetHash = sha256(JSON.stringify(queries));
  const typeAhead = queries.filter((q) => q.category === 'type-ahead').map((q) => q.request.q);

  // Build (pure core; hashing and publication are excluded).
  const heapBaseline = heapMb();
  const buildStart = performance.now();
  const built = buildIndex(documents, SETTINGS);
  const buildMs = performance.now() - buildStart;
  const heapAfterBuild = heapMb();
  const partition = built.partitions[0];
  if (partition === undefined) throw new Error('no partition');

  const indexText = partition.index;
  const chunkTexts = partition.docStoreChunks;
  const bytes = (text: string): number => Buffer.byteLength(text, 'utf8');
  const sum = (list: readonly number[]): number => list.reduce((s, v) => s + v, 0);
  const indexRawBytes = bytes(indexText);
  const indexGzipBytes = gzipSync(indexText).length; // zlib default level 6, typical for servers
  const sizesInfo = {
    indexRawBytes,
    indexGzipBytes,
    indexBrotliBytes: brotliCompressSync(indexText).length, // quality 11, typical for precompressed files
    docStoreRawBytes: sum(chunkTexts.map(bytes)),
    docStoreGzipBytes: sum(chunkTexts.map((c) => gzipSync(c).length)),
    docStoreChunks: chunkTexts.length,
    largestChunkRawBytes: Math.max(0, ...chunkTexts.map(bytes)),
    completionTerms: (JSON.parse(indexText) as { data: { completions: { terms: unknown[] } } }).data
      .completions.terms.length,
  };
  const budgets = {
    indexRawBytes: {
      limit: BUDGETS.indexRawBytes,
      value: indexRawBytes,
      within: indexRawBytes <= BUDGETS.indexRawBytes,
    },
    indexTransferGzipBytes: {
      limit: BUDGETS.indexTransferGzipBytes,
      value: indexGzipBytes,
      within: indexGzipBytes <= BUDGETS.indexTransferGzipBytes,
    },
  };

  const ref = (name: string, text: string): FileRef => ({
    path: `${name}.json`,
    bytes: bytes(text),
    sha256: sha256(text),
  });
  const unidentified = assembleManifest(
    built.manifest,
    { name: 'yoursearch', version: '0.0.0-bench', adapters: [] },
    new Map([
      [
        partition.id,
        { index: ref('index', indexText), chunks: chunkTexts.map((c, i) => ref(`chunk-${i}`, c)) },
      ],
    ]),
  );
  const manifest: IndexManifest = parseManifest(
    JSON.parse(
      serializeManifest({ ...unidentified, buildId: sha256(serializeManifest(unidentified)) }),
    ),
  );
  const chunks = chunkTexts.map((c) => JSON.parse(c) as StoredDocument[]);
  const docStore = {
    getChunk: (_p: string, chunk: number) => Promise.resolve(chunks[chunk] ?? []),
  };
  const open = (): SearchIndex =>
    openIndex({
      manifest,
      partitions: new Map([[partition.id, parseSerializedPartition(indexText)]]),
      docStore,
    });

  // Node-side parse + open (NOT the browser loading benchmark; see M5).
  const parseSamples: number[] = [];
  const openSamples: number[] = [];
  for (let run = 0; run < OPEN_RUNS; run++) {
    heapMb();
    const t0 = performance.now();
    const parsed = parseSerializedPartition(indexText);
    const t1 = performance.now();
    openIndex({ manifest, partitions: new Map([[partition.id, parsed]]), docStore });
    parseSamples.push(t1 - t0);
    openSamples.push(performance.now() - t1);
  }
  const heapBeforeOpen = heapMb();
  const index = open();
  const heapAfterOpen = heapMb();

  // Cold: first execution of each query on this freshly opened index.
  const cold = new Samples();
  for (const query of queries) {
    const [elapsed] = await timeSearch(index, query.request);
    cold.add(query.category, elapsed);
    cold.add('search-all', elapsed);
  }
  for (const q of typeAhead) {
    const t0 = performance.now();
    await index.suggest({ q });
    cold.add('suggest', performance.now() - t0);
  }

  // Warm: warm-up passes, then measured passes.
  for (let pass = 0; pass < WARMUP_PASSES; pass++) {
    for (const query of queries) await index.search(query.request);
    for (const q of typeAhead) await index.suggest({ q });
  }
  const warm = new Samples();
  const totals = new Samples();
  for (let pass = 0; pass < MEASURED_PASSES; pass++) {
    for (const query of queries) {
      const [elapsed, total] = await timeSearch(index, query.request);
      warm.add(query.category, elapsed);
      warm.add('search-all', elapsed);
      if (pass === 0) totals.add(query.category, total);
    }
    for (const q of typeAhead) {
      const t0 = performance.now();
      await index.suggest({ q });
      warm.add('suggest', performance.now() - t0);
    }
    // The UI pattern: every keystroke runs search(q) and then suggest(q).
    for (const q of typeAhead) {
      const t0 = performance.now();
      await index.search({ q });
      await index.suggest({ q });
      warm.add('keystroke', performance.now() - t0);
    }
  }
  const heapAfterQueries = heapMb();
  const matches = Object.fromEntries(
    Object.entries(totals.summary()).map(([category, s]) => [category, s.meanMs]),
  );

  const result = {
    documents: count,
    corpusHash,
    querySetHash,
    queryCount: queries.length,
    buildMs: round(buildMs),
    sizes: sizesInfo,
    budgets,
    nodeParse: summarize(parseSamples),
    nodeOpen: summarize(openSamples),
    memoryAfterGcMb: {
      baseline: heapBaseline,
      buildRetainedDelta: delta(heapBaseline, heapAfterBuild),
      openIndexDelta: delta(heapBeforeOpen, heapAfterOpen),
      afterQueriesDelta: delta(heapAfterOpen, heapAfterQueries),
    },
    meanMatchesPerQuery: matches,
    cold: cold.summary(),
    warm: warm.summary(),
  };

  console.log(
    `build ${round(buildMs)} ms | index ${(indexRawBytes / MIB).toFixed(1)} MiB raw (budget ${budgets.indexRawBytes.within ? 'ok' : 'EXCEEDED'}), ${(indexGzipBytes / MIB).toFixed(1)} MiB gzip (budget ${budgets.indexTransferGzipBytes.within ? 'ok' : 'EXCEEDED'}) | open p50 ${result.nodeOpen.p50Ms} ms | index heap ${String(result.memoryAfterGcMb.openIndexDelta)} MiB`,
  );
  console.log(`  ${'category'.padEnd(17)}  cold p50/p95        warm p50/p95/p99`);
  for (const [category, w] of Object.entries(result.warm)) {
    const c = result.cold[category];
    const coldText = c === undefined ? '-' : `${c.p50Ms}/${c.p95Ms}`;
    console.log(
      `  ${category.padEnd(17)}  ${coldText.padEnd(18)}  ${w.p50Ms}/${w.p95Ms}/${w.p99Ms}`,
    );
  }
  return result;
}

const results = [];
for (const size of sizes) results.push(await benchSize(size));

const cpus = os.cpus();
const report = {
  schemaVersion: RESULTS_SCHEMA_VERSION,
  kind: 'core-algorithms-node',
  note: 'Core algorithm benchmark in Node.js. Not a browser loading or memory benchmark (M5); do not compare these numbers directly with browser results. Not a capacity claim.',
  generatedAt: new Date().toISOString(),
  gitSha: gitSha(),
  generatorVersion: GENERATOR_VERSION,
  settings: SETTINGS,
  environment: {
    platform: process.platform,
    release: os.release(),
    arch: process.arch,
    cpu: cpus[0]?.model.trim() ?? 'unknown',
    cpuSpeedMhz: cpus[0]?.speed ?? null,
    logicalCores: cpus.length,
    totalMemGb: round(os.totalmem() / 1024 ** 3, 1),
    node: process.version,
    v8: process.versions.v8,
    icu: process.versions.icu,
    unicode: process.versions.unicode,
    execArgv: process.execArgv,
    heapLimitMb: round(v8.getHeapStatistics().heap_size_limit / MIB),
    gcExposed: gc !== undefined,
  },
  method: {
    warmupPasses: WARMUP_PASSES,
    measuredPasses: MEASURED_PASSES,
    openRuns: OPEN_RUNS,
    cold: 'first execution of each query on a freshly opened index (JIT already warm from earlier work)',
    keystroke: 'search(q) then suggest(q) for each prefix of 10 mid-frequency words',
    memory: 'heapUsed after two forced GCs; deltas between stages',
    budgets: BUDGETS,
  },
  results,
};

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'results');
mkdirSync(outDir, { recursive: true });
const file = join(
  outDir,
  `${report.generatedAt.slice(0, 10)}-${report.gitSha.split(' ')[0] ?? 'unknown'}-${process.platform}-node${process.versions.node.split('.')[0] ?? ''}-${sizes.map((n) => `${n / 1000}k`).join('-')}${values['prefix-min-length'] === undefined ? '' : `-prefixmin${values['prefix-min-length']}`}.json`,
);
writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
console.log(`\nwrote ${file}`);
