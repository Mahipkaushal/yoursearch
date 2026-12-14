/**
 * The controller over the real browser runtime, through its public API only
 * (`createSearchClient({ worker: false })`), against artifacts served over HTTP
 * (M4 planning review section 11.2: C-I1 to C-I6). The main-thread executor runs
 * unmodified in Node: fetch, crypto.subtle (integrity 'verified'), and TextDecoder.
 */
import type { SearchRequest } from '@yoursearch/core';
import { createSearchClient, type SearchClient } from '@yoursearch/runtime-browser';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createSearchController,
  type SearchClientLike,
  type SearchController,
} from '../src/controller/controller.ts';
import { buildArtifacts, chunkOf, doc, serveSite, waitFor, type Site } from './site.ts';

// One document per chunk (each content is longer than the chunk target), so a chunk fault
// hits exactly one document.
const PADDING = ' filler'.repeat(200);
const artifacts = buildArtifacts(
  [
    doc('d1', `alpha worker runtime${PADDING}`),
    doc('d2', `bravo worker scheduler${PADDING}`),
    doc('d3', `charlie worker latest wins${PADDING}`),
    doc('d4', `delta documentation site${PADDING}`),
  ],
  { filters: ['type'], docStore: { chunkTargetBytes: 1024 } },
);

let site: Site | undefined;
let client: SearchClient | undefined;
let controller: SearchController | undefined;

afterEach(async () => {
  controller?.dispose();
  client?.destroy();
  await site?.close();
  site = undefined;
  client = undefined;
  controller = undefined;
});

/** The real client, with its search calls recorded. */
function counted(real: SearchClient): { like: SearchClientLike; searches: SearchRequest[] } {
  const searches: SearchRequest[] = [];
  const like: SearchClientLike = {
    get state() {
      return real.state;
    },
    subscribe: (listener) => real.subscribe(listener),
    preload: () => real.preload(),
    search: (request, options) => {
      searches.push(request);
      return real.search(request, options);
    },
  };
  return { like, searches };
}

async function setup(): Promise<{ like: SearchClientLike; searches: SearchRequest[] }> {
  site = await serveSite(artifacts);
  client = createSearchClient({ manifestUrl: site.manifestUrl, worker: false });
  controller = createSearchController({ debounceMs: 20 });
  const wrapped = counted(client);
  controller.connect(wrapped.like);
  return wrapped;
}

const ids = (c: SearchController): string[] => c.getState().results.map((r) => r.id);

describe('controller over the real runtime (C-I)', () => {
  it('C-I1: a typing burst gives one search whose results equal a direct search', async () => {
    const { searches } = await setup();
    const c = controller as SearchController;
    for (const text of ['w', 'wo', 'wor', 'work', 'worker']) c.setQuery(text);
    await waitFor(() => c.getState().status === 'ready');
    expect(searches.map((s) => s.q)).toEqual(['worker']);
    expect(c.getState().client).toMatchObject({
      status: 'ready',
      execution: 'main-thread',
      integrity: 'verified',
    });
    const direct = await (client as SearchClient).search({ q: 'worker' });
    expect(c.getState().results).toEqual(direct.results);
    expect(c.getState().total).toBe(3);
    expect(ids(c).sort()).toEqual(['d1', 'd2', 'd3']);
  });

  it('C-I4: a manifest 404 is an index error; retry after recovery shows results', async () => {
    site = await serveSite(artifacts);
    site.fail('manifest.json', 404);
    client = createSearchClient({ manifestUrl: site.manifestUrl, worker: false });
    controller = createSearchController({ debounceMs: 0, initialQuery: 'alpha' });
    const c = controller;
    c.connect(client);
    await waitFor(() => c.getState().status === 'error');
    expect(c.getState().error).toMatchObject({
      scope: 'index',
      code: 'INDEX_FETCH_FAILED',
      retryable: true,
    });
    site.heal();
    c.retry();
    await waitFor(() => c.getState().status === 'ready');
    expect(ids(c)).toEqual(['d1']);
    expect(c.getState().error).toBeNull();
  });

  it('C-I5: a chunk 404 after ready loses the generation; retry recovers', async () => {
    await setup();
    const c = controller as SearchController;
    c.setQuery('alpha', { immediate: true });
    await waitFor(() => c.getState().status === 'ready');
    expect(ids(c)).toEqual(['d1']);

    (site as Site).fail(chunkOf(artifacts, 'd2'), 404);
    c.setQuery('bravo', { immediate: true });
    await waitFor(() => c.getState().status === 'error');
    expect(c.getState().error).toMatchObject({
      scope: 'index',
      code: 'INDEX_FETCH_FAILED',
      retryable: true,
    });
    // The previous results stay visible with the error.
    expect(ids(c)).toEqual(['d1']);

    (site as Site).heal();
    c.retry();
    await waitFor(() => c.getState().status === 'ready' && ids(c)[0] === 'd2');
    expect(c.getState().resultsKey).toEqual({ q: 'bravo', filters: {} });
    expect(c.getState().client?.status).toBe('ready');
  });
});

// Twelve documents mentioning "guide", across two types and overlapping tags (C-I2, C-I3, C-I6).
const catalog = buildArtifacts(
  Array.from({ length: 12 }, (_, i) =>
    doc(`g${String(i).padStart(2, '0')}`, `guide number ${String(i)} about search`, {
      type: i % 3 === 0 ? 'post' : 'doc',
      tags: i % 2 === 0 ? ['react', 'ui'] : ['ui'],
    }),
  ),
  { filters: ['type', 'tags'] },
);

async function catalogController(
  options: Parameters<typeof createSearchController>[0],
): Promise<SearchController> {
  site = await serveSite(catalog);
  client = createSearchClient({ manifestUrl: site.manifestUrl, worker: false });
  controller = createSearchController({ debounceMs: 0, ...options });
  controller.connect(client);
  return controller;
}

describe('controller over the real runtime: filters and pages (C-I)', () => {
  it('C-I2: filters narrow the results; facets are disjunctive and keep selected values', async () => {
    const c = await catalogController({ facets: true, initialQuery: 'guide' });
    await waitFor(() => c.getState().status === 'ready');
    expect(c.getState().total).toBe(12);
    expect(c.getState().facets?.type).toEqual([
      { value: 'doc', count: 8 },
      { value: 'post', count: 4 },
    ]);
    c.toggleFilter('type', 'post');
    await waitFor(() => c.getState().status === 'ready');
    expect(c.getState().total).toBe(4);
    expect(c.getState().results.every((r) => r.document.type === 'post')).toBe(true);
    // Disjunctive: the type field's own counts ignore its own selection.
    expect(c.getState().facets?.type).toEqual([
      { value: 'doc', count: 8 },
      { value: 'post', count: 4 },
    ]);
    c.toggleFilter('tags', 'react');
    await waitFor(() => c.getState().status === 'ready');
    // post and react: i in {0, 6} of 0..11.
    expect(c.getState().total).toBe(2);
    expect(c.getState().facets?.tags).toContainEqual({ value: 'react', count: 2 });
    expect(c.getState().resultsKey).toEqual({
      q: 'guide',
      filters: { tags: ['react'], type: ['post'] },
    });
  });

  it('C-I3: concatenated pages equal one large request', async () => {
    const c = await catalogController({ pageSize: 5, initialQuery: 'guide' });
    await waitFor(() => c.getState().status === 'ready');
    while (c.getState().hasMore) {
      const before = c.getState().results.length;
      c.loadMore();
      await waitFor(() => c.getState().results.length > before && c.getState().status === 'ready');
    }
    const all = await (client as SearchClient).search({ q: 'guide', limit: 50 });
    expect(c.getState().results.map((r) => r.id)).toEqual(all.results.map((r) => r.id));
    expect(c.getState().results).toHaveLength(12);
    expect(new Set(c.getState().results.map((r) => r.id)).size).toBe(12);
  });

  it('C-I6: a filter field the index does not have is a query error; the client stays ready', async () => {
    const c = await catalogController({ initialQuery: 'guide' });
    await waitFor(() => c.getState().status === 'ready');
    c.toggleFilter('language', 'en');
    await waitFor(() => c.getState().status === 'error');
    expect(c.getState().error).toMatchObject({
      scope: 'query',
      code: 'QUERY_INVALID',
      retryable: false,
    });
    expect(c.getState().client?.status).toBe('ready');
    c.clearFilters();
    await waitFor(() => c.getState().status === 'ready');
    expect(c.getState().error).toBeNull();
  });
});
