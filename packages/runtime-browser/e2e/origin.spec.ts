/**
 * The origin rule in real browsers (planning review section 9.2; TD-28 M3-D3), in both
 * execution modes. Every response must come from the configured manifest URL's origin,
 * also after redirects, and artifacts resolve against the manifest's final URL:
 *
 * - T-O3: a same-origin redirect of the manifest to another directory loads the artifacts
 *   from that directory.
 * - T-O4: a manifest redirected to another origin is refused with a non-retryable
 *   `INDEX_FETCH_FAILED` when that origin allows CORS (the runtime's own check). Without
 *   CORS the browser blocks the redirect first; the runtime then sees a network failure,
 *   which section 7.1 classifies as retryable.
 * - T-O5: an artifact redirected to another origin is refused in the same way.
 * - T-O6: a manifest on another origin that allows CORS loads, and every request goes there.
 */
import { FaultServer } from './server.ts';
import {
  artifactPath,
  contentType,
  expect,
  fixture,
  MANIFEST_PATH,
  MODES,
  siteFiles,
  test,
  type HarnessPage,
} from './fixtures.ts';

const artifacts = (): string[] => [fixture.indexPath, ...fixture.chunkPaths];
const ready = (mode: string) => ({ status: 'ready', execution: mode, integrity: 'verified' });
const searchOk = { ok: true, value: { buildId: fixture.manifest.buildId } };

async function expectError(
  harness: HarnessPage,
  id: number,
  code: string,
  retryable: boolean,
): Promise<{ message: string }> {
  await harness.preload(id);
  const state = (await harness.state(id)) as { status: string; error: { message: string } };
  expect(state).toMatchObject({ status: 'error', error: { code, retryable } });
  return state.error;
}

for (const mode of MODES) {
  test.describe(`origin (${mode.name})`, () => {
    test('T-O3: a same-origin manifest redirect resolves artifacts against the final URL', async ({
      harness,
      site,
    }) => {
      for (const [name, body] of fixture.files) {
        site.put(`/moved/${name}`, { body, contentType: contentType(name) });
      }
      site.fault(MANIFEST_PATH, { status: 302, headers: { location: '/moved/manifest.json' } });
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      expect(await harness.state(id)).toEqual(ready(mode.name));
      expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject(searchOk);
      expect(await harness.run(id, 'suggest', { q: 'conf' })).toMatchObject(searchOk);

      const moved = (path: string): string => path.replace('/search/', '/moved/');
      expect(site.requestsFor(moved(MANIFEST_PATH))).toHaveLength(1);
      expect(site.requestsFor(moved(fixture.indexPath))).toHaveLength(1);
      expect(fixture.chunkPaths.some((p) => site.requestsFor(moved(p)).length > 0)).toBe(true);
      for (const path of artifacts()) expect(site.requestsFor(path), path).toHaveLength(0);
    });

    test('T-O4: a manifest redirected to a CORS-enabled origin is refused, not retryable', async ({
      harness,
      page,
      remote,
      site,
    }) => {
      site.fault(MANIFEST_PATH, {
        status: 302,
        headers: { location: `${remote.origin}${MANIFEST_PATH}` },
      });
      const id = await harness.create(mode.spec);
      const error = await expectError(harness, id, 'INDEX_FETCH_FAILED', false);
      expect(error.message).toContain(remote.origin);
      // The response was readable (CORS allowed it): the runtime's origin check refused it.
      expect(remote.requestsFor(MANIFEST_PATH)).toHaveLength(1);
      for (const path of artifacts()) {
        expect(site.requestsFor(path), path).toHaveLength(0);
        expect(remote.requestsFor(path), path).toHaveLength(0);
      }
      await expect.poll(() => page.workers().length).toBe(0);
      // Not retryable: preload() starts nothing.
      await harness.preload(id);
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
    });

    test('T-O4: without CORS the browser blocks the redirect (a retryable network failure)', async ({
      harness,
      site,
    }) => {
      const other = await FaultServer.start(siteFiles());
      try {
        site.fault(MANIFEST_PATH, {
          status: 302,
          headers: { location: `${other.origin}${MANIFEST_PATH}` },
        });
        const id = await harness.create(mode.spec);
        await expectError(harness, id, 'INDEX_FETCH_FAILED', true);
        for (const path of artifacts()) {
          expect(site.requestsFor(path), path).toHaveLength(0);
          expect(other.requestsFor(path), path).toHaveLength(0);
        }
      } finally {
        await other.close();
      }
    });

    test('T-O5: an index redirected to a CORS-enabled origin is refused, not retryable', async ({
      harness,
      page,
      remote,
      site,
    }) => {
      site.fault(fixture.indexPath, {
        status: 302,
        headers: { location: `${remote.origin}${fixture.indexPath}` },
      });
      const id = await harness.create(mode.spec);
      const error = await expectError(harness, id, 'INDEX_FETCH_FAILED', false);
      expect(error.message).toContain(remote.origin);
      expect(remote.requestsFor(fixture.indexPath)).toHaveLength(1);
      // No main-thread repeat in the Worker mode: a coded error is final (T-W9).
      expect(site.requestsFor(fixture.indexPath)).toHaveLength(1);
      await expect.poll(() => page.workers().length).toBe(0);
    });

    test('T-O5: a chunk redirected to a CORS-enabled origin rejects the request, not retryable', async ({
      harness,
      remote,
      site,
    }) => {
      for (const path of fixture.chunkPaths) {
        site.fault(path, { status: 302, headers: { location: `${remote.origin}${path}` } });
      }
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      const outcome = await harness.run(id, 'search', { q: 'search' });
      expect(outcome).toMatchObject({
        ok: false,
        error: { kind: 'client', code: 'INDEX_FETCH_FAILED', retryable: false },
      });
      expect(remote.requests.some((r) => fixture.chunkPaths.includes(r.path))).toBe(true);
    });

    test('T-O6: a cross-origin manifest with CORS loads; every request goes to that origin', async ({
      harness,
      remote,
      site,
    }) => {
      const id = await harness.create({ ...mode.spec, manifestUrl: remote.origin + MANIFEST_PATH });
      await harness.preload(id);
      expect(await harness.state(id)).toEqual(ready(mode.name));
      expect(await harness.run(id, 'search', { q: 'search' })).toMatchObject(searchOk);
      expect(await harness.run(id, 'suggest', { q: 'conf' })).toMatchObject(searchOk);

      expect(remote.requestsFor(MANIFEST_PATH)).toHaveLength(1);
      expect(remote.requestsFor(fixture.indexPath)).toHaveLength(1);
      expect(remote.requests.some((r) => fixture.chunkPaths.includes(r.path))).toBe(true);
      for (const r of remote.requests) expect(r.path.startsWith('/search/'), r.path).toBe(true);
      expect(site.requests.filter((r) => r.path.startsWith(artifactPath('')))).toEqual([]);
    });
  });
}
