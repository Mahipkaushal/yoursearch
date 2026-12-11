/**
 * Main-thread execution and the Worker fallback in real browsers (planning review section
 * 7.4, M3-D6): `worker: false` (T-W2), no `Worker` global (T-W3), a Worker script that
 * 404s (T-W6) or throws while it is evaluated (T-W7). T-W6 and T-W7 are also the evidence
 * for the "no startup timeout" decision: every engine must report these failures through
 * the Worker's `error` event, or the load would hang.
 */
import { expect, fixture, MANIFEST_PATH, test, WORKER_PATH } from './fixtures.ts';

const searchBuildId = { ok: true, value: { buildId: fixture.manifest.buildId } };

test('T-W2: worker: false runs on the main thread without a fallback reason', async ({
  harness,
  page,
}) => {
  const id = await harness.create({ manifestUrl: MANIFEST_PATH, worker: false });
  await harness.preload(id);
  expect(await harness.state(id)).toEqual({
    status: 'ready',
    execution: 'main-thread',
    integrity: 'verified',
  });
  expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject(searchBuildId);
  expect(page.workers()).toHaveLength(0);
});

test('T-W3: without a Worker global the client falls back with reason unsupported', async ({
  harness,
  page,
  site,
}) => {
  await page.addInitScript(() => {
    delete (globalThis as { Worker?: unknown }).Worker;
  });
  await page.reload();
  await page.waitForFunction(() => 'harness' in window);
  const id = await harness.create({ manifestUrl: MANIFEST_PATH });
  await harness.preload(id);
  expect(await harness.state(id)).toEqual({
    status: 'ready',
    execution: 'main-thread',
    integrity: 'verified',
    fallback: 'unsupported',
  });
  expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject(searchBuildId);
  expect(site.requestsFor(WORKER_PATH)).toHaveLength(0);
});

const BROKEN_WORKERS = [
  { name: 'T-W6: the Worker script is a 404', fault: { status: 404 } },
  {
    name: 'T-W7: the Worker script throws while it is evaluated',
    fault: { body: 'throw new Error("broken worker");' },
  },
] as const;

for (const broken of BROKEN_WORKERS) {
  test(`${broken.name}: fallback failed, then a main-thread load`, async ({
    harness,
    page,
    site,
  }) => {
    site.fault(WORKER_PATH, broken.fault);
    const id = await harness.create({ manifestUrl: MANIFEST_PATH });
    await harness.preload(id);
    expect(await harness.state(id)).toEqual({
      status: 'ready',
      execution: 'main-thread',
      integrity: 'verified',
      fallback: 'failed',
    });
    expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject(searchBuildId);
    expect(site.requestsFor(WORKER_PATH)).toHaveLength(1);
    // The failed Worker never fetched anything: one manifest and one index request in all.
    expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
    expect(site.requestsFor(fixture.indexPath)).toHaveLength(1);
    await expect.poll(() => page.workers().length).toBe(0);
  });
}
