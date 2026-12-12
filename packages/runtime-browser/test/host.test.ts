import { YourSearchError, type SearchResponse } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import { SearchClientError } from '../src/errors.ts';
import { ArtifactError, reloadPathOf } from '../src/host/fetch-artifact.ts';
import { isGenerationLoss, loadHost, type Host, type HostOptions } from '../src/host/host.ts';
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

const MiB = 1024 * 1024;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** A word that occurs in document `i` only. */
const word = (i: number): string =>
  `zq${LETTERS[Math.floor(i / 26)] ?? 'z'}${LETTERS[i % 26] ?? 'z'}`;
const id = (i: number): string => `d${String(i).padStart(2, '0')}`;

// 40 documents in small chunks, so searches can target different chunks.
const artifacts = buildArtifacts(
  Array.from({ length: 40 }, (_, i) =>
    doc(id(i), { content: `Document ${i} mentions ${word(i)} among shared words about search.` }),
  ),
  { filters: ['type'], docStore: { chunkTargetBytes: 1024 } },
);
const partition = must(artifacts.manifest.partitions[0]);
const indexPath = partition.index.path;
const chunkPaths = partition.docStore.chunks.map((c) => c.path);

/** The chunk path holding document `i`. */
function chunkOf(i: number): string {
  for (const path of chunkPaths) {
    const docs = JSON.parse(must(artifacts.files.get(path))) as Array<{ id: string }>;
    if (docs.some((d) => d.id === id(i))) return path;
  }
  throw new Error(`no chunk holds ${id(i)}`);
}

/** Documents in pairwise different chunks: first documents of the first chunks. */
const inChunk = (() => {
  const seen = new Map<string, number>();
  for (let i = 0; i < 40; i++) if (!seen.has(chunkOf(i))) seen.set(chunkOf(i), i);
  return [...seen.values()];
})();
const docInChunk = (n: number): number => must(inChunk[n]);

/** A search that matches exactly document `i` and hydrates its chunk only. */
const searchDoc = (i: number) => ({ q: word(i), prefix: false, fuzzy: false });

const chunkCalls = (calls: readonly FetchCall[], path?: string): FetchCall[] =>
  calls.filter((c) => {
    const name = c.url.split('/').at(-1) ?? '';
    return path === undefined ? chunkPaths.includes(name) : name === path;
  });

type Intercept = Parameters<typeof serveSite>[1];

async function load(
  site: Artifacts = artifacts,
  options: { intercept?: Intercept } & Partial<HostOptions> = {},
) {
  const { intercept, ...overrides } = options;
  const { fetch, calls } = serveSite(site, intercept);
  const controller = new AbortController();
  const progress: Array<[number, number]> = [];
  const host = await loadHost({
    manifestUrl: MANIFEST_URL,
    maxIndexRawBytes: 25 * MiB,
    docStoreCacheBytes: 8 * MiB,
    reloadPaths: new Set(),
    fetch,
    sha256: subtleSha256(globalThis.crypto),
    signal: controller.signal,
    onProgress: (loaded, total) => progress.push([loaded, total]),
    ...overrides,
  });
  return { host, calls, controller, progress };
}

async function loadError(site: Artifacts, options: Parameters<typeof load>[1] = {}) {
  try {
    await load(site, options);
  } catch (error) {
    return error;
  }
  throw new Error('expected the load to fail');
}

async function searchOk(host: Host, i: number): Promise<SearchResponse> {
  const outcome = await host.search(searchDoc(i));
  if (!outcome.ok) throw new Error(`search failed: ${String(outcome.error)}`);
  return outcome.result;
}

describe('loadHost: loading a generation', () => {
  it('loads the manifest and the index only; chunks are fetched on demand', async () => {
    const { host, calls, progress } = await load();
    expect(host.buildId).toBe(artifacts.manifest.buildId);
    expect(host.integrity).toBe('verified');
    expect(calls.map((c) => fileName(new URL(c.url)))).toEqual(['manifest.json', indexPath]);
    expect(must(calls[1]).init).toMatchObject({
      cache: 'default',
      credentials: 'same-origin',
      redirect: 'follow',
    });
    // Progress starts at 0 of the declared total, never decreases, and ends at the total.
    const total = partition.index.bytes;
    expect(progress[0]).toEqual([0, total]);
    expect(progress.at(-1)).toEqual([total, total]);
    for (let i = 1; i < progress.length; i++) {
      expect(must(progress[i])[0]).toBeGreaterThanOrEqual(must(progress[i - 1])[0]);
    }
  });

  it("reports integrity 'unavailable' without crypto.subtle and still serves searches (T-I3)", async () => {
    const { host } = await load(artifacts, { sha256: undefined });
    expect(host.integrity).toBe('unavailable');
    expect((await searchOk(host, 3)).results.map((r) => r.id)).toEqual([id(3)]);
  });

  it('fails with INDEX_FETCH_FAILED (retryable) when the index is missing', async () => {
    const error = await loadError(artifacts, {
      intercept: (url) =>
        fileName(url) === indexPath ? respond('gone', { status: 404, url: url.href }) : undefined,
    });
    expect(error).toMatchObject({ code: 'INDEX_FETCH_FAILED', retryable: true });
    expect(reloadPathOf(error)).toBeUndefined();
  });

  it('fails with INDEX_INTEGRITY_FAILED on a corrupted index; the retry reloads it (T-I1, T-I4)', async () => {
    const original = must(artifacts.files.get(indexPath));
    const corrupt = original.replace('"', "'"); // same length
    let served = 0;
    const intercept: Intercept = (url) => {
      if (fileName(url) !== indexPath) return undefined;
      served++;
      return respond(served === 1 ? corrupt : original, { url: url.href });
    };
    const error = await loadError(artifacts, { intercept });
    expect(error).toMatchObject({ code: 'INDEX_INTEGRITY_FAILED', retryable: true });
    expect(reloadPathOf(error)).toBe(indexPath);

    const retry = await load(artifacts, { intercept, reloadPaths: new Set([indexPath]) });
    expect(must(retry.calls[1]).init.cache).toBe('reload');
    expect(retry.host.buildId).toBe(artifacts.manifest.buildId);
  });

  it('propagates core INDEX_FORMAT_UNSUPPORTED for an index file that is not a partition', async () => {
    const error = await loadError(replaceFile(artifacts, indexPath, '{"format":"other"}'));
    expect(error).toBeInstanceOf(YourSearchError);
    expect(error).toMatchObject({ code: 'INDEX_FORMAT_UNSUPPORTED' });
  });

  it('two partitions: core INDEX_FORMAT_UNSUPPORTED from openIndex, no runtime pre-check (T-M9)', async () => {
    const json = manifestJson(artifacts);
    json.partitions.push({ ...json.partitions[0], id: 'second' });
    json.stats.documentCount *= 2;
    const twoPartitions: Artifacts = { ...artifacts, manifestText: JSON.stringify(json) };
    const { fetch, calls } = serveSite(twoPartitions);
    let error: unknown;
    try {
      await loadHost({
        manifestUrl: MANIFEST_URL,
        maxIndexRawBytes: 25 * MiB,
        docStoreCacheBytes: 0,
        reloadPaths: new Set(),
        fetch,
        sha256: subtleSha256(globalThis.crypto),
        signal: new AbortController().signal,
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(YourSearchError);
    expect(error).toMatchObject({ code: 'INDEX_FORMAT_UNSUPPORTED' });
    expect((error as Error).message).toContain('exactly one partition');
    // Both index files were downloaded first: the documented cost of leaving the rule to core.
    expect(calls.filter((c) => c.url.endsWith(indexPath))).toHaveLength(2);
  });

  it('rejects with ABORTED when the attempt is aborted while the index downloads', async () => {
    const controller = new AbortController();
    const { fetch } = serveSite(artifacts, (url, init) => {
      if (fileName(url) !== indexPath) return undefined;
      const signal = must(init.signal ?? undefined);
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(new TextEncoder().encode('{'));
          signal.addEventListener('abort', () => {
            stream.error(signal.reason);
          });
        },
      });
      queueMicrotask(() => {
        controller.abort();
      });
      return respond(body, { url: url.href });
    });
    let error: unknown;
    try {
      await loadHost({
        manifestUrl: MANIFEST_URL,
        maxIndexRawBytes: 25 * MiB,
        docStoreCacheBytes: 0,
        reloadPaths: new Set(),
        fetch,
        sha256: subtleSha256(globalThis.crypto),
        signal: controller.signal,
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SearchClientError);
    expect(error).toMatchObject({ code: 'ABORTED' });
  });
});

describe('Host requests', () => {
  it('search and suggest outcomes carry the generation buildId in the envelope and the result (T-M1)', async () => {
    const { host } = await load();
    const search = await host.search(searchDoc(5));
    const suggest = await host.suggest({ q: 'zqa' });
    for (const outcome of [search, suggest]) {
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      expect(outcome.buildId).toBe(artifacts.manifest.buildId);
      expect(outcome.result.buildId).toBe(artifacts.manifest.buildId);
    }
    expect(search.ok && search.result.results.map((r) => r.id)).toEqual([id(5)]);
    expect(suggest.ok && suggest.result.suggestions.length).toBeGreaterThan(0);
  });

  it('calls onReleased once, before the call returns: the engine phase is synchronous (T-L9, host level)', async () => {
    const { host } = await load();
    let released = 0;
    const search = host.search(searchDoc(7), () => released++);
    expect(released).toBe(1); // hydration (a chunk fetch) is still pending
    await search;
    const suggest = host.suggest({ q: 'zqa' }, () => released++);
    expect(released).toBe(2);
    await suggest;
    expect(released).toBe(2);
  });

  it('returns core QUERY_INVALID as a request error; the generation stays valid', async () => {
    const { host } = await load();
    for (const request of [{ q: 'search', limit: 0 }, { q: 5 } as unknown as { q: string }]) {
      const outcome = await host.search(request);
      expect(outcome.ok).toBe(false);
      if (outcome.ok) continue;
      expect(outcome.error).toBeInstanceOf(YourSearchError);
      expect(outcome.error).toMatchObject({ code: 'QUERY_INVALID' });
      expect(outcome.generationLost).toBe(false);
    }
    expect((await searchOk(host, 1)).results).toHaveLength(1);
  });
});

describe('Host document store', () => {
  it('fetches a chunk on hydration with the same exact-size and integrity rules', async () => {
    const { host, calls } = await load();
    await searchOk(host, docInChunk(0));
    const fetched = chunkCalls(calls);
    expect(fetched.map((c) => c.url.split('/').at(-1))).toEqual([chunkOf(docInChunk(0))]);
    expect(must(fetched[0]).init).toMatchObject({ cache: 'default', credentials: 'same-origin' });
  });

  it('deduplicates a chunk needed by concurrent searches (T-K1, host level)', async () => {
    const { host, calls } = await load();
    const target = docInChunk(1);
    const outcomes = await Promise.all([
      host.search(searchDoc(target)),
      host.search(searchDoc(target)),
    ]);
    expect(outcomes.every((o) => o.ok)).toBe(true);
    expect(chunkCalls(calls)).toHaveLength(1);
  });

  it('pins the chunks of the most recent search; with budget 0 everything else is refetched', async () => {
    const { host, calls } = await load(artifacts, { docStoreCacheBytes: 0 });
    const a = docInChunk(0);
    const b = docInChunk(1);
    await searchOk(host, a);
    await searchOk(host, a); // pinned: no refetch
    expect(chunkCalls(calls, chunkOf(a))).toHaveLength(1);
    await searchOk(host, b); // a's chunk is unpinned and evicted
    await searchOk(host, a);
    expect(chunkCalls(calls, chunkOf(a))).toHaveLength(2);
  });

  it('a chunk declared above maxIndexRawBytes fails the load before any artifact request', async () => {
    const largest = Math.max(...partition.docStore.chunks.map((c) => c.bytes));
    const error = await loadError(artifacts, { maxIndexRawBytes: largest - 1 });
    expect(error).toMatchObject({ code: 'INDEX_TOO_LARGE', retryable: false });
    expect((error as Error).message).toContain('which also limits each chunk');
  });
});

describe('Transient chunk failures keep the generation valid (T-G6, T-K7)', () => {
  const failures: Array<[string, (url: URL) => Response | Promise<Response>]> = [
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['HTTP 500', (url) => respond('error', { status: 500, url: url.href })],
    ['HTTP 503', (url) => respond('busy', { status: 503, url: url.href })],
    [
      'a stream that fails mid-body',
      (url) =>
        respond(
          new ReadableStream<Uint8Array>({
            start(stream) {
              stream.enqueue(new TextEncoder().encode('[{'));
              stream.error(new TypeError('connection reset'));
            },
          }),
          { url: url.href },
        ),
    ],
  ];

  it.each(failures)('%s fails only the requests needing the chunk', async (_name, fail) => {
    const target = docInChunk(0);
    const other = docInChunk(1);
    let failing = true;
    const { host, calls } = await load(artifacts, {
      intercept: (url) => (failing && fileName(url) === chunkOf(target) ? fail(url) : undefined),
    });
    const [a1, a2, b, s] = await Promise.all([
      host.search(searchDoc(target)),
      host.search(searchDoc(target)),
      host.search(searchDoc(other)),
      host.suggest({ q: 'zqa' }),
    ]);
    expect(a1.ok || a2.ok).toBe(false);
    if (a1.ok || a2.ok) return;
    expect(a1.error).toBeInstanceOf(SearchClientError);
    expect(a1.error).toMatchObject({ code: 'INDEX_FETCH_FAILED', retryable: true });
    expect(a2.error).toBe(a1.error); // one shared fetch, one error
    expect(a1.generationLost).toBe(false);
    expect(isGenerationLoss(a1.error)).toBe(false);
    expect(reloadPathOf(a1.error)).toBeUndefined();
    expect(b.ok).toBe(true);
    expect(s.ok).toBe(true);

    // Not cached: the next request fetches again and succeeds.
    failing = false;
    expect((await searchOk(host, target)).results.map((r) => r.id)).toEqual([id(target)]);
    expect(chunkCalls(calls, chunkOf(target))).toHaveLength(2);
  });

  it('a chunk redirected to another origin fails the request (not retryable) without invalidating', async () => {
    const target = docInChunk(0);
    const { host } = await load(artifacts, {
      intercept: (url) =>
        fileName(url) === chunkOf(target)
          ? respond('[]', { url: `https://cdn.example${url.pathname}` })
          : undefined,
    });
    const outcome = await host.search(searchDoc(target));
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toMatchObject({ code: 'INDEX_FETCH_FAILED', retryable: false });
    expect(outcome.generationLost).toBe(false);
    expect((await searchOk(host, docInChunk(1))).results).toHaveLength(1);
  });
});

describe('Generation invalidation (section 7.5 host rules; T-G7, T-G1 host level)', () => {
  const target = docInChunk(0);
  const targetPath = chunkOf(target);
  const original = must(artifacts.files.get(targetPath));
  const invalidUtf8 = (() => {
    const bytes = new Uint8Array(new TextEncoder().encode(original));
    bytes[Math.floor(bytes.length / 2)] = 0xff;
    return bytes;
  })();

  interface Cause {
    readonly name: string;
    readonly code: 'INDEX_FETCH_FAILED' | 'INDEX_INTEGRITY_FAILED';
    readonly reload: boolean;
    readonly site?: Artifacts;
    readonly intercept?: (url: URL) => Response;
  }
  const serveTarget =
    (make: (url: URL) => Response) =>
    (url: URL): Response =>
      make(url);
  const causes: Cause[] = [
    {
      name: 'HTTP 404',
      code: 'INDEX_FETCH_FAILED',
      reload: false,
      intercept: serveTarget((url) => respond('gone', { status: 404, url: url.href })),
    },
    {
      name: 'HTTP 410',
      code: 'INDEX_FETCH_FAILED',
      reload: false,
      intercept: serveTarget((url) => respond('gone', { status: 410, url: url.href })),
    },
    {
      name: 'more bytes than declared (T-S7)',
      code: 'INDEX_INTEGRITY_FAILED',
      reload: true,
      intercept: serveTarget((url) => respond(`${original} `, { url: url.href })),
    },
    {
      name: 'fewer bytes than declared',
      code: 'INDEX_INTEGRITY_FAILED',
      reload: true,
      intercept: serveTarget((url) => respond(original.slice(0, -1), { url: url.href })),
    },
    {
      name: 'a SHA-256 mismatch at the declared length (T-I2)',
      code: 'INDEX_INTEGRITY_FAILED',
      reload: true,
      intercept: serveTarget((url) =>
        respond(original.replace('search', 'seArch'), { url: url.href }),
      ),
    },
    {
      name: 'invalid UTF-8 with a matching hash',
      code: 'INDEX_INTEGRITY_FAILED',
      reload: true,
      site: replaceFile(artifacts, targetPath, invalidUtf8),
    },
    {
      name: 'malformed chunk JSON with a matching hash',
      code: 'INDEX_INTEGRITY_FAILED',
      reload: true,
      site: replaceFile(artifacts, targetPath, '{"not":"an array"}'),
    },
  ];

  it.each(causes)('$name invalidates the generation', async (cause) => {
    const held = docInChunk(1);
    const heldFetch = deferred<Response>();
    let heldSignal: AbortSignal | undefined;
    const { host, calls } = await load(cause.site ?? artifacts, {
      intercept: (url, init) => {
        if (fileName(url) === chunkOf(held)) {
          heldSignal = init.signal ?? undefined;
          return heldFetch.promise;
        }
        return fileName(url) === targetPath ? cause.intercept?.(url) : undefined;
      },
    });

    // B waits for another chunk; A hits the failing chunk.
    const b = host.search(searchDoc(held));
    const a = await host.search(searchDoc(target));
    expect(a.ok).toBe(false);
    if (a.ok) return;
    const e = a.error;
    expect(e).toBeInstanceOf(ArtifactError);
    expect(e).toMatchObject({ code: cause.code, retryable: true });
    expect((e as Error).message).toContain(targetPath);
    expect(a.generationLost).toBe(true);
    expect(isGenerationLoss(e)).toBe(true);
    expect(reloadPathOf(e)).toBe(cause.reload ? targetPath : undefined);

    // The in-flight fetch of B was aborted, and B settles with the same error E.
    expect(heldSignal?.aborted).toBe(true);
    heldFetch.resolve(respond(must(artifacts.files.get(chunkOf(held))), { url: 'x' }));
    expect(await b).toEqual({ ok: false, error: e, generationLost: true });

    // Afterwards nothing runs: every request resolves to E, and no chunk is fetched.
    const before = calls.length;
    let released = 0;
    const later = await Promise.all([
      host.search(searchDoc(docInChunk(2)), () => released++),
      host.search(searchDoc(target)),
      host.suggest({ q: 'zqa' }, () => released++),
    ]);
    for (const outcome of later)
      expect(outcome).toEqual({ ok: false, error: e, generationLost: true });
    expect(released).toBe(2);
    expect(calls.length).toBe(before);
  });

  it('a cached chunk does not help: requests after invalidation still resolve to E', async () => {
    const cached = docInChunk(1);
    const { host } = await load(artifacts, {
      intercept: (url) =>
        fileName(url) === targetPath ? respond('gone', { status: 404, url: url.href }) : undefined,
    });
    await searchOk(host, cached);
    const a = await host.search(searchDoc(target));
    expect(a.ok).toBe(false);
    const again = await host.search(searchDoc(cached));
    expect(again.ok).toBe(false);
    if (a.ok || again.ok) return;
    expect(again.error).toBe(a.error);
    expect(again.generationLost).toBe(true);
  });
});

describe('Disposal and fresh generations', () => {
  it('dispose aborts chunk fetches; outstanding and later requests resolve to ABORTED', async () => {
    let signal: AbortSignal | undefined;
    const pending = deferred<Response>();
    const { host } = await load(artifacts, {
      intercept: (url, init) => {
        if (!chunkPaths.includes(fileName(url))) return undefined;
        signal = init.signal ?? undefined;
        return pending.promise;
      },
    });
    const search = host.search(searchDoc(3));
    await settle();
    host.dispose();
    expect(signal?.aborted).toBe(true);
    const outcome = await search;
    expect(outcome).toMatchObject({ ok: false, generationLost: false, error: { code: 'ABORTED' } });
    expect(await host.suggest({ q: 'zqa' })).toMatchObject({
      ok: false,
      error: { code: 'ABORTED' },
    });
    host.dispose(); // idempotent
  });

  it("aborting the attempt's signal after loading disposes the host", async () => {
    const { host, controller } = await load();
    controller.abort();
    expect(await host.search(searchDoc(1))).toMatchObject({
      ok: false,
      error: { code: 'ABORTED' },
    });
  });

  it('a new generation shares no cache and no in-flight fetch with the previous one', async () => {
    const target = docInChunk(0);
    const slow = deferred<Response>();
    let held = true;
    const intercept: Intercept = (url) =>
      held && fileName(url) === chunkOf(target) ? slow.promise : undefined;
    const site = serveSite(artifacts, intercept);
    const options = {
      manifestUrl: MANIFEST_URL,
      maxIndexRawBytes: 25 * MiB,
      docStoreCacheBytes: 8 * MiB,
      reloadPaths: new Set<string>(),
      fetch: site.fetch,
      sha256: subtleSha256(globalThis.crypto),
    };
    const first = await loadHost({ ...options, signal: new AbortController().signal });
    const firstSearch = first.search(searchDoc(target)); // in flight in generation 1
    await searchOk(first, docInChunk(1)); // cached in generation 1

    held = false;
    const second = await loadHost({ ...options, signal: new AbortController().signal });
    await searchOk(second, target);
    await searchOk(second, docInChunk(1));
    expect(chunkCalls(site.calls, chunkOf(target))).toHaveLength(2); // not joined
    expect(chunkCalls(site.calls, chunkOf(docInChunk(1)))).toHaveLength(2); // not reused

    // Ending generation 1 does not touch generation 2.
    first.dispose();
    expect(await firstSearch).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect((await searchOk(second, target)).results).toHaveLength(1);
  });

  it('a chunk that failed verification is fetched with cache: reload by the next generation (M3-D16)', async () => {
    const target = docInChunk(0);
    const path = chunkOf(target);
    const original = must(artifacts.files.get(path));
    let corrupt = true;
    const intercept: Intercept = (url) =>
      fileName(url) === path
        ? respond(corrupt ? original.replace('search', 'seArch') : original, { url: url.href })
        : undefined;
    const first = await load(artifacts, { intercept });
    const failed = await first.host.search(searchDoc(target));
    expect(failed.ok).toBe(false);
    const reloadPath = failed.ok ? undefined : reloadPathOf(failed.error);
    expect(reloadPath).toBe(path);

    corrupt = false;
    const second = await load(artifacts, { intercept, reloadPaths: new Set([must(reloadPath)]) });
    await searchOk(second.host, target);
    expect(must(chunkCalls(second.calls, path)[0]).init.cache).toBe('reload');
    expect(must(chunkCalls(second.calls)[0]).url).toContain(path);
  });
});
