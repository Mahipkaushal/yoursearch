/**
 * The Worker executor's lifecycle contract (planning review section 6.5, L1 to L16; section
 * 7.4 fallback triggers; section 7.5 settlement), driven through the client with a
 * scriptable Worker: T-WL1 to T-WL7, T-WL9 to T-WL12, T-W8 to T-W10, T-G2, reload-path
 * propagation, and clone failures.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createClient, type ClientState } from '../src/client.ts';
import { SearchClientError, type SerializedError } from '../src/errors.ts';
import { createWorkerLaunch, type WorkerFactory } from '../src/executor/worker-executor.ts';
import { BUILD_A, BUILD_B, FakeExecutor } from './fake-executor.ts';
import { settle } from './helpers.ts';
import { fakeWorkers, type FakeWorker } from './workers.ts';

const MANIFEST = 'https://site.test/search/manifest.json';

afterEach(() => {
  vi.useRealTimers();
});

function setup(factory?: WorkerFactory) {
  const workers = fakeWorkers();
  const fallback = new FakeExecutor();
  const client = createClient(
    { manifestUrl: MANIFEST },
    createWorkerLaunch(factory ?? workers.factory, fallback.launch),
  );
  const states: ClientState[] = [];
  client.subscribe((state) => states.push(state));
  const worker = (): FakeWorker => {
    const last = workers.all.at(-1);
    if (last === undefined) throw new Error('no Worker created');
    return last;
  };
  return { client, workers, fallback, states, worker };
}

async function readyClient() {
  const t = setup();
  const loading = t.client.preload();
  t.worker().start();
  await loading;
  return t;
}

const statuses = (states: readonly ClientState[]): string[] => states.map((s) => s.status);

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );
}

const clientError = (code = 'INDEX_FETCH_FAILED', retryable = true): SerializedError =>
  ({
    origin: 'client',
    code,
    message: 'the request for artifact p.docs.json returned HTTP 404',
    retryable,
  }) as SerializedError;

function expectWorkerFailed(error: unknown): void {
  expect(error).toBeInstanceOf(SearchClientError);
  expect(error).toMatchObject({ code: 'WORKER_FAILED', retryable: true });
}

describe('startup and handshake', () => {
  it('L1: init is sent only after a compatible hello, with the absolute URL, limits, and reload paths', () => {
    const { client, worker } = setup();
    void client.preload();
    expect(worker().posted).toEqual([]);
    worker().hello();
    expect(worker().inits).toEqual([
      {
        v: 1,
        type: 'init',
        manifestUrl: MANIFEST,
        limits: { maxIndexRawBytes: 25 * 1024 * 1024, docStoreCacheBytes: 8 * 1024 * 1024 },
        reloadPaths: [],
      },
    ]);
    expect(client.state.status).toBe('loading');
  });

  it("L6: a valid ready gives execution 'worker' with the reported integrity", async () => {
    const { client, worker, states } = setup();
    const loading = client.preload();
    worker().hello();
    worker().ready(BUILD_A, 'unavailable');
    await loading;
    expect(client.state).toEqual({
      status: 'ready',
      execution: 'worker',
      integrity: 'unavailable',
    });
    expect(statuses(states)).toEqual(['loading', 'ready']);
  });

  it('forwards progress; progress never implies readiness (T-WL9)', () => {
    const { client, worker, states } = setup();
    void client.preload();
    worker().hello();
    worker().progress(0, null);
    worker().progress(0, 100);
    worker().progress(100, 100);
    expect(client.state).toEqual({ status: 'loading', loadedBytes: 100, totalBytes: 100 });
    expect(states).toHaveLength(3);
  });

  it('L3 / T-WL1: a stalled load has no timeout; destroy removes listeners and terminates', async () => {
    vi.useFakeTimers();
    const { client, worker, fallback } = setup();
    void client.preload();
    worker().hello();
    worker().progress(10, 100);
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(client.state).toEqual({ status: 'loading', loadedBytes: 10, totalBytes: 100 });
    expect(worker().terminated).toBe(false);
    client.destroy();
    expect(worker().listenerCount).toBe(0);
    expect(worker().terminated).toBe(true);
    expect(fallback.launches).toHaveLength(0);
  });

  it('T-WL3 / L9: messages after destroy, even ones already queued, change nothing', async () => {
    const { client, worker, states } = setup();
    void client.preload();
    worker().hello();
    client.destroy();
    const listener = worker().everAdded.get('message')?.[0];
    expect(() =>
      listener?.({
        data: { v: 1, type: 'ready', integrity: 'verified', buildId: BUILD_A },
      } as unknown as Event),
    ).not.toThrow();
    worker().crash();
    await settle();
    expect(statuses(states)).toEqual(['loading']);
  });
});

describe('fallback before ready (section 7.4)', () => {
  async function fallsBack(
    trigger: (t: ReturnType<typeof setup>) => void,
    factory?: WorkerFactory,
  ) {
    const t = setup(factory);
    const loading = t.client.preload();
    trigger(t);
    await settle();
    expect(t.fallback.launches).toHaveLength(1);
    expect(t.fallback.last.config.manifestUrl.href).toBe(MANIFEST);
    t.fallback.last.succeed();
    await loading;
    return t;
  }

  it.each<[string, (t: ReturnType<typeof setup>) => void]>([
    [
      'an error event before hello',
      (t) => {
        t.worker().crash();
      },
    ],
    [
      'an error event after hello (L4)',
      (t) => {
        t.worker().hello();
        t.worker().crash();
      },
    ],
    [
      'messageerror before ready (T-WL7)',
      (t) => {
        t.worker().hello();
        t.worker().messageError();
      },
    ],
    [
      'an unexpected-origin init error (T-W10)',
      (t) => {
        t.worker().hello();
        t.worker().error(null, { origin: 'unexpected', name: 'TypeError', message: 'bug' });
      },
    ],
    [
      'ready before hello (L7)',
      (t) => {
        t.worker().ready();
      },
    ],
    [
      'ready without buildId (L15)',
      (t) => {
        t.worker().hello();
        t.worker().emit({ v: 1, type: 'ready', integrity: 'verified' });
      },
    ],
    [
      'ready with a numeric buildId (L15)',
      (t) => {
        t.worker().hello();
        t.worker().ready(42);
      },
    ],
    [
      'ready with a malformed buildId (L15)',
      (t) => {
        t.worker().hello();
        t.worker().ready('A'.repeat(64));
      },
    ],
    [
      'a malformed message',
      (t) => {
        t.worker().hello();
        t.worker().emit({ v: 2, type: 'ready' });
      },
    ],
    [
      'decreasing progress',
      (t) => {
        t.worker().hello();
        t.worker().progress(50, 100);
        t.worker().progress(40, 100);
      },
    ],
    [
      'a second hello',
      (t) => {
        t.worker().hello();
        t.worker().hello();
      },
    ],
    [
      'an init error with a malformed reload path',
      (t) => {
        t.worker().hello();
        t.worker().error(null, clientError('INDEX_INTEGRITY_FAILED'), false, '../x.json');
      },
    ],
  ])("%s -> fallback 'failed', load restarted on the main thread", async (_name, trigger) => {
    const t = await fallsBack(trigger);
    expect(t.client.state).toEqual({
      status: 'ready',
      execution: 'main-thread',
      integrity: 'verified',
      fallback: 'failed',
    });
    expect(t.worker().terminated).toBe(true);
    expect(t.worker().listenerCount).toBe(0);
  });

  it.each([
    ['protocol', { protocol: 2 }],
    ['runtime', { runtime: '@yoursearch/runtime-browser@9.9.9' }],
  ])(
    "L2 / T-W8: an incompatible hello (%s) -> 'mismatch'; init is never sent",
    async (_name, overrides) => {
      const t = await fallsBack((s) => {
        s.worker().hello(overrides);
      });
      expect(t.client.state).toMatchObject({ fallback: 'mismatch', execution: 'main-thread' });
      expect(t.worker().inits).toEqual([]);
      expect(t.worker().terminated).toBe(true);
    },
  );

  it("no Worker support -> 'unsupported'", async () => {
    const t = await fallsBack(
      () => undefined,
      () => undefined,
    );
    expect(t.client.state).toMatchObject({ fallback: 'unsupported' });
  });

  it("a factory that throws (CSP) -> 'blocked'", async () => {
    const t = await fallsBack(
      () => undefined,
      () => {
        throw new DOMException('blocked by CSP', 'SecurityError');
      },
    );
    expect(t.client.state).toMatchObject({ fallback: 'blocked' });
  });

  it('a failed main-thread fallback gives its error state', async () => {
    const t = setup();
    const loading = t.client.preload();
    t.worker().crash();
    await settle();
    t.fallback.last.fail(
      new SearchClientError('INDEX_FETCH_FAILED', 'offline', { retryable: true }),
    );
    await loading;
    expect(t.client.state).toMatchObject({
      status: 'error',
      error: { code: 'INDEX_FETCH_FAILED' },
    });
  });

  it('destroy during the fallback load starts nothing more', async () => {
    const t = setup();
    void t.client.preload();
    t.worker().crash();
    await settle();
    t.client.destroy();
    expect(t.fallback.last.config.signal.aborted).toBe(true);
  });
});

describe('coded init errors (L5)', () => {
  it('T-W9: go to error without a main-thread attempt; the Worker is terminated', async () => {
    const { client, worker, fallback } = setup();
    const loading = client.preload();
    worker().hello();
    worker().error(null, {
      origin: 'core',
      code: 'ANALYZER_MISMATCH',
      message: 'fingerprint differs',
    });
    await loading;
    expect(client.state).toEqual({
      status: 'error',
      error: {
        code: 'ANALYZER_MISMATCH',
        message: 'ANALYZER_MISMATCH: fingerprint differs',
        retryable: false,
      },
    });
    expect(fallback.launches).toHaveLength(0);
    expect(worker().terminated).toBe(true);
  });

  it('a reload path from an init error is sent with the next init', async () => {
    const { client, worker, workers } = setup();
    const first = client.preload();
    worker().hello();
    worker().error(null, clientError('INDEX_INTEGRITY_FAILED'), false, 'p.index.0123.json');
    await first;
    void client.preload();
    expect(workers.all).toHaveLength(2);
    worker().hello();
    expect(worker().inits[0]?.reloadPaths).toEqual(['p.index.0123.json']);
  });
});

describe('requests after ready', () => {
  it('posts requests with increasing ids and resolves results', async () => {
    const { client, worker } = await readyClient();
    const s = client.search({ q: 'one' });
    const u = client.suggest({ q: 'two' });
    expect(worker().requests).toEqual([{ v: 1, type: 'search', id: 1, request: { q: 'one' } }]);
    worker().released(1);
    expect(worker().requests.map((r) => r.id)).toEqual([1, 2]);
    worker().result(1);
    worker().result(2);
    expect((await s).buildId).toBe(BUILD_A);
    expect((await u).suggestions).toEqual([]);
  });

  it('T-WL4 / L10, L11: late results for superseded requests are dropped; the slot is freed either way', async () => {
    const { client, worker } = await readyClient();
    const a = rejection(client.search({ q: 'a' }));
    const b = rejection(client.search({ q: 'b' })); // supersedes a, queued (slot busy)
    const c = client.search({ q: 'c' }); // supersedes b
    expect(worker().requests).toHaveLength(1);
    worker().result(1); // late result without a released message: frees the slot
    expect(worker().requests.map((r) => r.request?.q)).toEqual(['a', 'c']);
    worker().released(2); // released for a superseded-but-running request is processed
    worker().result(2);
    expect(await a).toMatchObject({ code: 'ABORTED' });
    expect(await b).toMatchObject({ code: 'ABORTED' });
    expect((await c).query.q).toBe('c');
    expect(client.state.status).toBe('ready');
  });

  it('a caller abort in flight rejects at once; the late result is dropped', async () => {
    const { client, worker } = await readyClient();
    const controller = new AbortController();
    const a = rejection(client.search({ q: 'a' }, { signal: controller.signal }));
    controller.abort();
    expect(await a).toMatchObject({ code: 'ABORTED' });
    worker().released(1);
    worker().result(1);
    await settle();
    expect(client.state.status).toBe('ready');
    // The signal never crossed the boundary.
    expect(Object.keys(must(worker().requests[0]))).toEqual(['v', 'type', 'id', 'request']);
  });

  it("a core error round-trips as the caller's YourSearchError (T-W13, scripted)", async () => {
    const { client, worker } = await readyClient();
    const call = rejection(client.search({ q: 'x', limit: 0 }));
    worker().error(1, {
      origin: 'core',
      code: 'QUERY_INVALID',
      message: 'limit must be at least 1',
    });
    const error = await call;
    expect((error as Error).constructor.name).toBe('YourSearchError');
    expect(error).toMatchObject({
      code: 'QUERY_INVALID',
      message: 'QUERY_INVALID: limit must be at least 1',
    });
  });
});

describe('Worker failure after ready (L8)', () => {
  it.each<[string, (w: FakeWorker) => void]>([
    [
      'a crash',
      (w) => {
        w.crash();
      },
    ],
    [
      'messageerror (T-WL7)',
      (w) => {
        w.messageError();
      },
    ],
  ])(
    'T-WL2: %s rejects in-flight and queued requests with WORKER_FAILED; retry uses a new Worker',
    async (_name, fail) => {
      const { client, worker, workers, states } = await readyClient();
      const inFlight = rejection(client.search({ q: 'a' }));
      const queued = rejection(client.suggest({ q: 'b' }));
      fail(worker());
      const error = await inFlight;
      expectWorkerFailed(error);
      expect(await queued).toBe(error);
      expect(client.state).toEqual({
        status: 'error',
        error: { code: 'WORKER_FAILED', message: (error as Error).message, retryable: true },
      });
      expect(worker().terminated).toBe(true);
      expect(worker().listenerCount).toBe(0);
      expect(worker().requests.map((r) => r.request?.q)).toEqual(['a']);

      const retry = client.preload();
      expect(workers.all).toHaveLength(2);
      worker().start(BUILD_B);
      await retry;
      expect(statuses(states)).toEqual(['loading', 'ready', 'error', 'loading', 'ready']);
      expect(client.state).toMatchObject({ execution: 'worker' });
    },
  );
});

describe('protocol violations after ready (T-WL6, L12, L13, L16) -> WORKER_FAILED', () => {
  it.each<[string, (w: FakeWorker) => void]>([
    [
      'an unknown type',
      (w) => {
        w.emit({ v: 1, type: 'cancel', id: 1 });
      },
    ],
    [
      'v: 2',
      (w) => {
        w.emit({ v: 2, type: 'released', id: 1 });
      },
    ],
    [
      'a non-object',
      (w) => {
        w.emit('result');
      },
    ],
    [
      'a missing id',
      (w) => {
        w.emit({ v: 1, type: 'released' });
      },
    ],
    [
      'a mistyped id',
      (w) => {
        w.emit({ v: 1, type: 'released', id: '1' });
      },
    ],
    [
      'a result of the wrong kind',
      (w) => {
        w.suggestResult(1);
      },
    ],
    [
      'an id never issued',
      (w) => {
        w.released(99);
      },
    ],
    [
      'released twice',
      (w) => {
        w.released(1);
        w.released(1);
      },
    ],
    [
      'progress after ready',
      (w) => {
        w.progress(1, 1);
      },
    ],
    [
      'a duplicate ready (L7)',
      (w) => {
        w.ready();
      },
    ],
    [
      'hello after ready',
      (w) => {
        w.hello();
      },
    ],
    [
      'an init error after ready',
      (w) => {
        w.error(null, clientError());
      },
    ],
    [
      'T-WL11: an envelope buildId of another generation (V2)',
      (w) => {
        w.result(1, BUILD_B);
      },
    ],
    [
      'T-WL12: a response buildId differing from its envelope (V3)',
      (w) => {
        w.result(1, BUILD_A, BUILD_B);
      },
    ],
    [
      'a malformed reload path',
      (w) => {
        w.emit({
          v: 1,
          type: 'error',
          id: 1,
          error: clientError(),
          generationLost: true,
          reloadPath: 'https://evil.test/x',
        });
      },
    ],
    [
      'a reload path on an error that does not end the generation',
      (w) => {
        w.error(1, clientError(), false, 'p.docs.json');
      },
    ],
  ])('%s', async (_name, violate) => {
    const { client, worker, states } = await readyClient();
    const search = client.search({ q: 'a' });
    const settled = search.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    violate(worker());
    // The search never receives a result; one arriving with the violation is discarded.
    expectWorkerFailed(((await settled) as { error?: unknown }).error);
    expect(client.state).toMatchObject({ status: 'error', error: { code: 'WORKER_FAILED' } });
    expect(statuses(states).filter((s) => s === 'ready')).toHaveLength(1);
    expect(worker().terminated).toBe(true);
  });
});

describe('a duplicate result (L12)', () => {
  it('the first result is delivered; the duplicate is a violation that ends the generation', async () => {
    const { client, worker } = await readyClient();
    const search = client.search({ q: 'a' });
    worker().result(1);
    expect((await search).query.q).toBe('a');
    worker().result(1);
    expect(client.state).toMatchObject({ status: 'error', error: { code: 'WORKER_FAILED' } });
    expect(worker().terminated).toBe(true);
  });
});

describe('generation loss through the Worker (section 7.5)', () => {
  it('T-G2: a result posted before the failure is delivered; the failing request and later ones get E', async () => {
    const { client, worker } = await readyClient();
    const a = rejection(client.search({ q: 'a' }));
    worker().released(1);
    const r = client.suggest({ q: 'r' });
    worker().released(2);
    worker().result(2); // posted before the Worker detected A's failure
    worker().error(1, clientError(), true);
    expect((await r).query.q).toBe('r');
    const E = await a;
    expect(E).toMatchObject({ code: 'INDEX_FETCH_FAILED', retryable: true });
    expect(await rejection(client.search({ q: 'later' }))).toBe(E);
    expect(client.state).toMatchObject({ status: 'error', error: { retryable: true } });
    // The Worker of the lost generation is terminated (section 7.5, main side, step 4).
    expect(worker().terminated).toBe(true);
    expect(worker().requests).toHaveLength(2);
  });

  it('all outstanding requests get the same E; nothing from the lost generation arrives afterwards', async () => {
    const { client, worker } = await readyClient();
    const a = rejection(client.search({ q: 'a' }));
    worker().released(1);
    const s = rejection(client.suggest({ q: 's' }));
    worker().error(1, clientError(), true);
    const E = await a;
    expect(await s).toBe(E);
    // A queued event from the terminated Worker: ignored.
    const listener = worker().everAdded.get('message')?.[0];
    listener?.({
      data: {
        v: 1,
        type: 'result',
        id: 2,
        buildId: BUILD_A,
        result: {
          buildId: BUILD_A,
          query: { q: 's', terms: [], truncated: false },
          suggestions: [],
        },
      },
    } as unknown as Event);
    await settle();
    expect(client.state).toMatchObject({ status: 'error' });
  });

  it('a reload path is retained for the next generation only through a valid loss report', async () => {
    const { client, worker, workers } = await readyClient();
    const a = rejection(client.search({ q: 'a' }));
    worker().error(1, clientError('INDEX_INTEGRITY_FAILED'), true, 'p.docs.0003.abc.json');
    await a;
    void client.preload();
    expect(workers.all).toHaveLength(2);
    worker().hello();
    expect(worker().inits[0]?.reloadPaths).toEqual(['p.docs.0003.abc.json']);
  });

  it('a transient error does not end the generation', async () => {
    const { client, worker } = await readyClient();
    const a = rejection(client.search({ q: 'a' }));
    worker().error(1, clientError('INDEX_FETCH_FAILED'), false);
    expect(await a).toMatchObject({ code: 'INDEX_FETCH_FAILED' });
    expect(client.state.status).toBe('ready');
    expect(worker().terminated).toBe(false);
  });
});

describe('requests that cannot be cloned', () => {
  const uncloneable = { q: 'x', transform: () => 'x' } as unknown as { q: string };

  it('reject alone with REQUEST_NOT_CLONEABLE, repeatedly, without reaching the Worker or holding the slot', async () => {
    const { client, worker } = await readyClient();
    for (let i = 0; i < 3; i++) {
      const error = await rejection(client.search(uncloneable));
      expect(error).toBeInstanceOf(SearchClientError);
      expect(error).toMatchObject({ code: 'REQUEST_NOT_CLONEABLE', retryable: false });
      expect((error as Error).message).toBe(
        'REQUEST_NOT_CLONEABLE: the search request cannot be structured-cloned (it may hold a function, a symbol, or a DOM node)',
      );
    }
    const suggestError = await rejection(client.suggest(uncloneable));
    expect((suggestError as Error).message).toContain('the suggest request');
    expect(worker().requests).toEqual([]);
    expect(client.state.status).toBe('ready');
    expect(worker().terminated).toBe(false);

    // The slot is free: the next valid request is dispatched at once.
    const valid = client.search({ q: 'valid' });
    expect(worker().requests.map((r) => r.request?.q)).toEqual(['valid']);
    worker().result(must(worker().requests[0]?.id));
    expect((await valid).query.q).toBe('valid');
  });

  it('a non-cloneable request queued behind a running one fails when dispatched and frees the slot', async () => {
    const { client, worker } = await readyClient();
    const running = client.search({ q: 'running' });
    const queued = rejection(client.suggest(uncloneable));
    worker().released(1); // the queued suggestion is dispatched now and fails to clone
    expect(await queued).toMatchObject({ code: 'REQUEST_NOT_CLONEABLE' });
    const next = client.suggest({ q: 'next' });
    expect(worker().requests.map((r) => r.request?.q)).toEqual(['running', 'next']);
    worker().result(worker().idOf('running'));
    worker().result(worker().idOf('next'));
    expect((await running).query.q).toBe('running');
    expect((await next).query.q).toBe('next');
  });
});

describe('destroy while ready', () => {
  it('terminates the Worker, removes listeners, and rejects in-flight work with ABORTED', async () => {
    const { client, worker } = await readyClient();
    const a = rejection(client.search({ q: 'a' }));
    client.destroy();
    expect(await a).toMatchObject({
      code: 'ABORTED',
      message: 'ABORTED: the search client was destroyed',
    });
    expect(worker().terminated).toBe(true);
    expect(worker().listenerCount).toBe(0);
  });
});

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}
