/**
 * Size limits in real browsers (planning review section 9.3; TD-28 M3-D16), in both
 * execution modes:
 *
 * - T-S1: an index declared larger than `maxIndexRawBytes` fails with `INDEX_TOO_LARGE`
 *   before any artifact is requested.
 * - T-S4: with `Content-Encoding: gzip`, sizes and limits count decoded bytes: the index
 *   loads with `maxIndexRawBytes` set to exactly its declared (decoded) size.
 * - T-S5: `Content-Length` is never read. Without it (chunked transfer) everything loads.
 *   A wrong value is still HTTP/1.1 framing, so the browser delivers fewer bytes (or fails
 *   the body) and the decoded count against the declared size decides: a retryable client
 *   error, never `INDEX_TOO_LARGE`, never `ready`.
 */
import { gzipSync } from 'node:zlib';

import {
  artifactBytes,
  expect,
  fixture,
  MANIFEST_PATH,
  MODES,
  test,
  type HarnessPage,
} from './fixtures.ts';

const allFiles = (): string[] => [MANIFEST_PATH, fixture.indexPath, ...fixture.chunkPaths];
const indexBytes = (): number => artifactBytes(fixture, fixture.indexPath).byteLength;
const searchOk = { ok: true, value: { buildId: fixture.manifest.buildId } };

async function expectReady(harness: HarnessPage, id: number, mode: string): Promise<void> {
  await harness.preload(id);
  expect(await harness.state(id)).toEqual({
    status: 'ready',
    execution: mode,
    integrity: 'verified',
  });
  // Hydration fetches chunks through the same path.
  expect(await harness.run(id, 'search', { q: 'notes' })).toMatchObject(searchOk);
}

for (const mode of MODES) {
  test.describe(`size limits (${mode.name})`, () => {
    test('T-S1: an index declared above maxIndexRawBytes fails before any artifact request', async ({
      harness,
      page,
      site,
    }) => {
      const largestChunk = Math.max(
        ...fixture.chunkPaths.map((p) => artifactBytes(fixture, p).byteLength),
      );
      const limit = indexBytes() - 1;
      // Only the index is over the limit; every chunk is within it.
      expect(largestChunk).toBeLessThan(limit);
      const id = await harness.create({ ...mode.spec, maxIndexRawBytes: limit });
      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({
        status: 'error',
        error: { code: 'INDEX_TOO_LARGE', retryable: false },
      });
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
      for (const path of [fixture.indexPath, ...fixture.chunkPaths]) {
        expect(site.requestsFor(path), path).toHaveLength(0);
      }
      await expect.poll(() => page.workers().length).toBe(0);
    });

    test('T-S4: with gzip transfer encoding, limits count decoded bytes', async ({
      harness,
      site,
    }) => {
      for (const path of allFiles()) {
        const raw = artifactBytes(fixture, path);
        const gzipped = gzipSync(raw, { level: 9 });
        expect(gzipped.byteLength).toBeLessThan(raw.byteLength);
        site.fault(path, { body: gzipped, headers: { 'content-encoding': 'gzip' } });
      }
      const id = await harness.create({ ...mode.spec, maxIndexRawBytes: indexBytes() });
      await expectReady(harness, id, mode.name);
      const [indexRequest] = site.requestsFor(fixture.indexPath);
      expect(indexRequest?.headers['accept-encoding']).toContain('gzip');
    });

    test('T-S5: without Content-Length (chunked transfer) every file loads', async ({
      harness,
      site,
    }) => {
      for (const path of allFiles()) site.fault(path, { contentLength: 'none' });
      const id = await harness.create(mode.spec);
      await expectReady(harness, id, mode.name);
    });

    for (const [name, delta] of [
      ['too large', 100],
      ['too small', -100],
    ] as const) {
      test(`T-S5: Content-Length ${name}: the decoded count decides`, async ({
        harness,
        page,
        site,
      }) => {
        site.fault(fixture.indexPath, { contentLength: indexBytes() + delta });
        const id = await harness.create(mode.spec);
        await harness.preload(id);
        const state = (await harness.state(id)) as {
          status: string;
          error: { code: string; retryable: boolean };
        };
        expect(state.status).toBe('error');
        expect(['INDEX_FETCH_FAILED', 'INDEX_INTEGRITY_FAILED']).toContain(state.error.code);
        expect(state.error.retryable).toBe(true);
        test.info().annotations.push({
          type: 'observed',
          description: `Content-Length ${name}: ${state.error.code}`,
        });
        await expect.poll(() => page.workers().length).toBe(0);
      });
    }
  });
}
