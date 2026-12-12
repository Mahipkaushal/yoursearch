/**
 * Integrity without `crypto.subtle` (T-I3; TD-28 M3-D4), in both execution modes. Browsers
 * expose `crypto.subtle` only in secure contexts, and 127.0.0.1 is one, so the page is
 * opened through a host name that Chromium maps to 127.0.0.1 (`--host-resolver-rules`):
 * plain http on a name that is not localhost is an insecure context. The client then reports
 * `integrity: 'unavailable'` and still enforces every artifact's exact length.
 *
 * Chromium only, as the planning review specifies (section 9.4 and "Honest coverage
 * limits"): the host-resolver switch is Chromium's.
 */
import {
  artifactBytes,
  expect,
  fixture,
  HarnessPage,
  MANIFEST_PATH,
  MODES,
  test,
} from './fixtures.ts';
import type { FaultServer } from './server.ts';

const HOST = 'yoursearch-insecure.test';

test.use({ launchOptions: { args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`] } });
test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'the insecure-context path is covered in Chromium only (planning review section 9.4)',
);

async function openInsecure(page: HarnessPage['page'], site: FaultServer): Promise<HarnessPage> {
  const { port } = new URL(site.origin);
  await page.goto(`http://${HOST}:${port}/`);
  await page.waitForFunction(() => 'harness' in window);
  expect(await page.evaluate(() => [window.isSecureContext, typeof crypto.subtle])).toEqual([
    false,
    'undefined',
  ]);
  return new HarnessPage(page);
}

for (const mode of MODES) {
  test.describe(`insecure context (${mode.name})`, () => {
    test('T-I3: without crypto.subtle the client loads with integrity unavailable', async ({
      page,
      site,
    }) => {
      const harness = await openInsecure(page, site);
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      expect(await harness.state(id)).toEqual({
        status: 'ready',
        execution: mode.name,
        integrity: 'unavailable',
      });
      expect(await harness.run(id, 'search', { q: 'notes' })).toMatchObject({
        ok: true,
        value: { buildId: fixture.manifest.buildId },
      });
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
    });

    for (const [name, delta] of [
      ['longer', 1],
      ['shorter', -1],
    ] as const) {
      test(`T-I3: without crypto.subtle an index ${name} than declared still fails`, async ({
        page,
        site,
      }) => {
        const harness = await openInsecure(page, site);
        const good = artifactBytes(fixture, fixture.indexPath);
        const body =
          delta > 0 ? Uint8Array.from([...good, 0x20]) : good.subarray(0, good.byteLength - 1);
        site.fault(fixture.indexPath, { body });
        const id = await harness.create(mode.spec);
        await harness.preload(id);
        expect(await harness.state(id)).toMatchObject({
          status: 'error',
          error: { code: 'INDEX_INTEGRITY_FAILED', retryable: true },
        });
      });
    }
  });
}
