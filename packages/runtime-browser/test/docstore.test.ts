import type { FileRef, StoredDocument } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import { SearchClientError } from '../src/errors.ts';
import { DocStore, parseChunk, type Chunk, type DocStoreOptions } from '../src/host/docstore.ts';
import { ArtifactError, reloadPathOf } from '../src/host/fetch-artifact.ts';
import { deferred, must, settle, type Deferred } from './helpers.ts';

const PARTITION = 'main';

const ref = (i: number, bytes: number): FileRef => ({
  path: `main.docs.${i}.json`,
  bytes,
  sha256: '0'.repeat(64),
});

/** A chunk holding one minimal document; only identity matters to the store. */
const chunkFor = (path: string): Chunk => [{ id: `doc-in-${path}` } as unknown as StoredDocument];

interface Load {
  readonly path: string;
  readonly signal: AbortSignal;
  readonly result: Deferred<Chunk>;
}

/**
 * A store over chunks of the given declared sizes. Loads resolve immediately unless
 * `manual` is set, in which case the test settles each `loads[i].result`.
 */
function setup(
  budgetBytes: number,
  sizes: readonly number[] = [100, 100, 100, 100, 100],
  options: { manual?: boolean; onLoadError?: DocStoreOptions['onLoadError'] } = {},
) {
  const refs = sizes.map((bytes, i) => ref(i, bytes));
  const loads: Load[] = [];
  const store = new DocStore({
    budgetBytes,
    resolve: (partitionId, chunk) => (partitionId === PARTITION ? refs[chunk] : undefined),
    load: (r, signal) => {
      const result = deferred<Chunk>();
      loads.push({ path: r.path, signal, result });
      if (options.manual !== true) result.resolve(chunkFor(r.path));
      return result.promise;
    },
    ...(options.onLoadError === undefined ? {} : { onLoadError: options.onLoadError }),
  });
  const get = (chunk: number): Promise<Chunk> => store.reader.getChunk(PARTITION, chunk);
  const path = (chunk: number): string => must(refs[chunk]).path;
  const loadsOf = (chunk: number): number => loads.filter((l) => l.path === path(chunk)).length;
  return { store, refs, loads, get, path, loadsOf };
}

/** Run one "search" requesting `chunks`, wait for them, and return its usage. */
async function searchFor(store: DocStore, seq: number, chunks: readonly number[]) {
  const { value, usage } = store.capture(seq, () =>
    Promise.all(chunks.map((c) => store.reader.getChunk(PARTITION, c))),
  );
  await value;
  return usage;
}

const rejection = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
};

describe('DocStore: in-flight deduplication (T-K1)', () => {
  it('concurrent requests for one chunk share one load and receive the same array', async () => {
    const { get, loadsOf, loads } = setup(1000, [100], { manual: true });
    const requests = [get(0), get(0), get(0)];
    expect(loads).toHaveLength(1);
    must(loads[0]).result.resolve(chunkFor('x'));
    const [a, b, c] = await Promise.all(requests);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(loadsOf(0)).toBe(1);
  });

  it('requests from different searches share an in-flight load', async () => {
    const { store, loads } = setup(1000, [100], { manual: true });
    const first = store.capture(1, () => store.reader.getChunk(PARTITION, 0));
    const second = store.capture(2, () => store.reader.getChunk(PARTITION, 0));
    expect(loads).toHaveLength(1);
    must(loads[0]).result.resolve(chunkFor('x'));
    expect(await first.value).toBe(await second.value);
  });

  it('a cached chunk is served without loading again', async () => {
    const { get, loadsOf } = setup(1000);
    const first = await get(0);
    expect(await get(0)).toBe(first);
    expect(loadsOf(0)).toBe(1);
  });
});

describe('DocStore: LRU eviction and accounting (T-K2, T-K3)', () => {
  it('evicts the least recently used unpinned chunk first; a hit refreshes recency', async () => {
    const { store, get, path, loadsOf } = setup(300);
    await get(0);
    await get(1);
    await get(2);
    await get(0); // 0 is now the most recently used
    await get(3); // over budget: 1 is the least recently used
    expect(store.stats().cached).toEqual([path(2), path(0), path(3)]);
    await get(1);
    expect(loadsOf(1)).toBe(2);
    expect(store.stats().cached).toEqual([path(0), path(3), path(1)]);
  });

  it('accounts declared FileRef.bytes and stays within budget without pins', async () => {
    const { store, get, path, refs } = setup(300, [120, 30, 250, 70, 10]);
    const declared = new Map(refs.map((r) => [r.path, r.bytes]));
    for (const chunk of [0, 1, 2, 3, 4]) {
      await get(chunk);
      const stats = store.stats();
      expect(stats.cachedBytes).toBeLessThanOrEqual(300);
      expect(stats.cachedBytes).toBe(
        stats.cached.reduce((sum, p) => sum + must(declared.get(p)), 0),
      );
    }
    // Loading 2 (total 400) evicts 0; loading 3 (total 350) evicts 1, then 2, until the
    // total is within budget.
    expect(store.stats().cached).toEqual([path(3), path(4)]);
  });
});

describe('DocStore: pinning (T-K4, T-K5, T-K6)', () => {
  it('keeps the chunks of the most recent completed search under pressure, then releases them', async () => {
    const { store, get, path, loadsOf } = setup(200);
    store.pin(await searchFor(store, 1, [0, 1]));
    await get(2);
    await get(3);
    await get(4);
    expect(store.stats().pinned).toEqual([path(0), path(1)]);
    expect(store.stats().cached).toEqual([path(0), path(1)]); // unpinned entries evicted
    await get(0);
    expect(loadsOf(0)).toBe(1);

    store.pin(await searchFor(store, 2, [2]));
    // 0 and 1 are unpinned now; the least recently used (1) goes until within budget.
    expect(store.stats()).toMatchObject({
      pinned: [path(2)],
      cached: [path(0), path(2)],
      cachedBytes: 200,
    });
  });

  it('an earlier request completing later does not replace the pins of a later one', async () => {
    const { store, path } = setup(0);
    const earlier = await searchFor(store, 1, [0]);
    store.pin(await searchFor(store, 2, [1]));
    store.pin(earlier);
    expect(store.stats().pinned).toEqual([path(1)]);
    expect(store.stats().cached).toEqual([path(1)]);
  });

  it('serves a chunk larger than the budget and retains it only while pinned (T-K5)', async () => {
    const { store, get, path, loadsOf } = setup(100, [500, 50]);
    await get(0);
    expect(store.stats().cached).toEqual([]); // evicted at once
    // A search whose chunk was evicted while it ran: pin re-inserts it from the usage.
    store.pin(await searchFor(store, 1, [0]));
    expect(loadsOf(0)).toBe(2);
    expect(store.stats()).toMatchObject({ cached: [path(0)], cachedBytes: 500, pinned: [path(0)] });
    store.pin(await searchFor(store, 2, [1]));
    expect(store.stats()).toMatchObject({ cached: [path(1)], cachedBytes: 50 });
  });

  it('budget 0 keeps only pinned chunks; everything else is fetched again (T-K6)', async () => {
    const { store, get, path, loadsOf } = setup(0);
    await get(0);
    await get(0);
    expect(loadsOf(0)).toBe(2);
    store.pin(await searchFor(store, 1, [1, 2]));
    await get(1);
    await get(2);
    expect(loadsOf(1)).toBe(1);
    expect(loadsOf(2)).toBe(1);
    expect(store.stats()).toMatchObject({ cached: [path(1), path(2)], cachedBytes: 200 });
  });

  it('records only the chunks requested during capture', async () => {
    const { store, get, path } = setup(1000);
    await get(3); // cached, outside any capture
    const usage = await searchFor(store, 1, [0, 3]);
    await get(4);
    expect([...usage.loaded.keys()].sort()).toEqual([path(0), path(3)].sort());
  });
});

describe('DocStore: failed loads (T-K7)', () => {
  it('is never cached; every waiter gets the same error; the next request loads again', async () => {
    const errors: unknown[] = [];
    const { store, get, loads, loadsOf } = setup(1000, [100], {
      manual: true,
      onLoadError: (error) => errors.push(error),
    });
    const waiters = [get(0), get(0)];
    const failure = new SearchClientError('INDEX_FETCH_FAILED', 'offline', { retryable: true });
    must(loads[0]).result.reject(failure);
    const [a, b] = await Promise.all(waiters.map(rejection));
    expect(a).toBe(failure);
    expect(b).toBe(failure);
    expect(errors).toEqual([failure]);
    expect(store.stats()).toMatchObject({ cached: [], inFlight: [] });

    const retry = get(0);
    expect(loadsOf(0)).toBe(2);
    must(loads[1]).result.resolve(chunkFor('x'));
    await expect(retry).resolves.toHaveLength(1);
  });

  it('calls onLoadError synchronously, before any waiter observes the failure', async () => {
    const order: string[] = [];
    const { get, loads } = setup(1000, [100], {
      manual: true,
      onLoadError: () => order.push('onLoadError'),
    });
    const waiter = get(0).catch(() => order.push('waiter'));
    must(loads[0]).result.reject(new Error('boom'));
    await waiter;
    expect(order).toEqual(['onLoadError', 'waiter']);
  });

  it('onLoadError may dispose the store: every other waiter then gets the disposal error', async () => {
    const holder: { store?: DocStore } = {};
    const lost = new SearchClientError('INDEX_INTEGRITY_FAILED', 'lost', { retryable: true });
    const { store, get, loads } = setup(1000, [100, 100], {
      manual: true,
      onLoadError: () => {
        holder.store?.dispose(lost);
      },
    });
    holder.store = store;
    const failing = get(0);
    const other = get(1);
    must(loads[0]).result.reject(lost);
    expect(await rejection(failing)).toBe(lost);
    expect(await rejection(other)).toBe(lost);
    expect(must(loads[1]).signal.aborted).toBe(true);
  });
});

describe('DocStore: disposal (T-K9)', () => {
  it('rejects waiters with the disposal error, aborts loads, and clears both maps', async () => {
    const errors: unknown[] = [];
    const { store, get, loads } = setup(1000, [100, 100, 100], {
      manual: true,
      onLoadError: (error) => errors.push(error),
    });
    const cached = get(2);
    must(loads[0]).result.resolve(chunkFor('c'));
    await cached;
    const waiters = [get(0), get(0), get(1)];
    expect(store.stats().inFlight).toHaveLength(2);

    const destroyed = new SearchClientError('ABORTED', 'destroyed', { retryable: false });
    store.dispose(destroyed);
    for (const error of await Promise.all(waiters.map(rejection))) expect(error).toBe(destroyed);
    expect(loads.every((l) => l.signal.aborted)).toBe(true);
    expect(store.stats()).toEqual({ cached: [], cachedBytes: 0, pinned: [], inFlight: [] });

    // Late settlement of an aborted load changes nothing and reports nothing.
    must(loads[1]).result.resolve(chunkFor('late'));
    must(loads[2]).result.reject(new Error('late failure'));
    await settle();
    expect(store.stats().cached).toEqual([]);
    expect(errors).toEqual([]);

    // Later requests reject with the same error; a second dispose changes nothing.
    store.dispose(new SearchClientError('ABORTED', 'other', { retryable: false }));
    expect(await rejection(get(2))).toBe(destroyed);
    expect(loads).toHaveLength(3);
  });

  it('pin after disposal does nothing', async () => {
    const { store } = setup(1000);
    const usage = await searchFor(store, 1, [0]);
    store.dispose(new SearchClientError('ABORTED', 'destroyed', { retryable: false }));
    store.pin(usage);
    expect(store.stats()).toEqual({ cached: [], cachedBytes: 0, pinned: [], inFlight: [] });
  });
});

describe('DocStore: chunks the manifest does not list', () => {
  it('rejects with INTERNAL_ERROR (core validates chunk numbers, so this is a defect)', async () => {
    const { store } = setup(1000, [100]);
    for (const request of [
      store.reader.getChunk(PARTITION, 5),
      store.reader.getChunk('other', 0),
    ]) {
      const error = await rejection(request);
      expect(error).toBeInstanceOf(SearchClientError);
      expect((error as SearchClientError).code).toBe('INTERNAL_ERROR');
    }
  });
});

describe('parseChunk (malformed chunk JSON, T-G7 at unit level)', () => {
  it('accepts a JSON array of objects with a string id', () => {
    expect(parseChunk('[{"id":"a","title":"A"},{"id":"b"}]', 'c.json')).toEqual([
      { id: 'a', title: 'A' },
      { id: 'b' },
    ]);
    expect(parseChunk('[]', 'c.json')).toEqual([]);
  });

  it.each([
    ['invalid JSON', '[{"id":"a"'],
    ['not an array', '{"id":"a"}'],
    ['a null entry', '[null]'],
    ['an array entry', '[["a"]]'],
    ['a number entry', '[1]'],
    ['an entry without id', '[{"title":"A"}]'],
    ['a non-string id', '[{"id":7}]'],
  ])('rejects %s as INDEX_INTEGRITY_FAILED (malformed), reloaded on retry', (_name, text) => {
    let error: unknown;
    try {
      parseChunk(text, 'main.docs.0.json');
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ArtifactError);
    expect(error).toMatchObject({
      name: 'SearchClientError',
      code: 'INDEX_INTEGRITY_FAILED',
      retryable: true,
      reason: 'malformed',
      reloadOnRetry: true,
    });
    expect((error as Error).message).toContain('main.docs.0.json');
    expect(reloadPathOf(error)).toBe('main.docs.0.json');
  });
});
