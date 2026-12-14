/**
 * The controller over the real browser runtime, through its public API only
 * (`createSearchClient({ worker: false })`), against artifacts served over HTTP
 * (M4 planning review section 11.2: C-I1, C-I4, C-I5). The main-thread executor runs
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
    expect(c.getState().resultsKey).toEqual({ q: 'bravo' });
    expect(c.getState().client?.status).toBe('ready');
  });
});
