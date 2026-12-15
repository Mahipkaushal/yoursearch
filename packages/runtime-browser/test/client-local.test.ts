/**
 * The client over the real local executor: real host, real core, artifacts served by a
 * fake static site (planning review sections 7.0 to 7.5, 10.2; TD-28 M3-D5, M3-D14,
 * M3-D16). Covers generation loss end to end (T-G1, T-G5 to T-G7), error ownership
 * (T-ER1, T-ER3, T-ER4, T-ER7), retry with reload, destroy, the dynamically imported
 * executor, and the load-phase User Timing measures.
 */
import { YourSearchError } from '@yoursearch/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createClient, launchMainThread } from '../src/client.ts';
import { SearchClientError } from '../src/errors.ts';
import { createLocalLaunch, type LocalEnvironment } from '../src/executor/local-executor.ts';
import { loadHost } from '../src/host/host.ts';
import { subtleSha256 } from '../src/host/integrity.ts';
import {
  buildArtifacts,
  deferred,
  doc,
  fileName,
  manifestJson,
  MANIFEST_URL,
  must,
  replaceFile,
  respond,
  serveSite,
  settle,
  type Artifacts,
  type FetchCall,
} from './helpers.ts';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const word = (i: number): string =>
  `zq${LETTERS[Math.floor(i / 26)] ?? 'z'}${LETTERS[i % 26] ?? 'z'}`;
const id = (i: number): string => `d${String(i).padStart(2, '0')}`;

const artifacts = buildArtifacts(
  Array.from({ length: 40 }, (_, i) =>
    doc(id(i), { content: `Document ${i} mentions ${word(i)} among shared words about search.` }),
  ),
  { filters: ['type'], docStore: { chunkTargetBytes: 1024 } },
);
const partition = must(artifacts.manifest.partitions[0]);
const indexPath = partition.index.path;
const chunkPaths = partition.docStore.chunks.map((c) => c.path);
const sha256 = subtleSha256(globalThis.crypto);

function chunkOf(i: number): string {
  for (const path of chunkPaths) {
    const docs = JSON.parse(must(artifacts.files.get(path))) as Array<{ id: string }>;
    if (docs.some((d) => d.id === id(i))) return path;
  }
  throw new Error(`no chunk holds ${id(i)}`);
}

const searchDoc = (i: number) => ({ q: word(i), prefix: false, fuzzy: false });

type Intercept = Parameters<typeof serveSite>[1];

function setup(
  site: Artifacts = artifacts,
  options: { intercept?: Intercept; environment?: LocalEnvironment } = {},
) {
  const { fetch, calls } = serveSite(site, options.intercept);
  const client = createClient(
    { manifestUrl: MANIFEST_URL.href, worker: false },
    createLocalLaunch({ fetch, sha256, ...options.environment }),
  );
  const states: string[] = [];
  client.subscribe((state) => states.push(state.status));
  return { client, calls, states };
}

const requestsFor = (calls: readonly FetchCall[], path: string): FetchCall[] =>
  calls.filter((c) => c.url.split('/').at(-1) === path);

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loading and requests on the main thread', () => {
  it('reaches ready and returns exactly what the host returns (T-M1: buildId)', async () => {
    const { client, states } = setup();
    await client.preload();
    expect(client.state).toEqual({
      status: 'ready',
      execution: 'main-thread',
      integrity: 'verified',
    });
    expect(states[0]).toBe('loading');
    expect(states.at(-1)).toBe('ready');

    const { fetch } = serveSite(artifacts);
    const host = await loadHost({
      manifestUrl: MANIFEST_URL,
      maxIndexRawBytes: 25 * 1024 * 1024,
      docStoreCacheBytes: 8 * 1024 * 1024,
      reloadPaths: new Set(),
      fetch,
      sha256,
      signal: new AbortController().signal,
    });
    const viaClient = await client.search({ q: 'search', limit: 5 });
    const viaHost = await host.search({ q: 'search', limit: 5 });
    expect(viaHost.ok && viaHost.result).toStrictEqual(viaClient);
    expect(viaClient.buildId).toBe(artifacts.manifest.buildId);
    const suggestion = await client.suggest({ q: 'sea' });
    expect(suggestion.buildId).toBe(artifacts.manifest.buildId);
    expect(suggestion.suggestions.length).toBeGreaterThan(0);
  });

  it("reports integrity 'unavailable' without crypto.subtle", async () => {
    const { client } = setup(artifacts, { environment: { sha256: undefined } });
    await client.preload();
    expect(client.state).toMatchObject({ status: 'ready', integrity: 'unavailable' });
  });

  it('T-K10: without crypto.subtle, a chunk missing an indexed document gives core DOCSTORE_INVALID; the client stays ready', async () => {
    // The chunk holding d09, with d09 removed and padded with JSON whitespace to its declared
    // length. The manifest is unchanged, so only the SHA-256 check could notice, and it is
    // unavailable: the exact-length check passes and core finds the document missing.
    const target = chunkOf(9);
    const original = must(artifacts.files.get(target));
    const docs = JSON.parse(original) as Array<{ id: string }>;
    const without = JSON.stringify(docs.filter((d) => d.id !== id(9)));
    const padding = Buffer.byteLength(original) - Buffer.byteLength(without);
    expect(padding).toBeGreaterThan(0);
    const tampered = `${without.slice(0, -1)}${' '.repeat(padding)}]`;
    expect(Buffer.byteLength(tampered)).toBe(Buffer.byteLength(original));

    const { client, calls } = setup(artifacts, {
      environment: { sha256: undefined },
      intercept: (url) => (fileName(url) === target ? respond(tampered) : undefined),
    });
    await client.preload();
    const error = await rejection(client.search(searchDoc(9)));
    expect(error).toBeInstanceOf(YourSearchError);
    expect(error).toMatchObject({ code: 'DOCSTORE_INVALID' });
    expect(requestsFor(calls, target)).toHaveLength(1);
    expect(client.state).toEqual({
      status: 'ready',
      execution: 'main-thread',
      integrity: 'unavailable',
    });
    // The generation stays usable for documents in other chunks.
    const other = Array.from({ length: 40 }, (_, i) => i).find((i) => chunkOf(i) !== target);
    expect((await client.search(searchDoc(must(other)))).results.map((r) => r.id)).toEqual([
      id(must(other)),
    ]);
  });

  it('T-ER2 (main-thread path): core errors reach the caller as its YourSearchError; the client stays ready', async () => {
    const { client } = setup();
    const error = await rejection(client.search({ q: 'x', limit: 0 }));
    expect(error).toBeInstanceOf(YourSearchError);
    expect(error).toMatchObject({ code: 'QUERY_INVALID' });
    expect((error as Error).message).toMatch(/^QUERY_INVALID: (?!QUERY_INVALID)/);
    expect(client.state.status).toBe('ready');
  });

  it('runs the dynamically imported executor with the global fetch and crypto', async () => {
    const { fetch } = serveSite(artifacts);
    vi.stubGlobal('fetch', fetch);
    const client = createClient(
      { manifestUrl: MANIFEST_URL.href, worker: false },
      launchMainThread,
    );
    const response = await client.search(searchDoc(3));
    expect(response.results.map((r) => r.id)).toEqual([id(3)]);
    expect(client.state).toMatchObject({ execution: 'main-thread', integrity: 'verified' });
  });
});

describe('load errors (T-ER1, T-ER3, T-ER7)', () => {
  it('a manifest 404 is a retryable SearchClientError', async () => {
    const { client } = setup(artifacts, {
      intercept: (url) =>
        url.href === MANIFEST_URL.href
          ? respond('missing', { status: 404, url: url.href })
          : undefined,
    });
    await client.preload();
    expect(client.state).toMatchObject({
      status: 'error',
      error: { code: 'INDEX_FETCH_FAILED', retryable: true },
    });
    const error = await rejection(client.search({ q: 'x' }));
    expect(error).toBeInstanceOf(SearchClientError);
  });

  it("an analyzer mismatch is the caller's YourSearchError, with a core code, not retryable", async () => {
    const json = manifestJson(artifacts);
    json.analyzer.fingerprint = '0'.repeat(64);
    const tampered = { ...artifacts, manifestText: JSON.stringify(json) };
    const { client } = setup(tampered);
    const error = await rejection(client.search({ q: 'x' }));
    expect(error).toBeInstanceOf(YourSearchError);
    expect(client.state).toMatchObject({
      status: 'error',
      error: { code: 'ANALYZER_MISMATCH', retryable: false },
    });
  });

  it('a corrupted index fails verification; the retry refetches it with cache: reload', async () => {
    let corrupt = true;
    const { client, calls } = setup(artifacts, {
      intercept: (url) => {
        if (!corrupt || fileName(url) !== indexPath) return undefined;
        const text = must(artifacts.files.get(indexPath));
        return respond(text.replace('"', "'"), { url: url.href });
      },
    });
    await client.preload();
    expect(client.state).toMatchObject({
      status: 'error',
      error: { code: 'INDEX_INTEGRITY_FAILED', retryable: true },
    });
    const error = await rejection(client.search({ q: 'x' }));
    // Re-created at the executor boundary: a plain SearchClientError, as from a Worker.
    expect((error as object).constructor).toBe(SearchClientError);
    corrupt = false;
    await client.preload();
    expect(client.state.status).toBe('ready');
    expect(requestsFor(calls, indexPath).map((c) => c.init.cache)).toEqual(['default', 'reload']);
  });

  it('T-ER4 (load): an unexpected exception is a retryable INTERNAL_ERROR with its cause', async () => {
    const bug = new RangeError('digest exploded');
    const { client } = setup(artifacts, {
      environment: {
        sha256: () => {
          throw bug;
        },
      },
    });
    const error = await rejection(client.search({ q: 'x' }));
    expect(error).toBeInstanceOf(SearchClientError);
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR', retryable: true, cause: bug });
    expect((error as Error).message).toContain('RangeError: digest exploded');
    expect(client.state).toMatchObject({ error: { code: 'INTERNAL_ERROR', retryable: true } });
  });
});

describe('generation loss end to end (section 7.5)', () => {
  /** A site whose `path` answers with `respond()` once released; other files are normal. */
  function heldChunk(path: string) {
    const gate = deferred<Response>();
    let held = true;
    const intercept: Intercept = (url) => {
      if (fileName(url) !== path || !held) return undefined;
      held = false;
      return gate.promise;
    };
    return { gate, intercept };
  }

  it('T-G1: a chunk 404 rejects the search with E; the client goes ready -> error; later calls get E without fetching', async () => {
    const target = chunkOf(5);
    const { gate, intercept } = heldChunk(target);
    const { client, calls, states } = setup(artifacts, { intercept });
    await client.preload();
    const a = rejection(client.search(searchDoc(5)));
    await settle();
    // A suggestion computed before the failure is a valid result of a valid generation.
    const before = await client.suggest({ q: 'sea' });
    expect(before.buildId).toBe(artifacts.manifest.buildId);

    gate.resolve(respond('gone', { status: 404, url: `${MANIFEST_URL.href}/../${target}` }));
    const E = await a;
    expect(E).toBeInstanceOf(SearchClientError);
    expect(E).toMatchObject({ code: 'INDEX_FETCH_FAILED', retryable: true });
    expect((E as Error).message).toContain(target);
    expect(states.slice(-2)).toEqual(['ready', 'error']);
    expect(client.state).toEqual({
      status: 'error',
      error: { code: 'INDEX_FETCH_FAILED', message: (E as Error).message, retryable: true },
    });

    const requests = calls.length;
    expect(await rejection(client.search(searchDoc(6)))).toBe(E);
    expect(await rejection(client.suggest({ q: 'sea' }))).toBe(E);
    expect(calls).toHaveLength(requests);
  });

  it('T-G5: preload() starts a new generation with a fresh manifest and document store', async () => {
    const target = chunkOf(5);
    const { gate, intercept } = heldChunk(target);
    const { client, calls } = setup(artifacts, { intercept });
    await client.preload();
    const a = rejection(client.search(searchDoc(5)));
    await settle();
    gate.resolve(respond('gone', { status: 404 }));
    await a;

    // The retry revalidates the manifest (no-cache) and opens a new generation, which
    // fetches the chunk itself: nothing is reused from the lost generation.
    await client.preload();
    expect(client.state.status).toBe('ready');
    const response = await client.search(searchDoc(5));
    expect(response.results.map((r) => r.id)).toEqual([id(5)]);
    expect(response.buildId).toBe(artifacts.manifest.buildId);
    const manifestRequests = calls.filter((c) => c.url === MANIFEST_URL.href);
    expect(manifestRequests.map((c) => c.init.cache)).toEqual(['no-cache', 'no-cache']);
    // 404 is not a verification failure: no forced reload of the chunk.
    expect(requestsFor(calls, target).map((c) => c.init.cache)).toEqual(['default', 'default']);
  });

  it('T-G6: a transient chunk failure rejects only that request; the client stays ready', async () => {
    const target = chunkOf(7);
    let fail = true;
    const { client, states } = setup(artifacts, {
      intercept: (url) => {
        if (!fail || fileName(url) !== target) return undefined;
        fail = false;
        return respond('busy', { status: 503, url: url.href });
      },
    });
    await client.preload();
    const failing = rejection(client.search(searchDoc(7)));
    const suggestion = client.suggest({ q: 'sea' });
    const error = await failing;
    expect(error).toMatchObject({ code: 'INDEX_FETCH_FAILED', retryable: true });
    expect((await suggestion).suggestions.length).toBeGreaterThan(0);
    expect(states.at(-1)).toBe('ready');
    expect((await client.search(searchDoc(7))).results.map((r) => r.id)).toEqual([id(7)]);
  });

  const target = chunkOf(9);
  const original = must(artifacts.files.get(target));
  it.each<[string, Artifacts | (() => Response)]>([
    ['a size mismatch', () => respond(`${original} `)],
    ['a SHA-256 mismatch', () => respond(original.replace('Document', 'Documen7'))],
    ['invalid UTF-8', replaceFile(artifacts, target, new Uint8Array([0x5b, 0xff, 0x5d]))],
    ['malformed chunk JSON', replaceFile(artifacts, target, '{"not":"an array"}')],
  ])(
    'T-G7: %s invalidates with INDEX_INTEGRITY_FAILED; the retry reloads the chunk',
    async (_name, variant) => {
      let broken = true;
      const site = typeof variant === 'function' ? artifacts : variant;
      const { client, calls } = setup(site, {
        intercept: (url) => {
          if (typeof variant !== 'function' || !broken || fileName(url) !== target)
            return undefined;
          return variant();
        },
      });
      await client.preload();
      const E = await rejection(client.search(searchDoc(9)));
      expect((E as object).constructor).toBe(SearchClientError);
      expect(E).toMatchObject({ code: 'INDEX_INTEGRITY_FAILED', retryable: true });
      expect((E as Error).message).toContain(target);
      expect(client.state).toMatchObject({ status: 'error', error: { retryable: true } });
      expect(await rejection(client.suggest({ q: 'sea' }))).toBe(E);

      broken = false;
      await client.preload();
      await client.search(searchDoc(9)).catch(() => undefined);
      expect(requestsFor(calls, target).map((c) => c.init.cache)).toEqual(['default', 'reload']);
    },
  );
});

describe('destroy with real fetches', () => {
  it('T-X1: destroy() during the index download aborts it; waiters get ABORTED', async () => {
    const gate = deferred<Response>();
    const { client, calls } = setup(artifacts, {
      intercept: (url) => (fileName(url) === indexPath ? gate.promise : undefined),
    });
    const waiting = rejection(client.search({ q: 'x' }));
    await settle();
    expect(requestsFor(calls, indexPath)).toHaveLength(1);
    client.destroy();
    expect(must(requestsFor(calls, indexPath)[0]).init.signal?.aborted).toBe(true);
    expect(await waiting).toMatchObject({ code: 'ABORTED' });
    gate.resolve(respond(must(artifacts.files.get(indexPath))));
    await settle();
    expect(client.state.status).toBe('loading');
  });

  it('T-X2: destroy() while a chunk is fetched aborts the fetch; the search gets ABORTED', async () => {
    const target = chunkOf(11);
    const gate = deferred<Response>();
    const { client, calls } = setup(artifacts, {
      intercept: (url) => (fileName(url) === target ? gate.promise : undefined),
    });
    await client.preload();
    const pending = rejection(client.search(searchDoc(11)));
    await settle();
    client.destroy();
    expect(must(requestsFor(calls, target)[0]).init.signal?.aborted).toBe(true);
    expect(await pending).toMatchObject({
      code: 'ABORTED',
      message: 'ABORTED: the search client was destroyed',
    });
  });
});

describe('load-phase User Timing measures (M3-D14)', () => {
  const NAMES = [
    'yoursearch:manifest',
    'yoursearch:index-fetch',
    'yoursearch:verify',
    'yoursearch:parse',
    'yoursearch:open',
  ];

  it('records one measure per phase, with fixed names only', async () => {
    performance.clearMeasures();
    const { client } = setup();
    await client.preload();
    await client.search({ q: 'secretquery' });
    const measures = performance.getEntriesByType('measure').map((m) => m.name);
    expect(measures).toEqual(NAMES);
    expect(measures.join()).not.toContain('secretquery');
    performance.clearMeasures();
  });

  it('records no verify measure without crypto.subtle', async () => {
    performance.clearMeasures();
    const { client } = setup(artifacts, { environment: { sha256: undefined } });
    await client.preload();
    expect(performance.getEntriesByType('measure').map((m) => m.name)).toEqual(
      NAMES.filter((n) => n !== 'yoursearch:verify'),
    );
    performance.clearMeasures();
  });

  it('loads without the Performance API, or when measure() throws', async () => {
    vi.spyOn(performance, 'measure').mockImplementation(() => {
      throw new TypeError('measure options unsupported');
    });
    const throwing = setup();
    await throwing.client.preload();
    expect(throwing.client.state.status).toBe('ready');
    vi.restoreAllMocks();

    vi.stubGlobal('performance', undefined);
    const missing = setup();
    await missing.client.preload();
    expect(missing.client.state.status).toBe('ready');
  });
});
