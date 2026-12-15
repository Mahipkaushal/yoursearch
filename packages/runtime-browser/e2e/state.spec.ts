/**
 * Client state and preload strategies in real browsers, in both execution modes:
 *
 * - T-C1: the exact sequence of states `subscribe` receives across a load, a generation
 *   loss (`ready -> error`), a retry, and `destroy()`: no initial notification, loading
 *   progress that only grows up to the declared index size, and nothing after `destroy()`.
 *   (The Worker-failure path to `error` is T-WL2 in lifecycle.spec.ts.)
 * - T-C3: `preload: 'none'` makes no request until the first call; `'eager'` and `'idle'`
 *   load without one. `'idle'` uses `requestIdleCallback` where it exists and `setTimeout`
 *   where it does not (WebKit); the fallback is also forced in every engine.
 */
import {
  artifactBytes,
  expect,
  fixture,
  MANIFEST_PATH,
  MODES,
  test,
  type HarnessPage,
} from './fixtures.ts';
import type { FaultServer } from './server.ts';

/** The window in which `preload: 'none'` must stay silent. */
const QUIET_WINDOW_MS = 1_500;

type State =
  | { status: 'idle' }
  | { status: 'loading'; loadedBytes: number; totalBytes: number | null }
  | { status: 'ready'; execution: string; integrity: string; fallback?: string }
  | { status: 'error'; error: { code: string; message: string; retryable: boolean } };

const statesOf = (harness: HarnessPage, id: number): Promise<State[]> =>
  harness.page.evaluate((i) => window.harness.states(i), id) as Promise<State[]>;

/** Split a state list into runs of equal status. */
function runs(states: readonly State[]): State[][] {
  const out: State[][] = [];
  for (const state of states) {
    const last = out.at(-1);
    if (last?.[0]?.status === state.status) last.push(state);
    else out.push([state]);
  }
  return out;
}

function expectLoadingRun(run: readonly State[]): void {
  const total = artifactBytes(fixture, fixture.indexPath).byteLength;
  let previous = -1;
  for (const state of run) {
    if (state.status !== 'loading') throw new Error(`not a loading state: ${state.status}`);
    expect(state.totalBytes === null || state.totalBytes === total).toBe(true);
    expect(state.loadedBytes).toBeGreaterThanOrEqual(previous);
    expect(state.loadedBytes).toBeLessThanOrEqual(total);
    previous = state.loadedBytes;
  }
}

const artifactRequests = (site: FaultServer): number =>
  site.requests.filter((r) => r.path.startsWith('/search/')).length;

for (const mode of MODES) {
  test.describe(`client state (${mode.name})`, () => {
    test('T-C1: subscribe sees every transition, including ready -> error, exactly', async ({
      harness,
      site,
    }) => {
      const id = await harness.create(mode.spec);
      expect(await harness.state(id)).toEqual({ status: 'idle' });
      await harness.preload(id);

      // Generation loss: every chunk is gone (404), so the next hydrating search fails.
      for (const path of fixture.chunkPaths) site.fault(path, { status: 404 });
      const lost = await harness.run(id, 'search', { q: 'notes' });
      expect(lost).toMatchObject({ ok: false, error: { code: 'INDEX_FETCH_FAILED' } });
      site.clearFaults();
      await harness.preload(id);
      await harness.destroy(id);
      await harness.preload(id);

      const ready = { status: 'ready', execution: mode.name, integrity: 'verified' };
      const observed = runs(await statesOf(harness, id));
      expect(observed.map((r) => r[0]?.status)).toEqual([
        'loading',
        'ready',
        'error',
        'loading',
        'ready',
      ]);
      const [load1, ready1, error, load2, ready2] = observed;
      expectLoadingRun(load1 ?? []);
      expectLoadingRun(load2 ?? []);
      expect(ready1).toEqual([ready]);
      expect(ready2).toEqual([ready]);
      expect(error).toHaveLength(1);
      const [errorState] = error ?? [];
      expect(errorState).toMatchObject({
        status: 'error',
        error: { code: 'INDEX_FETCH_FAILED', retryable: true },
      });
      if (lost.ok || errorState?.status !== 'error') throw new Error('unreachable');
      // The state carries the same error the failing request received.
      expect(errorState.error.message).toBe(lost.error.message);
      expect(await harness.notifiedAfterDestroy(id)).toBe(0);
    });

    test("T-C3: preload 'none' makes no request until the first call", async ({
      harness,
      page,
      site,
    }) => {
      const id = await harness.create({ ...mode.spec, preload: 'none' });
      await page.waitForTimeout(QUIET_WINDOW_MS);
      expect(artifactRequests(site)).toBe(0);
      expect(await harness.state(id)).toEqual({ status: 'idle' });
      expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject({ ok: true });
      expect(await harness.statuses(id)).toEqual(['loading', 'ready']);
    });

    test("T-C3: preload 'eager' loads without a call", async ({ harness, site }) => {
      const id = await harness.create({ ...mode.spec, preload: 'eager' });
      await harness.waitForStatus(id, 'ready');
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
      expect(await harness.statuses(id)).toEqual(['loading', 'ready']);
    });

    test("T-C3: preload 'idle' loads without a call", async ({ browserName, harness, page }) => {
      const native = await page.evaluate(() => typeof window.requestIdleCallback === 'function');
      test.info().annotations.push({
        type: 'observed',
        description: `${browserName}: ${native ? 'requestIdleCallback' : 'setTimeout fallback'}`,
      });
      const id = await harness.create({ ...mode.spec, preload: 'idle' });
      await harness.waitForStatus(id, 'ready');
      expect(await harness.statuses(id)).toEqual(['loading', 'ready']);
    });

    test("T-C3: preload 'idle' falls back to setTimeout without requestIdleCallback", async ({
      harness,
      page,
      site,
    }) => {
      await page.addInitScript(() => {
        const scope = globalThis as { requestIdleCallback?: unknown; cancelIdleCallback?: unknown };
        delete scope.requestIdleCallback;
        delete scope.cancelIdleCallback;
      });
      await harness.reload();
      expect(await page.evaluate(() => 'requestIdleCallback' in window)).toBe(false);
      const id = await harness.create({ ...mode.spec, preload: 'idle' });
      await harness.waitForStatus(id, 'ready');
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
    });
  });
}
