/**
 * The client over the real Worker runtime, in-process over a `MessageChannel` (structured
 * cloning and asynchronous delivery are real):
 *
 * - T-P2 (Vitest part): Worker and main-thread executors return identical responses and
 *   identical errors for the golden corpus (M3-D13).
 * - Generation loss and reload-path propagation end to end.
 * - Clone failures behave identically in both executors.
 * - T-WL8 for real: a malformed main-to-Worker message makes the Worker throw -> WORKER_FAILED.
 * - `createSearchClient` executor selection.
 */
import { YourSearchError, type SearchRequest, type SuggestRequest } from '@yoursearch/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { documents } from '../../../fixtures/corpus-dev/documents.ts';
import { goldenQueries, goldenSuggestions } from '../../../fixtures/corpus-dev/golden.ts';
import { DEV_CORPUS_SETTINGS } from '../../../fixtures/corpus-dev/settings.ts';
import { createClient, createSearchClient, type SearchClient } from '../src/client.ts';
import { SearchClientError } from '../src/errors.ts';
import { createLocalLaunch } from '../src/executor/local-executor.ts';
import { createWorkerLaunch } from '../src/executor/worker-executor.ts';
import { subtleSha256 } from '../src/host/integrity.ts';
import { FakeExecutor } from './fake-executor.ts';
import {
  buildArtifacts,
  deferred,
  fileName,
  MANIFEST_URL,
  must,
  respond,
  serveSite,
  type Artifacts,
  type FetchCall,
  waitFor,
} from './helpers.ts';
import { ChannelWorker } from './workers.ts';

const sha256 = subtleSha256(globalThis.crypto);
const golden = buildArtifacts(documents, {
  ...DEV_CORPUS_SETTINGS,
  docStore: { chunkTargetBytes: 4096 },
});

type Intercept = Parameters<typeof serveSite>[1];

const clients: SearchClient[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.destroy();
  vi.unstubAllGlobals();
});

function workerClient(site: Artifacts, intercept?: Intercept) {
  const { fetch, calls } = serveSite(site, intercept);
  const workers: ChannelWorker[] = [];
  const fallback = new FakeExecutor();
  const client = createClient(
    { manifestUrl: MANIFEST_URL.href },
    createWorkerLaunch(() => {
      const worker = new ChannelWorker({ fetch, sha256 });
      workers.push(worker);
      return worker;
    }, fallback.launch),
  );
  clients.push(client);
  return { client, calls, workers, fallback };
}

function localClient(site: Artifacts, intercept?: Intercept) {
  const { fetch, calls } = serveSite(site, intercept);
  const client = createClient(
    { manifestUrl: MANIFEST_URL.href, worker: false },
    createLocalLaunch({ fetch, sha256 }),
  );
  clients.push(client);
  return { client, calls };
}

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
  ...goldenQueries.slice(0, 8).map((g): Request => ({
    kind: 'search',
    request: { q: g.q, facets: true, offset: 3, limit: 5 },
  })),
  { kind: 'search', request: { q: '' } },
  { kind: 'search', request: { q: Array.from({ length: 120 }, (_, i) => `t${i}`).join(' ') } },
  ...goldenSuggestions.map((s): Request => ({
    kind: 'suggest',
    request: withFilters({ q: s.q }, s.filters),
  })),
  { kind: 'search', request: { q: 'react', limit: 0 } },
  { kind: 'suggest', request: { q: 'react', limit: 1000 } },
];

/** Run sequentially (latest-wins would otherwise supersede). */
async function runAll(client: SearchClient): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const r of REQUESTS) {
    const pending = r.kind === 'search' ? client.search(r.request) : client.suggest(r.request);
    out.push(
      await pending.then(
        (value) => ({ value }),
        (error: unknown) => ({
          error: {
            class: (error as Error).constructor.name,
            code: (error as { code?: unknown }).code,
            message: (error as Error).message,
          },
        }),
      ),
    );
  }
  return out;
}

describe('T-P2: Worker and main-thread parity (M3-D13)', () => {
  it('returns identical responses and errors for the golden corpus', async () => {
    const worker = workerClient(golden);
    const local = localClient(golden);
    await Promise.all([worker.client.preload(), local.client.preload()]);
    expect(worker.client.state).toEqual({
      status: 'ready',
      execution: 'worker',
      integrity: 'verified',
    });
    expect(local.client.state).toMatchObject({ execution: 'main-thread' });

    const [viaWorker, viaLocal] = [await runAll(worker.client), await runAll(local.client)];
    expect(viaWorker).toHaveLength(REQUESTS.length);
    expect(viaWorker).toStrictEqual(viaLocal);
    const errors = viaWorker.filter((o) => 'error' in (o as object));
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatchObject({ error: { class: 'YourSearchError', code: 'QUERY_INVALID' } });
    for (const outcome of viaWorker) {
      if ('value' in (outcome as object)) {
        expect((outcome as { value: { buildId: string } }).value.buildId).toBe(
          golden.manifest.buildId,
        );
      }
    }
  });

  it("T-W13 / T-ER2: a core error through the Worker is instanceof the caller's YourSearchError", async () => {
    const { client } = workerClient(golden);
    const error = await client.search({ q: 'x', offset: -1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(YourSearchError);
    expect((error as Error).message).toMatch(/^QUERY_INVALID: (?!QUERY_INVALID)/);
  });
});

describe('generation loss and reload paths end to end', () => {
  const partition = must(golden.manifest.partitions[0]);
  const target = must(partition.docStore.chunks[0]).path;
  /** A search whose results include the first document stored in the target chunk. */
  const firstDoc = must(
    (JSON.parse(must(golden.files.get(target))) as Array<{ title: string }>)[0],
  );
  const needsTarget = { q: firstDoc.title, limit: 50 };

  const requestsFor = (calls: readonly FetchCall[], path: string) =>
    calls.filter((c) => c.url.split('/').at(-1) === path);

  it('a chunk failing verification invalidates; the retry uses a new Worker that reloads the chunk', async () => {
    let corrupt = true;
    const { client, calls, workers } = workerClient(golden, (url) =>
      corrupt && fileName(url) === target
        ? respond(must(golden.files.get(target)).replace('"id"', '"Id"'))
        : undefined,
    );
    await client.preload();
    const E = await client.search(needsTarget).catch((e: unknown) => e);
    expect(E).toBeInstanceOf(SearchClientError);
    expect(E).toMatchObject({ code: 'INDEX_INTEGRITY_FAILED', retryable: true });
    expect((E as Error).message).toContain(target);
    expect(client.state).toMatchObject({ status: 'error', error: { retryable: true } });
    expect(must(workers[0]).terminated).toBe(true);
    await expect(client.suggest({ q: 're' })).rejects.toBe(E);

    corrupt = false;
    await client.preload();
    expect(workers).toHaveLength(2);
    expect(client.state).toMatchObject({ status: 'ready', execution: 'worker' });
    const response = await client.search(needsTarget);
    expect(response.buildId).toBe(golden.manifest.buildId);
    expect(requestsFor(calls, target).map((c) => c.init.cache)).toEqual(['default', 'reload']);
  });
});

describe('requests that cannot be cloned: identical in both executors', () => {
  const uncloneable = { q: 'react', transform: () => 'x' } as unknown as SearchRequest;

  it.each([
    ['Worker', workerClient],
    ['main thread', localClient],
  ])(
    '%s: REQUEST_NOT_CLONEABLE, repeatedly; the next valid request succeeds',
    async (_name, make) => {
      const { client } = make(golden);
      await client.preload();
      const errors = [];
      for (let i = 0; i < 3; i++)
        errors.push(await client.search(uncloneable).catch((e: unknown) => e));
      errors.push(await client.suggest(uncloneable as SuggestRequest).catch((e: unknown) => e));
      for (const error of errors) {
        expect(error).toBeInstanceOf(SearchClientError);
        expect(error).toMatchObject({ code: 'REQUEST_NOT_CLONEABLE', retryable: false });
      }
      expect((errors[0] as Error).message).toBe(
        'REQUEST_NOT_CLONEABLE: the search request cannot be structured-cloned (it may hold a function, a symbol, or a DOM node)',
      );
      expect((errors[3] as Error).message).toContain('the suggest request');
      expect(client.state.status).toBe('ready');
      expect((await client.search({ q: 'react' })).total).toBeGreaterThan(0);
    },
  );
});

describe('T-WL8: a malformed message to the Worker', () => {
  it('makes the Worker throw; after ready that is WORKER_FAILED (L8)', async () => {
    const { client, workers } = workerClient(golden);
    await client.preload();
    must(workers[0]).inject({ v: 1, type: 'search', id: 0, request: { q: 'x' } });
    await waitFor(() => client.state.status === 'error', 'the error state');
    expect(client.state).toMatchObject({ status: 'error', error: { code: 'WORKER_FAILED' } });
    expect(must(workers[0]).terminated).toBe(true);
    await expect(client.search({ q: 'react' })).rejects.toMatchObject({ code: 'WORKER_FAILED' });
  });

  it('before ready it falls back to the main thread', async () => {
    // Hold the index response: the Worker cannot reach `ready` while it is held, so the
    // malformed message is guaranteed to arrive before `ready` (L4, not L8).
    const indexName = must(golden.manifest.partitions[0]).index.path;
    const held = deferred<Response>();
    const { client, calls, workers, fallback } = workerClient(golden, (url) =>
      fileName(url) === indexName ? held.promise : undefined,
    );
    const loading = client.preload();
    await waitFor(
      () => calls.some((call) => fileName(new URL(call.url)) === indexName),
      'the Worker to request the index',
    );
    expect(client.state.status).toBe('loading');
    const worker = must(workers[0]);
    worker.inject('garbage');
    // Delivered and handled: the Worker threw, and the client terminated it and fell back.
    await waitFor(() => fallback.launches.length > 0, 'the main-thread fallback launch');
    expect(worker.terminated).toBe(true);
    // Only now let the terminated Worker's index request finish.
    held.resolve(
      respond(must(golden.files.get(indexName)), { url: new URL(indexName, MANIFEST_URL).href }),
    );
    expect(fallback.launches).toHaveLength(1);
    fallback.last.succeed();
    await loading;
    expect(client.state).toMatchObject({ fallback: 'failed', execution: 'main-thread' });
    expect(fallback.launches).toHaveLength(1);
  });
});

describe('createSearchClient', () => {
  it('worker: false runs on the main thread, without a fallback reason', async () => {
    const { fetch } = serveSite(golden);
    vi.stubGlobal('fetch', fetch);
    const client = createSearchClient({ manifestUrl: MANIFEST_URL.href, worker: false });
    clients.push(client);
    await client.preload();
    expect(client.state).toEqual({
      status: 'ready',
      execution: 'main-thread',
      integrity: 'verified',
    });
  });

  it("without Worker support the default falls back with 'unsupported'", async () => {
    const { fetch } = serveSite(golden);
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('Worker', undefined);
    const client = createSearchClient({ manifestUrl: MANIFEST_URL.href });
    clients.push(client);
    await client.preload();
    expect(client.state).toMatchObject({ execution: 'main-thread', fallback: 'unsupported' });
    expect((await client.search({ q: 'react' })).total).toBeGreaterThan(0);
  });

  it('a worker factory is used to construct the Worker', async () => {
    const { fetch } = serveSite(golden);
    const factory = vi.fn(() => new ChannelWorker({ fetch, sha256 }) as unknown as Worker);
    const client = createSearchClient({ manifestUrl: MANIFEST_URL.href, worker: factory });
    clients.push(client);
    await client.preload();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(client.state).toMatchObject({ execution: 'worker' });
  });
});
