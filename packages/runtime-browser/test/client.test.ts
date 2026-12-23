/**
 * Client lifecycle over a scriptable executor (planning review sections 3 and 7.1 to 7.5;
 * TD-28 M3-D5, M3-D10): options, state transitions, progress, subscriptions, preload
 * strategies, retry, and destroy.
 */
import { YourSearchError } from '@yoursearch/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createClient, type ClientState, type SearchClientOptions } from '../src/client.ts';
import { SearchClientError } from '../src/errors.ts';
import { BUILD_B, FakeExecutor } from './fake-executor.ts';
import { settle } from './helpers.ts';

const MANIFEST = 'https://site.test/search/manifest.json';
const MiB = 1024 * 1024;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(options: Partial<SearchClientOptions> = {}) {
  const executor = new FakeExecutor();
  const client = createClient({ manifestUrl: MANIFEST, ...options }, executor.launch);
  const states: ClientState[] = [];
  const unsubscribe = client.subscribe((state) => states.push(state));
  return { client, executor, states, unsubscribe };
}

const fetchFailed = (retryable = true) =>
  new SearchClientError('INDEX_FETCH_FAILED', 'the manifest request failed', { retryable });

describe('options (programming errors throw TypeError synchronously)', () => {
  const launch = new FakeExecutor().launch;

  it.each([
    ['an unparseable URL', { manifestUrl: 'http://[bad' }],
    ['a non-http scheme', { manifestUrl: 'ftp://site.test/manifest.json' }],
    ['credentials', { manifestUrl: 'https://u:p@site.test/manifest.json' }],
    ['a relative URL without a document', { manifestUrl: 'search/manifest.json' }],
    ['an invalid worker option', { manifestUrl: MANIFEST, worker: true }],
    ['an invalid preload option', { manifestUrl: MANIFEST, preload: 'intent' }],
    ['a NaN size limit', { manifestUrl: MANIFEST, maxIndexRawBytes: Number.NaN }],
    ['a zero size limit', { manifestUrl: MANIFEST, maxIndexRawBytes: 0 }],
    ['a fractional size limit', { manifestUrl: MANIFEST, maxIndexRawBytes: 1.5 }],
    ['an infinite size limit', { manifestUrl: MANIFEST, maxIndexRawBytes: Infinity }],
    ['a negative cache budget', { manifestUrl: MANIFEST, docStoreCacheBytes: -1 }],
    ['a NaN cache budget', { manifestUrl: MANIFEST, docStoreCacheBytes: Number.NaN }],
  ])('rejects %s', (_name, options) => {
    expect(() => createClient(options as unknown as SearchClientOptions, launch)).toThrow(
      TypeError,
    );
  });

  it('rejects a missing options object', () => {
    expect(() => createClient(undefined as unknown as SearchClientOptions, launch)).toThrow(
      TypeError,
    );
  });

  it('passes defaults and the absolute manifest URL to the executor', async () => {
    const { client, executor } = setup();
    void client.preload();
    await settle();
    const config = executor.last.config;
    expect(config.manifestUrl.href).toBe(MANIFEST);
    expect(config.maxIndexRawBytes).toBe(25 * MiB);
    expect(config.docStoreCacheBytes).toBe(8 * MiB);
    expect([...config.reloadPaths]).toEqual([]);
  });

  it('resolves a relative manifest URL against document.baseURI and accepts a 0 budget', async () => {
    vi.stubGlobal('document', { baseURI: 'https://site.test/docs/page.html' });
    const { client, executor } = setup({
      manifestUrl: '../search/manifest.json#frag',
      docStoreCacheBytes: 0,
      maxIndexRawBytes: 1,
      worker: false,
    });
    void client.preload();
    await settle();
    expect(executor.last.config.manifestUrl.href).toBe(MANIFEST);
    expect(executor.last.config.docStoreCacheBytes).toBe(0);
    expect(executor.last.config.maxIndexRawBytes).toBe(1);
  });
});

describe('state transitions (T-C1)', () => {
  it('idle -> loading -> progress -> ready, with exactly these states', async () => {
    const { client, executor, states } = setup();
    expect(client.state).toEqual({ status: 'idle' });
    const done = client.preload();
    executor.last.progress(0, 1000);
    executor.last.progress(1000, 1000);
    executor.last.succeed({ integrity: 'unavailable' });
    await done;
    expect(states).toEqual([
      { status: 'loading', loadedBytes: 0, totalBytes: null },
      { status: 'loading', loadedBytes: 0, totalBytes: 1000 },
      { status: 'loading', loadedBytes: 1000, totalBytes: 1000 },
      { status: 'ready', execution: 'main-thread', integrity: 'unavailable' },
    ]);
    expect(client.state).toBe(states.at(-1));
    expect(Object.keys(client.state)).not.toContain('fallback');
    expect(Object.isFrozen(client.state)).toBe(true);
  });

  it('loading -> error keeps the retryable flag of a client error', async () => {
    const { client, executor, states } = setup();
    const done = client.preload();
    const error = fetchFailed();
    executor.last.fail(error);
    await done;
    expect(states.map((s) => s.status)).toEqual(['loading', 'error']);
    expect(client.state).toEqual({
      status: 'error',
      error: { code: 'INDEX_FETCH_FAILED', message: error.message, retryable: true },
    });
    expect(executor.last.config.signal.aborted).toBe(true);
  });

  it('T-ER7: a core load error uses its core code and is not retryable', async () => {
    const { client, executor } = setup();
    const done = client.preload();
    executor.last.fail(new YourSearchError('ANALYZER_MISMATCH', 'fingerprint differs'));
    await done;
    expect(client.state).toEqual({
      status: 'error',
      error: {
        code: 'ANALYZER_MISMATCH',
        message: 'ANALYZER_MISMATCH: fingerprint differs',
        retryable: false,
      },
    });
  });

  it('T-R1: loading -> error -> loading -> ready after preload()', async () => {
    const { client, executor, states } = setup();
    const first = client.preload();
    executor.last.fail(fetchFailed());
    await first;
    const retry = client.preload();
    executor.last.succeed();
    await retry;
    expect(states.map((s) => s.status)).toEqual(['loading', 'error', 'loading', 'ready']);
    expect(executor.launches).toHaveLength(2);
  });

  it('ready -> error (generation loss) -> loading -> ready', async () => {
    const { client, executor, states } = setup();
    const first = client.preload();
    const session = executor.last.succeed({ release: 'sync' });
    await first;
    const call = client.search({ q: 'x' }).catch((e: unknown) => e);
    session
      .runFor('x')
      .fail(new SearchClientError('INDEX_INTEGRITY_FAILED', 'chunk', { retryable: true }), true);
    await call;
    const retry = client.preload();
    executor.last.succeed({ buildId: BUILD_B });
    await retry;
    expect(states.map((s) => s.status)).toEqual(['loading', 'ready', 'error', 'loading', 'ready']);
  });

  it('an executor that rejects at launch gives a retryable INTERNAL_ERROR state', async () => {
    const { client, executor } = setup();
    const done = client.preload();
    const bug = new TypeError('Failed to fetch dynamically imported module');
    executor.last.reject(bug);
    await expect(done).resolves.toBeUndefined();
    expect(client.state).toMatchObject({
      status: 'error',
      error: { code: 'INTERNAL_ERROR', retryable: true },
    });
    const stored = await client.search({ q: 'x' }).catch((e: unknown) => e);
    expect(stored).toMatchObject({ code: 'INTERNAL_ERROR', cause: bug });
    expect((stored as Error).message).toContain('TypeError: Failed to fetch');
  });
});

describe('loading progress', () => {
  it('publishes every 256 KiB or 5 % (the smaller step), the total, and completion', () => {
    const { client, executor, states } = setup();
    void client.preload();
    const total = 10 * MiB; // 5 % = 512 KiB, so the 256 KiB step applies
    for (let loaded = 0; loaded <= total; loaded += 64 * 1024)
      executor.last.progress(loaded, total);
    const loading = states.filter((s) => s.status === 'loading');
    // null total, then 0 of total, then every 256 KiB up to and including the total.
    expect(loading).toHaveLength(2 + 40);
    expect(loading.at(-1)).toEqual({ status: 'loading', loadedBytes: total, totalBytes: total });
  });

  it('uses the 5 % step for small indexes', () => {
    const { client, executor, states } = setup();
    void client.preload();
    for (let loaded = 0; loaded <= 1000; loaded += 10) executor.last.progress(loaded, 1000);
    expect(states.filter((s) => s.status === 'loading')).toHaveLength(2 + 20);
  });

  it('ignores decreasing progress, progress after ready, and progress of an ended attempt', async () => {
    const { client, executor, states } = setup();
    const done = client.preload();
    const launch = executor.last;
    launch.progress(500, 1000);
    launch.progress(400, 1000);
    launch.succeed();
    await done;
    launch.progress(1000, 1000);
    client.destroy();
    launch.progress(1000, 1000);
    expect(states.map((s) => (s.status === 'loading' ? s.loadedBytes : s.status))).toEqual([
      0,
      500,
      'ready',
    ]);
  });

  it('never infers readiness from progress (T-WL9 for the client)', () => {
    const { client, executor } = setup();
    void client.preload();
    executor.last.progress(1000, 1000);
    expect(client.state.status).toBe('loading');
  });
});

describe('subscriptions (T-C2)', () => {
  it('stops after unsubscribe; unsubscribing twice removes nothing else', async () => {
    const { client, executor, states, unsubscribe } = setup();
    const other: string[] = [];
    const listener = (state: ClientState): void => {
      other.push(state.status);
    };
    client.subscribe(listener);
    const second = client.subscribe(listener); // the same function twice: two subscriptions
    void client.preload();
    unsubscribe();
    unsubscribe();
    second();
    second();
    executor.last.succeed();
    await settle();
    expect(states.map((s) => s.status)).toEqual(['loading']);
    expect(other).toEqual(['loading', 'loading', 'ready']);
  });

  it('a throwing listener does not stop the others; its error is re-thrown asynchronously', () => {
    const rethrown: Array<() => void> = [];
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((callback) => {
      rethrown.push(callback);
    });
    const { client, states } = setup();
    const failure = new Error('listener bug');
    client.subscribe(() => {
      throw failure;
    });
    const after: string[] = [];
    client.subscribe((state) => after.push(state.status));
    void client.preload();
    vi.restoreAllMocks();
    expect(states.map((s) => s.status)).toEqual(['loading']);
    expect(after).toEqual(['loading']);
    expect(rethrown).toHaveLength(1);
    expect(() => {
      rethrown[0]?.();
    }).toThrow(failure);
  });

  it('a listener subscribed during a notification receives later states only', async () => {
    const { client, executor } = setup();
    const late: string[] = [];
    let added = false;
    client.subscribe(() => {
      if (added) return;
      added = true;
      client.subscribe((state) => late.push(state.status));
    });
    void client.preload();
    executor.last.succeed();
    await settle();
    expect(late).toEqual(['ready']);
  });

  it('a listener unsubscribed during a notification is not called for it', () => {
    const { client } = setup();
    const calls: string[] = [];
    let stop = (): void => undefined;
    client.subscribe(() => {
      stop();
    });
    stop = client.subscribe(() => calls.push('called'));
    void client.preload();
    expect(calls).toEqual([]);
  });

  it('a state published by a listener reaches every listener after the current one', async () => {
    const { client, executor } = setup();
    const first: string[] = [];
    const second: string[] = [];
    client.subscribe((state) => {
      first.push(state.status);
      if (state.status === 'error') void client.preload(); // retry from inside a listener
    });
    client.subscribe((state) => second.push(state.status));
    const done = client.preload();
    executor.last.fail(fetchFailed());
    await done;
    expect(first).toEqual(['loading', 'error', 'loading']);
    expect(second).toEqual(['loading', 'error', 'loading']);
  });

  it('preload() from a loading listener returns the running attempt, settled only at ready', async () => {
    const { client, executor } = setup();
    let inner: Promise<void> | undefined;
    client.subscribe((state) => {
      if (state.status === 'loading') inner ??= client.preload();
    });
    const outer = client.preload();
    expect(inner).toBe(outer);
    let settled = false;
    void must(inner).then(() => {
      settled = true;
    });
    await settle();
    expect(settled).toBe(false);
    executor.last.succeed();
    await outer;
    expect(settled).toBe(true);
    expect(executor.launches).toHaveLength(1);
  });

  it('destroy() from a loading listener prevents the launch', async () => {
    const { client, executor } = setup();
    client.subscribe((state) => {
      if (state.status === 'loading') client.destroy();
    });
    const waiting = client.search({ q: 'x' }).catch((e: unknown) => e);
    await expect(client.preload()).resolves.toBeUndefined();
    expect(await waiting).toMatchObject({ code: 'ABORTED' });
    expect(executor.launches).toHaveLength(0);
  });

  it('notifies nothing after destroy, and subscribe after destroy is inert', async () => {
    const { client, executor, states } = setup();
    void client.preload();
    client.destroy();
    executor.last.succeed();
    await settle();
    const late = vi.fn();
    const unsubscribe = client.subscribe(late);
    unsubscribe();
    void client.preload();
    await settle();
    expect(states.map((s) => s.status)).toEqual(['loading']);
    expect(late).not.toHaveBeenCalled();
  });
});

describe('preload strategies (T-C3)', () => {
  it("'none' loads only on preload() or the first request", async () => {
    const { client, executor } = setup();
    await settle();
    expect(executor.launches).toHaveLength(0);
    void client.suggest({ q: 'x' });
    expect(executor.launches).toHaveLength(1);
    expect(client.state.status).toBe('loading');
  });

  it("'eager' starts loading after the current task, so listeners see loading", async () => {
    const executor = new FakeExecutor();
    const client = createClient({ manifestUrl: MANIFEST, preload: 'eager' }, executor.launch);
    const states: string[] = [];
    client.subscribe((state) => states.push(state.status));
    expect(executor.launches).toHaveLength(0);
    await Promise.resolve();
    expect(executor.launches).toHaveLength(1);
    expect(states).toEqual(['loading']);
  });

  it("'eager' does nothing when destroyed first", async () => {
    const executor = new FakeExecutor();
    const client = createClient({ manifestUrl: MANIFEST, preload: 'eager' }, executor.launch);
    client.destroy();
    await settle();
    expect(executor.launches).toHaveLength(0);
  });

  it("'idle' uses requestIdleCallback", () => {
    const callbacks: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => callbacks.push(callback));
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const executor = new FakeExecutor();
    createClient({ manifestUrl: MANIFEST, preload: 'idle' }, executor.launch);
    expect(executor.launches).toHaveLength(0);
    expect(callbacks).toHaveLength(1);
    callbacks[0]?.();
    expect(executor.launches).toHaveLength(1);
  });

  it("'idle' falls back to setTimeout without requestIdleCallback (WebKit)", () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const executor = new FakeExecutor();
    createClient({ manifestUrl: MANIFEST, preload: 'idle' }, executor.launch);
    expect(executor.launches).toHaveLength(0);
    vi.runAllTimers();
    expect(executor.launches).toHaveLength(1);
  });

  it('T-X3: destroy() cancels a pending idle preload', () => {
    const cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', () => 7);
    vi.stubGlobal('cancelIdleCallback', cancel);
    const executor = new FakeExecutor();
    const client = createClient({ manifestUrl: MANIFEST, preload: 'idle' }, executor.launch);
    client.destroy();
    expect(cancel).toHaveBeenCalledWith(7);

    vi.stubGlobal('requestIdleCallback', undefined);
    vi.useFakeTimers();
    const timed = createClient({ manifestUrl: MANIFEST, preload: 'idle' }, executor.launch);
    timed.destroy();
    vi.runAllTimers();
    expect(executor.launches).toHaveLength(0);
  });

  it('an explicit preload() before the idle callback cancels it: one attempt', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const executor = new FakeExecutor();
    const client = createClient({ manifestUrl: MANIFEST, preload: 'idle' }, executor.launch);
    void client.preload();
    vi.runAllTimers();
    expect(executor.launches).toHaveLength(1);
  });
});

describe('preload() and requests per state (T-R2 to T-R6)', () => {
  it('T-R5: concurrent preload() calls share one attempt; preload() in ready resolves at once', async () => {
    const { client, executor } = setup();
    const a = client.preload();
    const b = client.preload();
    expect(b).toBe(a);
    expect(executor.launches).toHaveLength(1);
    executor.last.succeed();
    await Promise.all([a, b]);
    await client.preload();
    expect(executor.launches).toHaveLength(1);
  });

  it('T-R2: preload() in a non-retryable error does nothing', async () => {
    const { client, executor, states } = setup();
    const done = client.preload();
    executor.last.fail(new SearchClientError('INDEX_TOO_LARGE', 'too big', { retryable: false }));
    await done;
    const state = client.state;
    await client.preload();
    expect(client.state).toBe(state);
    expect(executor.launches).toHaveLength(1);
    expect(states).toHaveLength(2);
  });

  it('T-R3: search() and suggest() in error reject with the stored error and start nothing', async () => {
    const { client, executor } = setup();
    const done = client.preload();
    const error = fetchFailed();
    executor.last.fail(error);
    await done;
    await expect(client.search({ q: 'x' })).rejects.toBe(error);
    await expect(client.suggest({ q: 'x' })).rejects.toBe(error);
    expect(executor.launches).toHaveLength(1);
    expect(client.state.status).toBe('error');
  });

  it('T-R6: requests issued while loading run after ready, latest per lane', async () => {
    const { client, executor } = setup();
    const first = client.search({ q: 'first' }).catch((e: unknown) => e);
    const latest = client.search({ q: 'latest' });
    const suggestion = client.suggest({ q: 'sug' });
    const session = executor.last.succeed({ release: 'sync' });
    await settle();
    expect(session.queries).toEqual(['latest', 'sug']);
    session.runs.forEach((run) => {
      run.ok();
    });
    expect((await latest).query.q).toBe('latest');
    expect((await suggestion).query.q).toBe('sug');
    expect(await first).toMatchObject({ code: 'ABORTED' });
  });

  it('T-R6: requests waiting on a failed load reject with the same load error', async () => {
    const { client, executor } = setup();
    const s = client.search({ q: 'a' }).catch((e: unknown) => e);
    const u = client.suggest({ q: 'b' }).catch((e: unknown) => e);
    const error = fetchFailed();
    executor.last.fail(error);
    expect(await s).toBe(error);
    expect(await u).toBe(error);
  });
});

describe('retry creates a fresh generation', () => {
  it('a new attempt signal each time, and reload paths accumulated across attempts', async () => {
    const { client, executor } = setup();
    const first = client.preload();
    executor.last.fail(
      new SearchClientError('INDEX_INTEGRITY_FAILED', 'index', { retryable: true }),
      'p.index.json',
    );
    await first;
    const second = client.preload();
    const secondConfig = executor.last.config;
    expect([...secondConfig.reloadPaths]).toEqual(['p.index.json']);
    expect(must(executor.launches[0]).config.signal.aborted).toBe(true);
    expect(secondConfig.signal.aborted).toBe(false);
    const session = executor.last.succeed({ release: 'sync' });
    await second;

    const call = client.search({ q: 'x' }).catch((e: unknown) => e);
    session
      .runFor('x')
      .fail(
        new SearchClientError('INDEX_INTEGRITY_FAILED', 'chunk', { retryable: true }),
        true,
        'p.docs.json',
      );
    await call;
    expect(secondConfig.signal.aborted).toBe(true);
    void client.preload();
    expect([...executor.last.config.reloadPaths]).toEqual(['p.index.json', 'p.docs.json']);
    // Each attempt gets its own copy.
    expect(executor.last.config.reloadPaths).not.toBe(secondConfig.reloadPaths);
  });
});

describe('destroy (T-X1, T-X2)', () => {
  it('T-X1: while loading, aborts the attempt, rejects waiters with ABORTED, notifies nothing', async () => {
    const { client, executor, states } = setup();
    const s = client.search({ q: 'a' }).catch((e: unknown) => e);
    const u = client.suggest({ q: 'b' }).catch((e: unknown) => e);
    const loading = client.preload();
    client.destroy();
    const config = executor.last.config;
    expect(config.signal.aborted).toBe(true);
    const error = await s;
    expect(error).toBeInstanceOf(SearchClientError);
    expect(error).toMatchObject({ code: 'ABORTED', retryable: false });
    expect(await u).toBe(error);
    // A session that loaded anyway changes nothing.
    const late = executor.last.succeed({ release: 'sync' });
    await loading;
    await settle();
    expect(late.runs).toHaveLength(0);
    expect(states.map((x) => x.status)).toEqual(['loading']);
    expect(client.state.status).toBe('loading'); // frozen
  });

  it('T-X2: while ready, rejects in-flight and queued work; later calls reject; idempotent', async () => {
    const { client, executor } = setup();
    const ready = client.preload();
    const session = executor.last.succeed();
    await ready;
    const inFlight = client.search({ q: 'a' }).catch((e: unknown) => e);
    const queued = client.suggest({ q: 'b' }).catch((e: unknown) => e);
    client.destroy();
    client.destroy();
    expect(executor.last.config.signal.aborted).toBe(true);
    const error = await inFlight;
    expect(error).toMatchObject({
      code: 'ABORTED',
      message: 'ABORTED: the search client was destroyed',
    });
    expect(await queued).toBe(error);
    session.runFor('a').release();
    session.runFor('a').ok();
    await settle();
    expect(session.queries).toEqual(['a']);
    await expect(client.search({ q: 'c' })).rejects.toMatchObject({ code: 'ABORTED' });
    await expect(client.suggest({ q: 'c' })).rejects.toMatchObject({ code: 'ABORTED' });
    await expect(client.preload()).resolves.toBeUndefined();
    expect(executor.launches).toHaveLength(1);
    expect(client.state.status).toBe('ready');
  });

  it('destroy in error state rejects later calls with ABORTED, not the stored error', async () => {
    const { client, executor } = setup();
    const done = client.preload();
    executor.last.fail(fetchFailed());
    await done;
    client.destroy();
    await expect(client.search({ q: 'x' })).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}
