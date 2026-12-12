/**
 * The Worker lifecycle in real browsers (planning review section 6.5): `destroy()` after
 * `ready` terminates the Worker and every later call rejects with `ABORTED` (T-X4, T-X2);
 * a Worker that crashes after `ready` fails the in-flight and the queued request with a
 * retryable `WORKER_FAILED`, and the retry starts a new Worker (T-WL2; T-W11 points to it).
 */
import { expect, fixture, MANIFEST_PATH, test, testWorker } from './fixtures.ts';

/** e2e/page/test-worker.ts (mode crash-on-search) crashes on a search for exactly this text. */
const CRASH_QUERY = 'crash-the-worker';

const ABORTED = { ok: false, error: { kind: 'client', code: 'ABORTED' } };
const WORKER_FAILED = {
  ok: false,
  error: { kind: 'client', code: 'WORKER_FAILED', retryable: true },
};

test('T-X4, T-X2: destroy() after ready terminates the Worker', async ({ harness, page }) => {
  const id = await harness.create({ manifestUrl: MANIFEST_PATH });
  await harness.preload(id);
  expect(page.workers()).toHaveLength(1);

  await harness.destroy(id);
  await expect.poll(() => page.workers().length).toBe(0);
  expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject(ABORTED);
  expect(await harness.run(id, 'suggest', { q: 'conf' })).toMatchObject(ABORTED);
  await harness.destroy(id); // idempotent
  expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: 'worker' });
  expect(await harness.notifiedAfterDestroy(id)).toBe(0);
});

test('T-WL2, T-W11: a Worker crash after ready fails outstanding requests; the retry recovers', async ({
  harness,
  page,
}) => {
  const id = await harness.create({
    manifestUrl: MANIFEST_PATH,
    worker: testWorker('crash-on-search'),
  });
  await harness.preload(id);
  expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: 'worker' });
  expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject({ ok: true });

  const inFlight = await harness.start(id, 'search', { q: CRASH_QUERY });
  const queued = await harness.start(id, 'suggest', { q: 'conf' });
  expect(await harness.settled(inFlight)).toMatchObject(WORKER_FAILED);
  expect(await harness.settled(queued)).toMatchObject(WORKER_FAILED);
  expect(await harness.state(id)).toMatchObject({
    status: 'error',
    error: { code: 'WORKER_FAILED', retryable: true },
  });
  await expect.poll(() => page.workers().length).toBe(0);

  await harness.preload(id);
  expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: 'worker' });
  expect(await harness.factoryCalls(id)).toBe(2);
  expect(await harness.statuses(id)).toEqual(['loading', 'ready', 'error', 'loading', 'ready']);
  expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject({
    ok: true,
    value: { buildId: fixture.manifest.buildId },
  });
  expect(page.workers()).toHaveLength(1);
});
