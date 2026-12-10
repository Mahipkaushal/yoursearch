/**
 * T-P1 (local host part) and T-K8: the browser host returns exactly what the Node reference
 * loader (`openIndexFromDirectory`) returns for the same artifacts: full-response equality
 * (M3-D13), including `buildId`, for the golden queries, facets, paging, suggestions,
 * truncated queries, and invalid requests. The document-store budget never changes a
 * response: budgets 0, the default, and unbounded, cold and warm.
 *
 * The Worker executor is compared with the main-thread executor in worker-integration.test.ts
 * (T-P2), which closes the chain Node = local host = Worker.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SearchRequest, SuggestRequest } from '@yoursearch/core';
import { openIndexFromDirectory, type LoadedIndex } from '@yoursearch/indexing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { documents } from '../../../fixtures/corpus-dev/documents.ts';
import { goldenQueries, goldenSuggestions } from '../../../fixtures/corpus-dev/golden.ts';
import { DEV_CORPUS_SETTINGS } from '../../../fixtures/corpus-dev/settings.ts';
import { loadHost, type Host, type HostOutcome } from '../src/host/host.ts';
import { subtleSha256 } from '../src/host/integrity.ts';
import { buildArtifacts, MANIFEST_URL, must, serveSite, type FetchCall } from './helpers.ts';

const artifacts = buildArtifacts(documents, {
  ...DEV_CORPUS_SETTINGS,
  docStore: { chunkTargetBytes: 4096 },
});
const chunkPaths = must(artifacts.manifest.partitions[0]).docStore.chunks.map((c) => c.path);

type Request =
  | { readonly kind: 'search'; readonly request: SearchRequest }
  | { readonly kind: 'suggest'; readonly request: SuggestRequest };

const withFilters = <T extends object>(request: T, filters: SearchRequest['filters']): T =>
  filters === undefined ? request : { ...request, filters };

const REQUESTS: readonly Request[] = [
  ...goldenQueries.map((g): Request => ({
    kind: 'search',
    request: withFilters({ q: g.q, limit: 10 }, g.filters),
  })),
  ...goldenQueries.slice(0, 12).map((g): Request => ({
    kind: 'search',
    request: { q: g.q, facets: true, offset: 3, limit: 5 },
  })),
  { kind: 'search', request: { q: '' } },
  { kind: 'search', request: { q: 'react hooks', prefix: false, fuzzy: false, limit: 50 } },
  {
    kind: 'search',
    request: { q: Array.from({ length: 120 }, (_, i) => `token${i}`).join(' ') },
  },
  ...goldenSuggestions.map((s): Request => ({
    kind: 'suggest',
    request: withFilters({ q: s.q }, s.filters),
  })),
  // Invalid requests: same error class, code, and message.
  { kind: 'search', request: { q: 'react', limit: 0 } },
  { kind: 'search', request: { q: 'react', offset: -1 } },
  { kind: 'suggest', request: { q: 'react', limit: 1000 } },
];

type Comparable =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: { name: string; code: unknown; message: string } };

const describeError = (error: unknown): Comparable => {
  const e = error as { name: string; code: unknown; message: string };
  return { ok: false, error: { name: e.name, code: e.code, message: e.message } };
};

async function viaNode(loaded: LoadedIndex, r: Request): Promise<Comparable> {
  try {
    const value =
      r.kind === 'search'
        ? await loaded.index.search(r.request)
        : await loaded.index.suggest(r.request);
    return { ok: true, value };
  } catch (error) {
    return describeError(error);
  }
}

async function viaHost(host: Host, r: Request): Promise<Comparable> {
  const outcome: HostOutcome<unknown> =
    r.kind === 'search' ? await host.search(r.request) : await host.suggest(r.request);
  if (!outcome.ok) {
    expect(outcome.generationLost).toBe(false);
    return describeError(outcome.error);
  }
  expect(outcome.buildId).toBe(artifacts.manifest.buildId);
  return { ok: true, value: outcome.result };
}

let dir = '';
let expected: Comparable[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'yoursearch-parity-'));
  await writeFile(join(dir, 'manifest.json'), artifacts.manifestText);
  for (const [path, text] of artifacts.files) await writeFile(join(dir, path), text);
  const loaded = await openIndexFromDirectory(dir);
  expected = [];
  for (const r of REQUESTS) expected.push(await viaNode(loaded, r));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function hostWithBudget(budget: number): Promise<{ host: Host; calls: FetchCall[] }> {
  const { fetch, calls } = serveSite(artifacts);
  const host = await loadHost({
    manifestUrl: MANIFEST_URL,
    maxIndexRawBytes: 25 * 1024 * 1024,
    docStoreCacheBytes: budget,
    reloadPaths: new Set(),
    fetch,
    sha256: subtleSha256(globalThis.crypto),
    signal: new AbortController().signal,
  });
  return { host, calls };
}

const chunkFetches = (calls: readonly FetchCall[]): number =>
  calls.filter((c) => chunkPaths.some((p) => c.url.endsWith(`/${p}`))).length;

describe('Parity with the Node reference loader (T-P1, local host)', () => {
  it('the fixture spans several chunks and exercises every response kind', () => {
    expect(chunkPaths.length).toBeGreaterThan(5);
    const values = expected.filter((e) => e.ok).map((e) => e.value as Record<string, any>);
    expect(values.some((v) => Array.isArray(v.results) && v.results.length > 0)).toBe(true);
    expect(values.some((v) => v.facets !== undefined)).toBe(true);
    expect(values.some((v) => v.query?.truncated === true)).toBe(true);
    expect(values.some((v) => Array.isArray(v.suggestions) && v.suggestions.length > 0)).toBe(true);
    expect(expected.filter((e) => !e.ok)).toHaveLength(3);
    for (const v of values) expect(v.buildId).toBe(artifacts.manifest.buildId);
  });

  it('returns identical responses and errors for every request', async () => {
    const { host } = await hostWithBudget(8 * 1024 * 1024);
    for (const [i, r] of REQUESTS.entries()) {
      expect(await viaHost(host, r), JSON.stringify(r)).toStrictEqual(expected[i]);
    }
  });
});

describe('The cache budget never changes a response (T-K8)', () => {
  it.each([
    ['0', 0],
    ['the default (8 MiB)', 8 * 1024 * 1024],
    ['unbounded', Number.POSITIVE_INFINITY],
  ])('budget %s: identical to the Node loader, cold and warm', async (_name, budget) => {
    const { host, calls } = await hostWithBudget(budget);
    for (const pass of ['cold', 'warm']) {
      for (const [i, r] of REQUESTS.entries()) {
        expect(await viaHost(host, r), `${pass} ${JSON.stringify(r)}`).toStrictEqual(expected[i]);
      }
    }
    // The budgets did take effect: unbounded fetches each chunk at most once; 0 refetches.
    const fetches = chunkFetches(calls);
    if (budget === 0) expect(fetches).toBeGreaterThan(chunkPaths.length);
    else expect(fetches).toBeLessThanOrEqual(chunkPaths.length);
  });
});
