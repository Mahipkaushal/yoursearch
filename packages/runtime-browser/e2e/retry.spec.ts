/**
 * Retry in real browsers (planning review section 7.3), in both execution modes: a network
 * failure, then `preload()` (T-R1); no requests of its own after a failure (T-R7); and an
 * index that failed its hash check is refetched with `cache: 'reload'` (T-I4), so a
 * corrupt response the browser cached as `immutable` cannot fail the retry again.
 */
import { expect, fixture, MANIFEST_PATH, MODES, test } from './fixtures.ts';

/** The window in which a failed client must stay silent (T-R7). */
const QUIET_WINDOW_MS = 1_500;

for (const mode of MODES) {
  test.describe(`retry (${mode.name})`, () => {
    test('T-R1, T-R7: a network failure, silence, then preload() reaches ready', async ({
      harness,
      page,
      site,
    }) => {
      site.fault(MANIFEST_PATH, { status: 503, times: 1 });
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({
        status: 'error',
        error: { code: 'INDEX_FETCH_FAILED', retryable: true },
      });
      const before = site.requests.length;
      await page.waitForTimeout(QUIET_WINDOW_MS);
      expect(site.requests).toHaveLength(before);

      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: mode.name });
      expect(await harness.statuses(id)).toEqual(['loading', 'error', 'loading', 'ready']);
      expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject({
        ok: true,
        value: { buildId: fixture.manifest.buildId },
      });
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(2);
    });

    test('T-I4: a corrupt index cached as immutable is refetched on retry', async ({
      browserName,
      harness,
      page,
      site,
    }) => {
      const name = fixture.indexPath.slice('/search/'.length);
      const good = fixture.files.get(name);
      if (good === undefined) throw new Error('no index file');
      const bad = Uint8Array.from(good);
      bad[bad.indexOf(0x61)] = 0x62;
      site.fault(fixture.indexPath, {
        body: bad,
        headers: { 'cache-control': 'public, max-age=31536000, immutable' },
        times: 1,
      });
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({
        status: 'error',
        error: { code: 'INDEX_INTEGRITY_FAILED', retryable: true },
      });
      // Control: the browser cached the corrupt copy, so an ordinary fetch gets it back without
      // reaching the server; only `cache: 'reload'` gets past it. Playwright's WebKit build
      // for Windows does not reuse the response (observed with WebKit 27.2), so there the test
      // cannot show the bypass and records that instead of passing silently.
      await page.evaluate(async (path) => {
        await (await fetch(path)).arrayBuffer();
      }, fixture.indexPath);
      const servedFromCache = site.requestsFor(fixture.indexPath).length === 1;
      if (browserName !== 'webkit') expect(servedFromCache).toBe(true);
      if (!servedFromCache) {
        test.info().annotations.push({
          type: 'limitation',
          description: `${browserName} did not reuse the cached immutable response: this run does not prove the retry bypasses the HTTP cache`,
        });
      }
      const before = site.requestsFor(fixture.indexPath).length;

      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: mode.name });
      // The retry reached the server instead of the cached corrupt copy.
      expect(site.requestsFor(fixture.indexPath)).toHaveLength(before + 1);
    });
  });
}
