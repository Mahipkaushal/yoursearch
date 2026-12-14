/**
 * The controller's core over a scripted client (M4 planning review sections 5.1 to 5.4,
 * 5.10, 5.12, and 11.1): lifecycle (C-L), query scheduling (C-Q), errors and retry (C-E).
 * Only setTimeout and clearTimeout are faked; promises and setImmediate are real.
 */
import { YourSearchError } from '@yoursearch/core';
import { SearchClientError } from '@yoursearch/runtime-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSearchController,
  type SearchController,
  type SearchControllerOptions,
} from '../src/controller/controller.ts';
import { errorState, FakeClient, IDLE, LOADING, READY, response, settle } from './fake-client.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A connected controller, after the connect microtask. */
async function connected(
  options: SearchControllerOptions = {},
  client = new FakeClient(),
): Promise<{ controller: SearchController; client: FakeClient; disconnect: () => void }> {
  const controller = createSearchController(options);
  const disconnect = controller.connect(client);
  await settle();
  return { controller, client, disconnect };
}

/** Type, wait for the debounce, and answer the request with `ids`. */
async function search(
  controller: SearchController,
  client: FakeClient,
  q: string,
  ids: readonly string[] = ['a'],
): Promise<void> {
  controller.setQuery(q);
  vi.runAllTimers();
  client.last.resolve(response(q.trim(), ids));
  await settle();
}

const qs = (client: FakeClient): string[] => client.calls.map((c) => c.request.q);

describe('options', () => {
  it('rejects invalid options with TypeError', () => {
    expect(() => createSearchController({ debounceMs: -1 })).toThrow(TypeError);
    expect(() => createSearchController({ debounceMs: 1.5 })).toThrow(TypeError);
    expect(() => createSearchController({ debounceMs: Number.NaN })).toThrow(TypeError);
    expect(() => createSearchController({ pageSize: 0 })).toThrow(TypeError);
    expect(() => createSearchController({ initialQuery: 3 as unknown as string })).toThrow(
      TypeError,
    );
    expect(() => createSearchController({ onSubmit: 'x' as unknown as () => void })).toThrow(
      TypeError,
    );
    expect(() => createSearchController(null as unknown as SearchControllerOptions)).toThrow(
      TypeError,
    );
  });
});

describe('lifecycle (C-L)', () => {
  it('C-L1: construction is pure', () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    const controller = createSearchController({ initialQuery: 'worker' });
    expect(timeout).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(controller.getState()).toEqual({
      query: 'worker',
      filters: {},
      client: null,
      status: 'idle',
      results: [],
      resultsKey: null,
      total: null,
      facets: undefined,
      relaxed: false,
      truncated: false,
      hasMore: false,
      error: null,
      expanded: false,
      activeIndex: -1,
      announcement: null,
    });
    expect(Object.isFrozen(controller.getState())).toBe(true);
  });

  it('C-L2: connect reads the state, subscribes, and searches the initial query once', async () => {
    const client = new FakeClient();
    const controller = createSearchController({ initialQuery: ' worker ' });
    const disconnect = controller.connect(client);
    expect(client.listenerCount).toBe(1);
    expect(controller.getState().client).toBe(READY);
    expect(controller.getState().status).toBe('searching');
    expect(client.calls).toHaveLength(0); // a microtask later
    await settle();
    expect(qs(client)).toEqual(['worker']);
    disconnect();
    expect(client.listenerCount).toBe(0);
    expect(client.last.signal?.aborted).toBe(true);
    expect(controller.getState().client).toBeNull();
    expect(controller.getState().status).toBe('idle');
  });

  it('C-L2: disconnect clears a pending debounce timer', async () => {
    const { controller, client, disconnect } = await connected();
    controller.setQuery('worker');
    expect(vi.getTimerCount()).toBe(1);
    disconnect();
    expect(vi.getTimerCount()).toBe(0);
    vi.runAllTimers();
    expect(client.calls).toHaveLength(0);
  });

  it('C-L2: a disconnect function only ends its own connection', () => {
    const client = new FakeClient();
    const controller = createSearchController();
    const first = controller.connect(client);
    controller.connect(client);
    first();
    expect(client.listenerCount).toBe(1);
    expect(controller.getState().client).toBe(READY);
  });

  it('C-L3: connect, disconnect, connect back to back sends exactly one request', async () => {
    const client = new FakeClient();
    const controller = createSearchController({ initialQuery: 'worker' });
    const disconnect = controller.connect(client);
    disconnect();
    controller.connect(client);
    await settle();
    expect(qs(client)).toEqual(['worker']);
    expect(client.listenerCount).toBe(1);
  });

  it('C-L4: connecting to another client clears results and searches again', async () => {
    const { controller, client } = await connected();
    await search(controller, client, 'worker', ['a', 'b']);
    expect(controller.getState().results).toHaveLength(2);
    const other = new FakeClient();
    controller.connect(other);
    expect(controller.getState().results).toEqual([]);
    expect(controller.getState().resultsKey).toBeNull();
    expect(client.listenerCount).toBe(0);
    await settle();
    expect(qs(other)).toEqual(['worker']);
  });

  it('C-L5: dispose is final and idempotent', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker');
    vi.runAllTimers();
    const call = client.last;
    const listener = vi.fn();
    controller.subscribe(listener);
    const before = controller.getState();
    controller.dispose();
    controller.dispose();
    expect(call.signal?.aborted).toBe(true);
    expect(client.listenerCount).toBe(0);
    controller.setQuery('other');
    controller.submit();
    controller.retry();
    controller.activate();
    expect(controller.connect(client)).toBeTypeOf('function');
    expect(controller.subscribe(vi.fn())).toBeTypeOf('function');
    vi.runAllTimers();
    await settle();
    expect(client.calls).toHaveLength(1);
    expect(client.preloads).toBe(0);
    expect(client.listenerCount).toBe(0);
    expect(listener).not.toHaveBeenCalled();
    expect(controller.getState()).toBe(before);
  });

  it('C-L5: a late response after dispose changes nothing', async () => {
    const { controller, client } = await connected();
    client.rejectOnAbort = false;
    controller.setQuery('worker');
    vi.runAllTimers();
    const before = controller.getState();
    controller.dispose();
    client.last.resolve(response('worker', ['a']));
    await settle();
    expect(controller.getState()).toBe(before);
  });

  it('C-L6: snapshots are shared until something changes', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    const answer = response('worker', ['a', 'b']);
    client.last.resolve(answer);
    await settle();
    const state = controller.getState();
    expect(controller.getState()).toBe(state);
    expect(state.results).toBe(answer.results); // the response's own array, not a copy
    controller.activate(); // nothing changes
    client.setState(READY); // the same state object
    expect(controller.getState()).toBe(state);
    controller.setQuery('worker '); // same key: deduped, but the text changed
    const next = controller.getState();
    expect(next).not.toBe(state);
    expect(next.results).toBe(state.results);
    expect(next.resultsKey).toBe(state.resultsKey);
  });

  it('C-L6: notifies only on change, synchronously, and never on subscribe', async () => {
    const { controller } = await connected();
    const listener = vi.fn();
    controller.subscribe(listener);
    expect(listener).not.toHaveBeenCalled();
    controller.setQuery('w');
    expect(listener).toHaveBeenCalledTimes(1);
    controller.setQuery('w');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('C-L7: a throwing listener does not stop the others', async () => {
    const { controller } = await connected();
    const thrown: Array<() => void> = [];
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((task) => {
      thrown.push(task);
    });
    const after = vi.fn();
    controller.subscribe(() => {
      throw new Error('listener failed');
    });
    controller.subscribe(after);
    controller.setQuery('w');
    expect(after).toHaveBeenCalledTimes(1);
    expect(thrown).toHaveLength(1);
    expect(() => thrown[0]?.()).toThrow('listener failed');
  });

  it('C-L7: a change made by a listener is delivered after the current one, to every listener', async () => {
    const { controller } = await connected();
    const first: string[] = [];
    const second: string[] = [];
    controller.subscribe(() => {
      first.push(controller.getState().query);
      if (controller.getState().query === 'a') controller.setQuery('ab');
    });
    controller.subscribe(() => {
      second.push(controller.getState().query);
    });
    controller.setQuery('a');
    // The nested change does not interrupt the round in progress: the second listener is
    // still called in the first round (it already reads the newest snapshot), then every
    // listener gets one more round.
    expect(first).toEqual(['a', 'ab']);
    expect(second).toEqual(['ab', 'ab']);
    expect(controller.getState().query).toBe('ab');
  });

  it('C-L8: disconnect during an in-flight request, then reconnect, sends the key again once', async () => {
    const { controller, client, disconnect } = await connected();
    controller.setQuery('worker');
    vi.runAllTimers();
    const first = client.last;
    disconnect();
    expect(first.signal?.aborted).toBe(true);
    controller.connect(client);
    await settle();
    expect(qs(client)).toEqual(['worker', 'worker']);
    client.last.resolve(response('worker', ['a']));
    await settle();
    expect(controller.getState().status).toBe('ready');
    expect(controller.getState().resultsKey).toEqual({ q: 'worker', filters: {} });
  });

  it('C-L8: a late response to the interrupted request is discarded', async () => {
    const { controller, client, disconnect } = await connected();
    client.rejectOnAbort = false;
    controller.setQuery('worker');
    vi.runAllTimers();
    const first = client.last;
    disconnect();
    controller.connect(client);
    await settle();
    first.resolve(response('worker', ['stale']));
    await settle();
    expect(controller.getState().results).toEqual([]);
    client.last.resolve(response('worker', ['fresh']));
    await settle();
    expect(controller.getState().results.map((r) => r.id)).toEqual(['fresh']);
  });

  it('C-L8: disconnect while the debounce is pending; reconnect sends the key', async () => {
    const { controller, client, disconnect } = await connected();
    controller.setQuery('worker');
    disconnect();
    controller.connect(client);
    await settle();
    expect(qs(client)).toEqual(['worker']);
  });

  it('C-L9: reconnect after completion sends nothing', async () => {
    const { controller, client, disconnect } = await connected();
    await search(controller, client, 'worker');
    disconnect();
    controller.connect(client);
    await settle();
    expect(client.calls).toHaveLength(1);
    expect(controller.getState().status).toBe('ready');
  });

  it('C-L9: reconnect after a failed request sends the key again', async () => {
    const { controller, client, disconnect } = await connected();
    controller.setQuery('worker');
    vi.runAllTimers();
    client.last.reject(new YourSearchError('DOCSTORE_INVALID', 'missing document'));
    await settle();
    expect(controller.getState().status).toBe('error');
    disconnect();
    controller.connect(client);
    await settle();
    expect(qs(client)).toEqual(['worker', 'worker']);
  });

  it('C-L9: reconnect after an external ABORTED sends the key again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { controller, client, disconnect } = await connected();
    controller.setQuery('worker');
    vi.runAllTimers();
    client.last.reject(new SearchClientError('ABORTED', 'superseded', { retryable: false }));
    await settle();
    disconnect();
    controller.connect(client);
    await settle();
    expect(qs(client)).toEqual(['worker', 'worker']);
  });
});

describe('query scheduling (C-Q)', () => {
  it('C-Q1: a burst of typing sends one request with the last text', async () => {
    const { controller, client } = await connected();
    for (const text of ['w', 'wo', 'wor', 'work', 'worke', 'worker']) {
      controller.setQuery(text);
      vi.advanceTimersByTime(119);
    }
    expect(client.calls).toHaveLength(0);
    expect(controller.getState().status).toBe('searching');
    vi.advanceTimersByTime(1);
    expect(qs(client)).toEqual(['worker']);
  });

  it('C-Q2: debounceMs 0 sends at once', async () => {
    const { controller, client } = await connected({ debounceMs: 0 });
    controller.setQuery('w');
    controller.setQuery('wo');
    expect(qs(client)).toEqual(['w', 'wo']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('C-Q2: immediate and submit bypass the debounce', async () => {
    const onSubmit = vi.fn();
    const { controller, client } = await connected({ onSubmit });
    controller.setQuery('worker', { immediate: true });
    expect(qs(client)).toEqual(['worker']);
    controller.setQuery('worker runtime');
    controller.submit();
    expect(qs(client)).toEqual(['worker', 'worker runtime']);
    expect(vi.getTimerCount()).toBe(0);
    expect(onSubmit).toHaveBeenCalledWith('worker runtime');
  });

  it('C-Q2: submit with completed results for the key sends nothing but still calls onSubmit', async () => {
    const onSubmit = vi.fn();
    const { controller, client } = await connected({ onSubmit });
    await search(controller, client, 'worker');
    controller.submit();
    expect(client.calls).toHaveLength(1);
    expect(onSubmit).toHaveBeenCalledWith('worker');
  });

  it('C-Q3: keys equal after NFC and trim are deduped', async () => {
    const { controller, client } = await connected();
    const composed = 'caf' + String.fromCodePoint(0xe9); // é as one code point
    const decomposed = 'cafe' + String.fromCodePoint(0x301); // e + combining acute
    await search(controller, client, composed);
    controller.setQuery(`  ${decomposed} `);
    vi.runAllTimers();
    expect(client.calls).toHaveLength(1);
    expect(controller.getState().status).toBe('ready');
    expect(controller.getState().query).toBe(`  ${decomposed} `);
  });

  it('C-Q3: typing and deleting within the window sends nothing', async () => {
    const { controller, client } = await connected();
    await search(controller, client, 'worker');
    controller.setQuery('workers');
    controller.setQuery('worker');
    vi.runAllTimers();
    expect(client.calls).toHaveLength(1);
    expect(controller.getState().status).toBe('ready');
  });

  it('C-Q3: a live request for the same key is not sent twice', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    controller.setQuery('worker ', { immediate: true });
    controller.submit();
    expect(client.calls).toHaveLength(1);
  });

  it('C-Q3: returning to the completed key cancels the live request for another key', async () => {
    const { controller, client } = await connected();
    await search(controller, client, 'worker', ['a']);
    controller.setQuery('workers', { immediate: true });
    const other = client.last;
    controller.setQuery('worker');
    expect(other.signal?.aborted).toBe(true);
    expect(controller.getState().status).toBe('ready');
    expect(controller.getState().results.map((r) => r.id)).toEqual(['a']);
  });

  it('C-Q4: an empty key sends nothing, cancels the own request, and clears', async () => {
    const { controller, client } = await connected();
    await search(controller, client, 'worker');
    controller.setQuery('worker runtime', { immediate: true });
    const live = client.last;
    controller.setQuery('   ');
    expect(live.signal?.aborted).toBe(true);
    vi.runAllTimers();
    await settle();
    expect(client.calls).toHaveLength(2);
    expect(controller.getState()).toMatchObject({
      status: 'idle',
      results: [],
      resultsKey: null,
      total: null,
      error: null,
    });
  });

  it('C-Q5: a response for an older request is never applied', async () => {
    const { controller, client } = await connected({ debounceMs: 0 });
    client.rejectOnAbort = false;
    controller.setQuery('wor');
    const older = client.last;
    controller.setQuery('worker');
    const newer = client.last;
    newer.resolve(response('worker', ['new']));
    await settle();
    older.resolve(response('wor', ['old']));
    await settle();
    expect(controller.getState().results.map((r) => r.id)).toEqual(['new']);
    expect(controller.getState().resultsKey).toEqual({ q: 'worker', filters: {} });
  });

  it('C-Q5: previous results stay visible while a newer query searches', async () => {
    const { controller, client } = await connected();
    await search(controller, client, 'wor', ['a']);
    controller.setQuery('worker');
    expect(controller.getState()).toMatchObject({ status: 'searching', resultsKey: { q: 'wor' } });
    vi.runAllTimers();
    expect(controller.getState().status).toBe('searching');
    expect(controller.getState().results.map((r) => r.id)).toEqual(['a']);
  });

  it('C-Q6: superseded requests settle silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { controller, client } = await connected({ debounceMs: 0 });
    controller.setQuery('w');
    controller.setQuery('wo');
    await settle();
    expect(client.calls[0]?.signal?.aborted).toBe(true);
    expect(controller.getState().error).toBeNull();
    expect(controller.getState().status).toBe('searching');
    expect(warn).not.toHaveBeenCalled();
  });

  it('C-Q7: an external ABORTED keeps results, re-sends nothing, and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { controller, client } = await connected();
    await search(controller, client, 'wor', ['a']);
    controller.setQuery('worker');
    vi.runAllTimers();
    client.last.reject(new SearchClientError('ABORTED', 'superseded', { retryable: false }));
    await settle();
    expect(controller.getState()).toMatchObject({
      status: 'ready',
      error: null,
      resultsKey: { q: 'wor' },
    });
    expect(client.calls).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
    // Not a dedupe target: scheduling the same key sends it again.
    controller.setQuery('worker');
    vi.runAllTimers();
    expect(client.calls).toHaveLength(3);
    client.last.reject(new YourSearchError('ABORTED', 'signal'));
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('C-Q8: IME composition stores the text and searches at composition end', async () => {
    const { controller, client } = await connected();
    controller.setQuery('k', { composing: true });
    controller.setQuery('ka', { composing: true });
    vi.runAllTimers();
    expect(client.calls).toHaveLength(0);
    expect(controller.getState().query).toBe('ka');
    expect(controller.getState().status).toBe('searching');
    controller.setQuery('ka');
    vi.runAllTimers();
    expect(qs(client)).toEqual(['ka']);
  });

  it('C-Q8: composition cancels a pending debounce', async () => {
    const { controller, client } = await connected();
    controller.setQuery('k');
    controller.setQuery('ka', { composing: true });
    vi.runAllTimers();
    expect(client.calls).toHaveLength(0);
  });

  it('C-Q9: requests are plain, cloneable objects', async () => {
    const { controller, client } = await connected({ debounceMs: 0 });
    controller.setQuery('worker');
    expect(client.last.request).toEqual({ q: 'worker', facets: false });
    expect(structuredClone(client.last.request)).toEqual(client.last.request);
    const paged = await connected({ debounceMs: 0, pageSize: 25 });
    paged.controller.setQuery('worker');
    expect(paged.client.last.request).toEqual({ q: 'worker', limit: 25, facets: false });
  });

  it('C-Q10: own cancellations never warn, whether rejected synchronously or later', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const synchronous of [true, false]) {
      const { controller, client, disconnect } = await connected({ debounceMs: 0 });
      // Synchronous: rejected inside abort(), as the runtime does. Otherwise: later.
      client.rejectOnAbort = synchronous;
      const rejectLate = (call: (typeof client.calls)[number]): void => {
        if (!synchronous) call.reject(new SearchClientError('ABORTED', 'x', { retryable: false }));
      };
      controller.setQuery('a');
      const superseded = client.last;
      controller.setQuery('ab');
      rejectLate(superseded);
      const cleared = client.last;
      controller.setQuery('');
      rejectLate(cleared);
      controller.setQuery('abc');
      const disconnected = client.last;
      disconnect();
      rejectLate(disconnected);
      controller.connect(client);
      await settle();
      const disposed = client.last;
      controller.dispose();
      rejectLate(disposed);
      await settle();
      for (const call of [superseded, cleared, disconnected, disposed]) {
        expect(call.signal?.aborted).toBe(true);
      }
      expect(new Set([superseded, cleared, disconnected, disposed]).size).toBe(4);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports query changes and nothing else', async () => {
    const onQueryChange = vi.fn();
    const { controller } = await connected({ onQueryChange });
    controller.setQuery('w');
    controller.setQuery('w');
    controller.setQuery('wo', { composing: true });
    expect(onQueryChange.mock.calls).toEqual([['w'], ['wo']]);
  });
});

describe('status and activation', () => {
  it('is loading while the client loads, and searching once it is ready', async () => {
    const client = new FakeClient(IDLE);
    const { controller } = await connected({}, client);
    expect(controller.getState().status).toBe('idle');
    controller.setQuery('worker', { immediate: true });
    expect(controller.getState().status).toBe('loading');
    client.setState(LOADING);
    expect(controller.getState()).toMatchObject({ status: 'loading', client: LOADING });
    client.setState(READY);
    expect(controller.getState().status).toBe('searching');
    client.last.resolve(response('worker', ['a']));
    await settle();
    expect(controller.getState().status).toBe('ready');
  });

  it('activate preloads only an idle client', async () => {
    const client = new FakeClient(IDLE);
    const { controller } = await connected({}, client);
    controller.activate();
    expect(client.preloads).toBe(1);
    client.setState(errorState('INDEX_FETCH_FAILED', true));
    controller.activate(); // an explicit retry is needed in an error state
    client.setState(READY);
    controller.activate();
    expect(client.preloads).toBe(1);
  });

  it('activate does nothing while disconnected', () => {
    const controller = createSearchController();
    expect(() => {
      controller.activate();
    }).not.toThrow();
  });
});

describe('errors and retry (C-E)', () => {
  it('C-E1: a client error state is an index-scope error, reported once', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    const failing = errorState('INDEX_FETCH_FAILED', true);
    client.setState(failing);
    client.last.reject(new SearchClientError('INDEX_FETCH_FAILED', 'x', { retryable: true }));
    await settle();
    expect(controller.getState().status).toBe('error');
    expect(controller.getState().error).toEqual({
      scope: 'index',
      code: 'INDEX_FETCH_FAILED',
      message: 'INDEX_FETCH_FAILED: failed',
      retryable: true,
    });
  });

  it('C-E1: a client error while the client is ready is a query-scope error', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    client.last.reject(new SearchClientError('INDEX_FETCH_FAILED', 'chunk', { retryable: true }));
    await settle();
    expect(controller.getState()).toMatchObject({
      status: 'error',
      error: { scope: 'query', code: 'INDEX_FETCH_FAILED', retryable: true },
    });
  });

  it('C-E1: a core error is a query-scope error that is not retryable', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    client.last.reject(new YourSearchError('QUERY_INVALID', 'bad'));
    await settle();
    expect(controller.getState().error).toMatchObject({
      scope: 'query',
      code: 'QUERY_INVALID',
      retryable: false,
    });
  });

  it('C-E1: anything else is a retryable INTERNAL_ERROR', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    client.last.reject(new TypeError('boom'));
    await settle();
    expect(controller.getState().error).toMatchObject({
      scope: 'query',
      code: 'INTERNAL_ERROR',
      message: 'boom',
      retryable: true,
    });
  });

  it('C-E1: a query error belongs to its key; another key clears it', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    client.last.reject(new YourSearchError('QUERY_INVALID', 'bad'));
    await settle();
    controller.setQuery('runtime');
    expect(controller.getState().error).toBeNull();
    expect(controller.getState().status).toBe('searching');
  });

  it('C-E2: index-scope retry preloads, then searches the current query once ready', async () => {
    const client = new FakeClient(errorState('INDEX_FETCH_FAILED', true));
    const { controller } = await connected({ initialQuery: 'worker' }, client);
    client.last.reject(new SearchClientError('INDEX_FETCH_FAILED', 'x', { retryable: true }));
    await settle();
    expect(client.calls).toHaveLength(1);
    controller.retry();
    expect(client.preloads).toBe(1);
    expect(controller.getState().status).toBe('error'); // the client has not moved yet
    client.setState(LOADING);
    expect(client.calls).toHaveLength(1);
    // Waiting for the reloaded index counts as pending, never as ready (found by C-I4).
    expect(controller.getState()).toMatchObject({ status: 'loading', error: null });
    client.setState(READY);
    expect(controller.getState().status).toBe('searching');
    expect(qs(client)).toEqual(['worker', 'worker']);
    client.last.resolve(response('worker', ['a']));
    await settle();
    expect(controller.getState()).toMatchObject({ status: 'ready', error: null });
  });

  it('C-E2: nothing is searched again when the client recovers without a UI retry', async () => {
    const client = new FakeClient(errorState('INDEX_FETCH_FAILED', true));
    await connected({ initialQuery: 'worker' }, client);
    client.last.reject(new SearchClientError('INDEX_FETCH_FAILED', 'x', { retryable: true }));
    await settle();
    client.setState(LOADING);
    client.setState(READY);
    expect(client.calls).toHaveLength(1);
  });

  it('C-E2: a retry that fails again leaves no pending re-run', async () => {
    const client = new FakeClient(errorState('INDEX_FETCH_FAILED', true));
    const { controller } = await connected({ initialQuery: 'worker' }, client);
    controller.retry();
    client.setState(errorState('INDEX_FETCH_FAILED', true));
    client.setState(READY);
    expect(client.calls).toHaveLength(1);
  });

  it('C-E3: query-scope retry sends the same key again', async () => {
    const { controller, client } = await connected();
    controller.setQuery('worker', { immediate: true });
    client.last.reject(new SearchClientError('INDEX_FETCH_FAILED', 'chunk', { retryable: true }));
    await settle();
    controller.retry();
    expect(qs(client)).toEqual(['worker', 'worker']);
    expect(controller.getState().status).toBe('searching');
    expect(controller.getState().error).toBeNull();
  });

  it('C-E3: retry does nothing for a non-retryable error or without an error', async () => {
    const { controller, client } = await connected();
    controller.retry();
    controller.setQuery('worker', { immediate: true });
    client.last.reject(new YourSearchError('QUERY_INVALID', 'bad'));
    await settle();
    controller.retry();
    expect(client.calls).toHaveLength(1);
    client.setState(errorState('INDEX_TOO_LARGE', false));
    controller.retry();
    expect(client.preloads).toBe(0);
  });

  it('C-E4: losing the generation keeps the previous results with an index error', async () => {
    const { controller, client } = await connected();
    await search(controller, client, 'worker', ['a', 'b']);
    const results = controller.getState().results;
    client.setState(errorState('INDEX_INTEGRITY_FAILED', true));
    expect(controller.getState()).toMatchObject({
      status: 'error',
      error: { scope: 'index', code: 'INDEX_INTEGRITY_FAILED', retryable: true },
    });
    expect(controller.getState().results).toBe(results);
  });

  it('C-E4: retry after generation loss searches the key again despite its old results', async () => {
    const { controller, client } = await connected();
    await search(controller, client, 'worker', ['a']);
    client.setState(errorState('INDEX_INTEGRITY_FAILED', true));
    controller.retry();
    client.setState(READY);
    expect(qs(client)).toEqual(['worker', 'worker']);
  });
});
