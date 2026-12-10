/**
 * Scheduler semantics through the client, over a scriptable executor (planning review
 * sections 6.2 and 7.5; TD-28 M3-D7, T1, T6): latest-wins per lane, the engine slot, caller
 * aborts, the single delivery point, and main-side generation settlement.
 */
import type { SearchResponse, SuggestResponse } from '@yoursearch/core';
import { describe, expect, it, vi } from 'vitest';

import { createClient, type SearchClient } from '../src/client.ts';
import { SearchClientError } from '../src/errors.ts';
import { BUILD_A, BUILD_B, FakeExecutor, type FakeSession } from './fake-executor.ts';
import { settle } from './helpers.ts';

const MANIFEST = 'https://site.test/search/manifest.json';

interface Tracked<T> {
  state: 'pending' | 'resolved' | 'rejected';
  value: T | undefined;
  error: unknown;
}

function track<T>(promise: Promise<T>): Tracked<T> {
  const tracked: Tracked<T> = { state: 'pending', value: undefined, error: undefined };
  promise.then(
    (value) => {
      tracked.state = 'resolved';
      tracked.value = value;
    },
    (error: unknown) => {
      tracked.state = 'rejected';
      tracked.error = error;
    },
  );
  return tracked;
}

async function readyClient(
  release: 'sync' | 'manual' = 'manual',
): Promise<{ client: SearchClient; executor: FakeExecutor; session: FakeSession }> {
  const executor = new FakeExecutor();
  const client = createClient({ manifestUrl: MANIFEST }, executor.launch);
  const loading = client.preload();
  const session = executor.last.succeed({ release });
  await loading;
  return { client, executor, session };
}

const search = (client: SearchClient, q: string, signal?: AbortSignal) =>
  track(client.search({ q }, signal === undefined ? undefined : { signal }));
const suggest = (client: SearchClient, q: string, signal?: AbortSignal) =>
  track(client.suggest({ q }, signal === undefined ? undefined : { signal }));

function expectAborted(tracked: Tracked<unknown>, reason: RegExp): void {
  expect(tracked.state).toBe('rejected');
  expect(tracked.error).toBeInstanceOf(SearchClientError);
  expect(tracked.error).toMatchObject({ code: 'ABORTED', retryable: false });
  expect((tracked.error as Error).message).toMatch(reason);
}

const tagOf = (tracked: Tracked<SearchResponse | SuggestResponse>): string | undefined =>
  tracked.value?.query.q;

describe('latest-wins per lane (M3-D7)', () => {
  it('T-L1: 20 searches while the slot is busy execute only the in-flight and the last', async () => {
    const { client, session } = await readyClient();
    const calls = Array.from({ length: 20 }, (_, i) => search(client, `q${i}`));
    await settle();
    expect(session.queries).toEqual(['q0']);

    session.runFor('q0').release();
    session.runFor('q19').release();
    session.runFor('q0').ok();
    session.runFor('q19').ok();
    await settle();

    expect(session.queries).toEqual(['q0', 'q19']);
    // q1 ... q18 were never dispatched; q0 was superseded while it ran (T-L2).
    const neverRun = calls.slice(1, 19);
    expect(neverRun).toHaveLength(18);
    for (const call of neverRun) expectAborted(call, /search was superseded/);
    expectAborted(must(calls[0]), /superseded/);
    expect(must(calls[19]).state).toBe('resolved');
    expect(tagOf(must(calls[19]))).toBe('q19');
  });

  it('T-L2: an in-flight search superseded rejects at once and its result is discarded', async () => {
    const { client, session } = await readyClient();
    const first = search(client, 'one');
    session.runFor('one').release();
    const second = search(client, 'two');
    await settle();
    // Rejected before its own outcome exists.
    expectAborted(first, /superseded/);
    expect(session.queries).toEqual(['one', 'two']);

    session.runFor('one').ok();
    await settle();
    expectAborted(first, /superseded/);
    session.runFor('two').ok();
    await settle();
    expect(tagOf(second)).toBe('two');
  });

  it('T-L3: search(q) and suggest(q) do not supersede each other', async () => {
    const { client, session } = await readyClient();
    const s = search(client, 'q');
    const u = suggest(client, 'q');
    await settle();
    // One engine slot: the suggestion waits for the search's engine phase.
    expect(session.queries).toEqual(['q']);
    session.runFor('q').release();
    expect(session.runs.map((r) => r.kind)).toEqual(['search', 'suggest']);
    session.runs.forEach((run) => {
      run.ok();
    });
    await settle();
    expect(s.state).toBe('resolved');
    expect(u.state).toBe('resolved');
    expect(u.value).toHaveProperty('suggestions');
  });

  it('dispatches the oldest queued request across lanes first (FIFO)', async () => {
    const { client, session } = await readyClient();
    search(client, 's0');
    suggest(client, 'u1');
    search(client, 's1');
    await settle();
    session.runFor('s0').release();
    expect(session.queries).toEqual(['s0', 'u1']);
    session.runFor('u1').release();
    expect(session.queries).toEqual(['s0', 'u1', 's1']);
  });

  it('a superseding request keeps its place: the lane is re-queued at the end', async () => {
    const { client, session } = await readyClient();
    search(client, 's0');
    search(client, 's1');
    suggest(client, 'u1');
    search(client, 's2');
    await settle();
    session.runFor('s0').release();
    session.runFor('u1').release();
    expect(session.queries).toEqual(['s0', 'u1', 's2']);
  });

  it('T-L7: a slow hydration does not delay the next request (the slot is free once released)', async () => {
    const { client, session } = await readyClient();
    search(client, 'a');
    session.runFor('a').release(); // engine phase over; its chunk fetch is still pending
    const u = suggest(client, 'b');
    const s = search(client, 'c');
    expect(session.queries).toEqual(['a', 'b']);
    session.runFor('b').release();
    expect(session.queries).toEqual(['a', 'b', 'c']);
    session.runFor('b').ok();
    session.runFor('c').release();
    session.runFor('c').ok();
    await settle();
    expect(u.state).toBe('resolved');
    expect(s.state).toBe('resolved');
  });

  it('T-L8: a lane never delivers out of order', async () => {
    const { client, session } = await readyClient();
    const delivered: string[] = [];
    const issue = (q: string): void => {
      void client.search({ q }).then(
        (r) => delivered.push(r.query.q),
        () => undefined,
      );
    };
    // Each request completes only after its successor was issued, in reverse order.
    for (let i = 0; i < 5; i++) {
      issue(`q${i}`);
      session.runFor(`q${i}`).release();
    }
    for (let i = 4; i >= 0; i--) session.runFor(`q${i}`).ok();
    await settle();
    expect(delivered).toEqual(['q4']);
  });

  it('an outcome frees the slot when the release was never reported; a late release is ignored', async () => {
    const { client, session } = await readyClient();
    search(client, 'a');
    suggest(client, 'b');
    search(client, 'c');
    session.runFor('a').ok(); // superseded by c already; still frees the slot
    await settle();
    expect(session.queries).toEqual(['a', 'b']);
    session.runFor('a').release(); // late: must not free the slot held by b
    await settle();
    expect(session.queries).toEqual(['a', 'b']);
    session.runFor('b').release();
    expect(session.queries).toEqual(['a', 'b', 'c']);
  });

  it('a released request whose outcome never arrives does not block later requests', async () => {
    const { client, session } = await readyClient('sync');
    for (let i = 0; i < 3; i++) search(client, `q${i}`);
    await settle();
    expect(session.queries).toEqual(['q0', 'q1', 'q2']);
  });
});

describe('caller cancellation (TD-28 T1)', () => {
  it('T-L4: a signal aborted before dispatch rejects at once; the request never runs', async () => {
    const { client, session } = await readyClient();
    search(client, 'busy');
    const controller = new AbortController();
    const queued = suggest(client, 'queued', controller.signal);
    controller.abort();
    await settle();
    expectAborted(queued, /suggestion request was aborted by its caller/);
    session.runFor('busy').release();
    expect(session.queries).toEqual(['busy']);
  });

  it('T-L5: a signal aborted in flight rejects at once; the late result is discarded', async () => {
    const { client, session } = await readyClient();
    const controller = new AbortController();
    const running = search(client, 'a', controller.signal);
    const next = suggest(client, 'b');
    controller.abort();
    await settle();
    expectAborted(running, /aborted by its caller/);
    // The engine phase still occupies the slot until it is released.
    expect(session.queries).toEqual(['a']);
    session.runFor('a').release();
    session.runFor('a').ok();
    session.runFor('b').ok();
    await settle();
    expectAborted(running, /aborted by its caller/);
    expect(next.state).toBe('resolved');
  });

  it('T-L6: an already aborted signal rejects without dispatching or loading', async () => {
    const executor = new FakeExecutor();
    const client = createClient({ manifestUrl: MANIFEST }, executor.launch);
    const signal = AbortSignal.abort();
    const idle = search(client, 'x', signal);
    await settle();
    expectAborted(idle, /aborted by its caller/);
    expect(executor.launches).toHaveLength(0);
    expect(client.state.status).toBe('idle');

    const ready = await readyClient();
    const call = suggest(ready.client, 'y', signal);
    await settle();
    expectAborted(call, /aborted by its caller/);
    expect(ready.session.runs).toHaveLength(0);
  });

  it('removes its abort listener once the request settles, however it settles', async () => {
    const { client, session } = await readyClient('sync');
    const signals = [new AbortController(), new AbortController()].map((c) => c.signal);
    const spies = signals.map((s) => vi.spyOn(s, 'removeEventListener'));
    search(client, 'done', signals[0]);
    search(client, 'next', signals[1]); // supersedes 'done'
    session.runFor('next').ok();
    await settle();
    for (const spy of spies) expect(spy).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('never passes the caller signal to the executor', async () => {
    const { client, session } = await readyClient('sync');
    const spy = vi.spyOn(session, 'search');
    search(client, 'x', new AbortController().signal);
    await settle();
    expect(spy).toHaveBeenCalledWith({ q: 'x' }, expect.any(Function));
    expect(spy.mock.calls[0]).toHaveLength(2);
  });
});

describe('the delivery point (section 7.5, V2 to V4)', () => {
  it('T-WL13: a response with another buildId rejects that request only, with INTERNAL_ERROR', async () => {
    const { client, session } = await readyClient('sync');
    const envelope = search(client, 'envelope');
    session.runFor('envelope').ok(BUILD_B);
    await settle();
    expect(envelope.state).toBe('rejected');
    expect(envelope.error).toMatchObject({ code: 'INTERNAL_ERROR', retryable: true });
    expect(envelope.error).toBeInstanceOf(SearchClientError);

    const inner = suggest(client, 'inner');
    session.runFor('inner').ok(BUILD_A, BUILD_B);
    await settle();
    expect(inner.error).toMatchObject({ code: 'INTERNAL_ERROR' });

    expect(client.state.status).toBe('ready');
    const fine = search(client, 'fine');
    session.runFor('fine').ok();
    await settle();
    expect(fine.value?.buildId).toBe(BUILD_A);
  });

  it('passes request errors through unchanged and keeps the client ready', async () => {
    const { client, session } = await readyClient('sync');
    const error = new SearchClientError('INDEX_FETCH_FAILED', 'chunk x: network', {
      retryable: true,
    });
    const call = search(client, 'x');
    session.runFor('x').fail(error);
    await settle();
    expect(call.error).toBe(error);
    expect(client.state.status).toBe('ready');
  });

  it('an executor that rejects or throws gives INTERNAL_ERROR with the cause, and frees the slot', async () => {
    const { client, session } = await readyClient();
    const rejected = search(client, 'a');
    const queued = suggest(client, 'b');
    const bug = new TypeError('executor bug');
    session.runFor('a').reject(bug);
    await settle();
    expect(rejected.error).toMatchObject({ code: 'INTERNAL_ERROR', retryable: true, cause: bug });
    expect((rejected.error as Error).message).toContain('TypeError: executor bug');
    expect(session.queries).toEqual(['a', 'b']);

    vi.spyOn(session, 'search').mockImplementation(() => {
      throw new RangeError('sync bug');
    });
    const thrown = search(client, 'c');
    session.runFor('b').release();
    await settle();
    expect(thrown.error).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect((thrown.error as Error).message).toContain('RangeError: sync bug');
    expect(queued.state).toBe('pending');
  });
});

describe('generation loss, main side (section 7.5)', () => {
  const lost = (path = 'docs-0001.json') =>
    new SearchClientError(
      'INDEX_FETCH_FAILED',
      `the request for artifact ${path} returned HTTP 404`,
      {
        retryable: true,
      },
    );

  it('T-G1: a hydrating search and an in-flight suggestion reject with the same E', async () => {
    const { client, executor, session } = await readyClient();
    const a = search(client, 'a');
    session.runFor('a').release(); // hydrating: its chunk is being fetched
    const s = suggest(client, 's'); // dispatched, engine phase still running
    await settle();
    expect(session.queries).toEqual(['a', 's']);
    const states: string[] = [];
    client.subscribe((state) => states.push(state.status));

    const E = lost();
    session.runFor('a').fail(E, true, 'docs-0001.json');
    await settle();
    expect(a.error).toBe(E);
    expect(s.error).toBe(E);
    expect(states).toEqual(['error']);
    expect(client.state).toEqual({
      status: 'error',
      error: { code: 'INDEX_FETCH_FAILED', message: E.message, retryable: true },
    });
    // The session was ended: its attempt signal is aborted.
    expect(executor.last.config.signal.aborted).toBe(true);
  });

  it('T-G1: a queued request rejects with E and is never dispatched', async () => {
    const { client, session } = await readyClient();
    const busy = suggest(client, 'busy'); // holds the slot
    const queued = search(client, 'queued');
    await settle();
    const E = lost();
    session.runFor('busy').fail(E, true);
    await settle();
    expect(busy.error).toBe(E);
    expect(queued.error).toBe(E);
    expect(session.queries).toEqual(['busy']);
  });

  it('T-G1 as specified: S2 queued after S supersedes S first; A and S2 get E', async () => {
    const { client, session } = await readyClient();
    const a = search(client, 'A');
    session.runFor('A').release();
    const s = suggest(client, 'S'); // in flight, holds the slot
    const s2 = suggest(client, 'S2'); // queued in the same lane
    await settle();
    // Strict latest-wins settles S when S2 is issued, before any loss exists.
    expectAborted(s, /superseded/);
    const E = lost();
    session.runFor('A').fail(E, true);
    await settle();
    expect(a.error).toBe(E);
    expect(s2.error).toBe(E);
    expect(session.queries).toEqual(['A', 'S']);
  });

  it('T-G4: completions that arrive after the loss never reach a caller, and E is never replaced', async () => {
    const { client, session } = await readyClient();
    const a = search(client, 'a');
    session.runFor('a').release();
    const s = suggest(client, 's');
    session.runFor('s').release();
    const E = lost();
    session.runFor('a').fail(E, true);
    await settle();
    expect(a.error).toBe(E);
    // A late result of the lost generation: dropped, the caller keeps E.
    session.runFor('s').ok();
    await settle();
    expect(s.error).toBe(E);
    const late = search(client, 'late');
    await settle();
    expect(late.error).toBe(E);
    expect(session.queries).toEqual(['a', 's']); // nothing dispatched after the loss
    expect(client.state).toMatchObject({ error: { message: E.message } });
  });

  it('a second loss report from the same generation changes nothing', async () => {
    const { client, session } = await readyClient();
    const a = search(client, 'a');
    session.runFor('a').release();
    const s = suggest(client, 's');
    session.runFor('s').release();
    const states: string[] = [];
    client.subscribe((state) => states.push(state.status));
    const E = lost('one.json');
    session.runFor('s').fail(E, true);
    session.runFor('a').fail(lost('two.json'), true, 'two.json');
    await settle();
    expect(a.error).toBe(E);
    expect(s.error).toBe(E);
    expect(states).toEqual(['error']);
    expect((await client.search({ q: 'x' }).catch((e: unknown) => e)) as Error).toBe(E);
  });

  it('T-G5: after the loss, search rejects with E; preload starts a fresh generation', async () => {
    const { client, executor, session } = await readyClient('sync');
    search(client, 'a');
    const E = lost('docs-0003.json');
    session.runFor('a').fail(E, true, 'docs-0003.json');
    await settle();

    await expect(client.search({ q: 'b' })).rejects.toBe(E);
    expect(executor.launches).toHaveLength(1);

    const retry = client.preload();
    expect(client.state).toEqual({ status: 'loading', loadedBytes: 0, totalBytes: null });
    expect(executor.launches).toHaveLength(2);
    const config = executor.last.config;
    expect(config.signal).not.toBe(must(executor.launches[0]).config.signal);
    expect(config.signal.aborted).toBe(false);
    expect([...config.reloadPaths]).toEqual(['docs-0003.json']);

    const next = executor.last.succeed({ buildId: BUILD_B, release: 'sync' });
    await retry;
    const result = search(client, 'c');
    next.runFor('c').ok();
    await settle();
    expect(result.value?.buildId).toBe(BUILD_B);
    expect(session.queries).toEqual(['a']); // the old session got nothing more
  });

  it('a transient error is not a loss: only that request fails, the client stays ready', async () => {
    const { client, session } = await readyClient();
    const a = search(client, 'a');
    session.runFor('a').release();
    const s = suggest(client, 's');
    session.runFor('s').release();
    const states: string[] = [];
    client.subscribe((state) => states.push(state.status));
    const transient = new SearchClientError('INDEX_FETCH_FAILED', 'network', { retryable: true });
    session.runFor('a').fail(transient, false);
    session.runFor('s').ok();
    await settle();
    expect(a.error).toBe(transient);
    expect(s.state).toBe('resolved');
    expect(states).toEqual([]);
  });
});

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}
