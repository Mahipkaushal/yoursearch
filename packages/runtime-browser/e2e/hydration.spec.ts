/**
 * Hydration, the document store, and generation invalidation in real browsers, in both
 * execution modes. Search A (`cafe`) and search B (`tide`) hydrate disjoint chunks (checked
 * against the chunk files first), so a test can hold A's chunk on the server while B runs.
 *
 * - T-L7: A's slow chunk does not delay B. B is dispatched and resolves while A's chunk is
 *   still held (latest-wins settles A with `ABORTED`), and a suggestion resolves while A
 *   hydrates, after which A resolves too.
 * - T-K1: two searches that need one chunk share a single fetch.
 * - T-K8: budgets 0, the default, and unbounded give identical responses, cold and warm,
 *   equal to the Node reference. The request log shows the budgets differ (0 refetches).
 * - T-G1: A's chunk returns 404 while B hydrates another chunk. The generation is
 *   invalidated: B rejects with the same error (naming A's chunk), B's chunk fetch is
 *   aborted, and the state goes `ready -> error`. A suggestion that completed before the
 *   failure was detected keeps its result.
 * - T-G6: a transient failure (HTTP 503) on A's chunk rejects only A. Other requests resolve,
 *   the state stays `ready`, and the chunk is fetched again next time.
 *
 * Suggestions read no chunks, so a real browser cannot keep one in flight while a chunk
 * fails. The suggestion cases of T-G1 (in flight, or queued behind the slot, when the loss
 * is reported) are covered by the Vitest suites (S5, S6).
 */
import type { SearchRequest } from '@yoursearch/core';

import { expect, fixture, MODES, test, type HarnessPage } from './fixtures.ts';
import { chunksFor, comparable, expected, type Request } from './reference.ts';
import type { FaultServer } from './server.ts';

const A: SearchRequest = { q: 'cafe' };
const B: SearchRequest = { q: 'tide' };
const ABORTED = { ok: false, error: { kind: 'client', code: 'ABORTED' } };
const resolved = { ok: true, value: { buildId: fixture.manifest.buildId } };

/** The chunks A and B hydrate; they must not overlap. */
async function chunksOfAAndB(): Promise<{ a: string[]; b: string[] }> {
  const a = await chunksFor(A);
  const b = await chunksFor(B);
  expect(a.length).toBeGreaterThan(0);
  expect(b.length).toBeGreaterThan(0);
  expect(a.filter((path) => b.includes(path))).toEqual([]);
  return { a, b };
}

const isPending = (site: FaultServer, path: string): boolean =>
  site.requestsFor(path).some((r) => r.outcome === 'pending');

async function waitUntilPending(site: FaultServer, paths: readonly string[]): Promise<void> {
  for (const path of paths) await expect.poll(() => isPending(site, path)).toBe(true);
}

/** A client that has loaded, with its chunks still uncached. */
async function readyClient(harness: HarnessPage, spec: (typeof MODES)[number]['spec']) {
  const id = await harness.create(spec);
  await harness.preload(id);
  return id;
}

const releaseAll = (site: FaultServer, paths: readonly string[]): void => {
  for (const path of paths) site.release(path);
};

for (const mode of MODES) {
  test.describe(`hydration (${mode.name})`, () => {
    test("T-L7: B is not delayed by A's slow chunk (B supersedes A)", async ({ harness, site }) => {
      const { a } = await chunksOfAAndB();
      for (const path of a) site.fault(path, { hold: true, times: 1 });
      const id = await readyClient(harness, mode.spec);
      const opA = await harness.start(id, 'search', A);
      await waitUntilPending(site, a);

      expect(await harness.run(id, 'search', B)).toMatchObject(resolved);
      expect(await harness.settled(opA)).toMatchObject(ABORTED);
      for (const path of a) expect(isPending(site, path), path).toBe(true);
      releaseAll(site, a);
    });

    test("T-L7: a suggestion is not delayed by A's slow chunk; A resolves after it", async ({
      harness,
      site,
    }) => {
      const { a } = await chunksOfAAndB();
      for (const path of a) site.fault(path, { hold: true, times: 1 });
      const id = await readyClient(harness, mode.spec);
      const opA = await harness.start(id, 'search', A);
      await waitUntilPending(site, a);

      expect(await harness.run(id, 'suggest', { q: 'conf' })).toMatchObject(resolved);
      expect(await harness.isSettled(opA)).toBe(false);
      releaseAll(site, a);
      expect(await harness.settled(opA)).toMatchObject(resolved);
    });

    test('T-K1: concurrent searches for one chunk share a single fetch', async ({
      harness,
      page,
      site,
    }) => {
      const { a } = await chunksOfAAndB();
      for (const path of a) site.fault(path, { hold: true, times: 1 });
      const id = await readyClient(harness, mode.spec);
      const first = await harness.start(id, 'search', A);
      await waitUntilPending(site, a);
      const second = await harness.start(id, 'search', { ...A, limit: 5 });
      expect(await harness.settled(first)).toMatchObject(ABORTED);
      // The second search is waiting for the same, still held, fetch.
      await page.waitForTimeout(300);
      expect(await harness.isSettled(second)).toBe(false);
      releaseAll(site, a);
      expect(await harness.settled(second)).toMatchObject(resolved);
      // Warm: served from the document store.
      expect(await harness.run(id, 'search', A)).toMatchObject(resolved);
      for (const path of a) expect(site.requestsFor(path), path).toHaveLength(1);
    });

    test('T-K8: budgets 0, default, and unbounded give identical responses, cold and warm', async ({
      harness,
      site,
    }) => {
      const requests: Request[] = [
        ...['search', 'install', 'configuration', 'cafe', 'tide', 'notes', 'garden'].map(
          (q): Request => ({ kind: 'search', request: { q } }),
        ),
        { kind: 'search', request: { q: 'search', offset: 1, limit: 2 } },
        { kind: 'search', request: { q: '', limit: 50 } },
        { kind: 'suggest', request: { q: 'se' } },
      ];
      const reference = await expected(requests);
      const chunkRequests = (): number =>
        site.requests.filter((r) => fixture.chunkPaths.includes(r.path)).length;
      const warmFetches = new Map<string, number>();
      for (const [name, budget] of [
        ['0', 0],
        ['default', undefined],
        ['unbounded', Number.MAX_SAFE_INTEGER],
      ] as const) {
        const spec =
          budget === undefined ? mode.spec : { ...mode.spec, docStoreCacheBytes: budget };
        const id = await readyClient(harness, spec);
        for (const pass of ['cold', 'warm']) {
          const before = chunkRequests();
          for (const [i, r] of requests.entries()) {
            const outcome = await harness.run(id, r.kind, r.request);
            expect(comparable(outcome), `${name} ${pass}: ${JSON.stringify(r)}`).toEqual(
              reference[i],
            );
          }
          if (pass === 'warm') warmFetches.set(name, chunkRequests() - before);
        }
        await harness.destroy(id);
      }
      expect(warmFetches.get('0')).toBeGreaterThan(0);
      expect(warmFetches.get('default')).toBe(0);
      expect(warmFetches.get('unbounded')).toBe(0);
    });

    test("T-G1: A's chunk 404 while B hydrates: both settle, B with the same error E", async ({
      harness,
      site,
    }) => {
      const { a, b } = await chunksOfAAndB();
      for (const path of a) site.fault(path, { hold: true, status: 404 });
      for (const path of b) site.fault(path, { hold: true });
      const id = await readyClient(harness, mode.spec);
      const opA = await harness.start(id, 'search', A);
      await waitUntilPending(site, a);
      // Completed before the failure is detected: computed from a valid generation.
      expect(await harness.run(id, 'suggest', { q: 'conf' })).toMatchObject(resolved);
      const opB = await harness.start(id, 'search', B);
      expect(await harness.settled(opA)).toMatchObject(ABORTED);
      await waitUntilPending(site, b);

      releaseAll(site, a);
      const outcomeB = await harness.settled(opB);
      expect(outcomeB).toMatchObject({
        ok: false,
        error: { kind: 'client', code: 'INDEX_FETCH_FAILED', retryable: true },
      });
      if (outcomeB.ok) throw new Error('unreachable');
      expect(a.some((path) => outcomeB.error.message.includes(path.slice('/search/'.length)))).toBe(
        true,
      );
      expect(await harness.state(id)).toEqual({
        status: 'error',
        error: { code: 'INDEX_FETCH_FAILED', message: outcomeB.error.message, retryable: true },
      });
      // B's chunk fetch was aborted with the generation.
      for (const path of b) {
        await expect
          .poll(() => site.requestsFor(path).map((r) => r.outcome))
          .toEqual(['closed-by-client']);
      }
      releaseAll(site, b);
      expect(await harness.run(id, 'suggest', { q: 'conf' })).toEqual({
        ok: false,
        error: outcomeB.error,
      });
      expect(await harness.statuses(id)).toEqual(['loading', 'ready', 'error']);
    });

    test("T-G6: a transient failure on A's chunk while B hydrates: only A fails", async ({
      harness,
      site,
    }) => {
      const { a, b } = await chunksOfAAndB();
      for (const path of a) site.fault(path, { hold: true, status: 503, times: 1 });
      for (const path of b) site.fault(path, { hold: true, times: 1 });
      const id = await readyClient(harness, mode.spec);
      const opA = await harness.start(id, 'search', A);
      await waitUntilPending(site, a);
      const opB = await harness.start(id, 'search', B);
      expect(await harness.settled(opA)).toMatchObject(ABORTED);
      await waitUntilPending(site, b);

      releaseAll(site, a);
      releaseAll(site, b);
      expect(await harness.settled(opB)).toMatchObject(resolved);
      expect(await harness.state(id)).toMatchObject({ status: 'ready' });
      // The failed chunk was not cached: A fetches it again and resolves.
      expect(await harness.run(id, 'search', A)).toMatchObject(resolved);
      for (const path of a) expect(site.requestsFor(path), path).toHaveLength(2);
      expect(await harness.statuses(id)).toEqual(['loading', 'ready']);
    });

    test("T-G6: a transient failure on A's chunk rejects A only; a suggestion resolves", async ({
      harness,
      site,
    }) => {
      const { a } = await chunksOfAAndB();
      for (const path of a) site.fault(path, { hold: true, status: 503, times: 1 });
      const id = await readyClient(harness, mode.spec);
      const opA = await harness.start(id, 'search', A);
      await waitUntilPending(site, a);
      expect(await harness.run(id, 'suggest', { q: 'conf' })).toMatchObject(resolved);

      releaseAll(site, a);
      expect(await harness.settled(opA)).toMatchObject({
        ok: false,
        error: { kind: 'client', code: 'INDEX_FETCH_FAILED', retryable: true },
      });
      expect(await harness.state(id)).toMatchObject({ status: 'ready' });
      expect(await harness.run(id, 'search', A)).toMatchObject(resolved);
      expect(await harness.run(id, 'search', B)).toMatchObject(resolved);
      expect(await harness.statuses(id)).toEqual(['loading', 'ready']);
    });
  });
}
