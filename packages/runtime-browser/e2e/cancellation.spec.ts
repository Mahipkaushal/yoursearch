/**
 * Cancellation in real browsers, in both execution modes (planning review sections 6.1,
 * 6.2, 6.5): a caller abort rejects at once while the chunk it waits for is still held
 * (T-L5); latest-wins supersedes everything but the newest search (T-L1); and `destroy()`
 * during a load that stalls mid-body (T-X1, T-WL1) leaves `loading` untouched by any
 * timeout, then aborts the transfer (the server sees the connection closed), terminates the
 * Worker, rejects waiting calls with `ABORTED`, and notifies nobody.
 */
import { expect, fixture, MODES, test } from './fixtures.ts';

/** How long a stalled load is observed for a timeout that must not exist (T-WL1). */
const STALL_WINDOW_MS = 2_000;

const ABORTED = { ok: false, error: { kind: 'client', code: 'ABORTED' } };

for (const mode of MODES) {
  test.describe(`cancellation (${mode.name})`, () => {
    test('T-L5: aborting an in-flight search rejects it at once', async ({ harness, site }) => {
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      for (const path of fixture.chunkPaths) site.fault(path, { hold: true, times: 1 });

      const op = await harness.start(id, 'search', { q: 'search' }, true);
      await expect
        .poll(() => fixture.chunkPaths.some((p) => site.requestsFor(p).length > 0))
        .toBe(true);
      expect(await harness.isSettled(op)).toBe(false);
      await harness.abort(op);
      expect(await harness.settled(op)).toMatchObject(ABORTED);
      // The rejection did not wait for the held chunk.
      const held = fixture.chunkPaths.flatMap((p) => site.requestsFor(p));
      expect(held.some((r) => r.outcome === 'pending')).toBe(true);

      for (const path of fixture.chunkPaths) site.release(path);
      expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject({
        ok: true,
        value: { buildId: fixture.manifest.buildId },
      });
      expect(await harness.status(id)).toBe('ready');
    });

    test('T-L1: searches issued while the engine is busy: only the newest resolves', async ({
      harness,
      site,
    }) => {
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      for (const path of fixture.chunkPaths) site.fault(path, { hold: true, times: 1 });

      const inFlight = await harness.start(id, 'search', { q: 'search' });
      await expect
        .poll(() => fixture.chunkPaths.some((p) => site.requestsFor(p).length > 0))
        .toBe(true);
      const queued: number[] = [];
      for (const q of ['install', 'configuration', 'tide', 'pixel', 'notes']) {
        queued.push(await harness.start(id, 'search', { q }));
      }
      const newest = queued.pop() ?? -1;
      // Superseded requests settle without waiting for the held chunk.
      for (const op of [inFlight, ...queued]) {
        expect(await harness.settled(op)).toMatchObject(ABORTED);
      }
      expect(await harness.isSettled(newest)).toBe(false);

      for (const path of fixture.chunkPaths) site.release(path);
      expect(await harness.settled(newest)).toMatchObject({
        ok: true,
        value: { buildId: fixture.manifest.buildId },
      });
    });

    test('T-X1, T-WL1: destroy() during a stalled load aborts it cleanly', async ({
      harness,
      page,
      site,
    }) => {
      site.fault(fixture.indexPath, { stallAfterBytes: 1024 });
      const id = await harness.create(mode.spec);
      await harness.beginPreload(id);
      await expect.poll(() => site.requestsFor(fixture.indexPath).length).toBe(1);
      const waiting = await harness.start(id, 'search', { q: 'search' });

      // T-WL1: no startup or load timeout fires while the body stalls.
      await page.waitForTimeout(STALL_WINDOW_MS);
      expect(await harness.status(id)).toBe('loading');
      expect(await harness.isSettled(waiting)).toBe(false);
      expect(page.workers()).toHaveLength(mode.name === 'worker' ? 1 : 0);
      const [stalled] = site.requestsFor(fixture.indexPath);
      expect(stalled?.outcome).toBe('pending');

      await harness.destroy(id);
      expect(await harness.settled(waiting)).toMatchObject(ABORTED);
      await expect
        .poll(() => site.requestsFor(fixture.indexPath)[0]?.outcome)
        .toBe('closed-by-client');
      await expect.poll(() => page.workers().length).toBe(0);
      expect(await harness.status(id)).toBe('loading');
      expect(await harness.notifiedAfterDestroy(id)).toBe(0);
      expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject(ABORTED);
    });
  });
}
