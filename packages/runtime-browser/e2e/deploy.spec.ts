/**
 * Deploys while a page is open, in real browsers and both execution modes (planning review
 * sections 9.6 and 9.12). Build N is the fixture the site starts with; build N+1 is the same
 * content built again with another chunk size, so it has another `buildId` and none of N's
 * index or chunk files (e2e/global-setup.ts). File names carry content hashes, so both builds
 * can live in /search/ at once.
 *
 * - T-D1: the new manifest is live before its index is uploaded: 404, then the retry after
 *   the upload reaches `ready` on N+1.
 * - T-D2: a stale cache in front of the site (simulated: the old manifest served once) points
 *   at N's deleted files: 404, then the retry fetches the manifest again and gets N+1.
 * - T-D3, T-G5: `ready` on N, then N+1 replaces N. The first search that needs an uncached
 *   chunk of N gets 404, which invalidates the generation; new calls reject with the same
 *   error without any request; `preload()` loads N+1; no response with N's `buildId` follows.
 * - T-D4: `ready` on N, then N+1 is deployed and N's files are kept: the client keeps serving
 *   N, with N's `buildId`, and does not fetch the new manifest.
 */
import {
  artifactBytes,
  deploy,
  expect,
  fixture,
  MANIFEST_PATH,
  MODES,
  nextFixture,
  removeArtifacts,
  test,
  type Outcome,
} from './fixtures.ts';
import { comparable, expected, type Request } from './reference.ts';

const N = fixture.manifest.buildId;
const N1 = nextFixture.manifest.buildId;

/** Searches whose results together live in every chunk of build N. */
const SEARCHES = ['search', 'install', 'configuration', 'cafe', 'tide', 'notes', 'garden'];
const REQUESTS: readonly Request[] = [
  ...SEARCHES.map((q): Request => ({ kind: 'search', request: { q } })),
  { kind: 'suggest', request: { q: 'conf' } },
];

const buildIdOf = (outcome: Outcome): string | undefined =>
  outcome.ok ? (outcome.value as { buildId?: string }).buildId : undefined;

test('the two builds differ in buildId and in every index and chunk file', () => {
  expect(N1).not.toBe(N);
  const next = new Set([nextFixture.indexPath, ...nextFixture.chunkPaths]);
  for (const path of [fixture.indexPath, ...fixture.chunkPaths]) expect(next.has(path)).toBe(false);
});

for (const mode of MODES) {
  test.describe(`deploys (${mode.name})`, () => {
    test('T-D1: a new manifest before its index is uploaded: 404, then ready on N+1', async ({
      harness,
      site,
    }) => {
      deploy(site, nextFixture);
      site.remove(nextFixture.indexPath);
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      const state = (await harness.state(id)) as { error: { message: string } };
      expect(state).toMatchObject({
        status: 'error',
        error: { code: 'INDEX_FETCH_FAILED', retryable: true },
      });
      expect(state.error.message).toContain(nextFixture.indexPath.slice('/search/'.length));

      deploy(site, nextFixture);
      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: mode.name });
      expect(buildIdOf(await harness.run(id, 'search', { q: 'search' }))).toBe(N1);
    });

    test('T-D2: a stale manifest pointing at deleted files: 404, then the retry gets N+1', async ({
      harness,
      site,
    }) => {
      deploy(site, nextFixture);
      removeArtifacts(site, fixture);
      // A cache in front of the site still has N's manifest, once.
      site.fault(MANIFEST_PATH, { body: artifactBytes(fixture, MANIFEST_PATH), times: 1 });
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({
        status: 'error',
        error: { code: 'INDEX_FETCH_FAILED', retryable: true },
      });
      expect(site.requestsFor(fixture.indexPath)).toHaveLength(1);

      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: mode.name });
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(2);
      expect(site.requestsFor(nextFixture.indexPath)).toHaveLength(1);
      expect(buildIdOf(await harness.run(id, 'search', { q: 'search' }))).toBe(N1);
    });

    test('T-D3, T-G5: N+1 replaces N: the chunk 404 invalidates N, the retry serves only N+1', async ({
      harness,
      site,
    }) => {
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      expect(buildIdOf(await harness.run(id, 'suggest', { q: 'conf' }))).toBe(N);

      deploy(site, nextFixture);
      removeArtifacts(site, fixture);
      const lost = await harness.run(id, 'search', { q: 'cafe' });
      expect(lost).toMatchObject({
        ok: false,
        error: { kind: 'client', code: 'INDEX_FETCH_FAILED', retryable: true },
      });
      if (lost.ok) throw new Error('unreachable');
      expect(await harness.state(id)).toEqual({
        status: 'error',
        error: { code: 'INDEX_FETCH_FAILED', message: lost.error.message, retryable: true },
      });

      // T-G5: new calls reject with the same error, without a request.
      const before = site.requests.length;
      const sameError = { ok: false, error: lost.error };
      expect(await harness.run(id, 'search', { q: 'search' })).toEqual(sameError);
      expect(await harness.run(id, 'suggest', { q: 'conf' })).toEqual(sameError);
      expect(site.requests).toHaveLength(before);

      await harness.preload(id);
      expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: mode.name });
      const after: Outcome[] = [];
      for (const r of REQUESTS) after.push(await harness.run(id, r.kind, r.request));
      expect(after.map(buildIdOf)).toEqual(REQUESTS.map(() => N1));
      expect(after.map(comparable)).toEqual(await expected(REQUESTS, nextFixture));
    });

    test("T-D4: N+1 deployed, N's files kept: the client keeps serving N", async ({
      harness,
      site,
    }) => {
      const id = await harness.create(mode.spec);
      await harness.preload(id);
      deploy(site, nextFixture);

      const outcomes: Outcome[] = [];
      for (const r of REQUESTS) outcomes.push(await harness.run(id, r.kind, r.request));
      expect(outcomes.map(buildIdOf)).toEqual(REQUESTS.map(() => N));
      expect(outcomes.map(comparable)).toEqual(await expected(REQUESTS));
      // Every chunk of N was needed, and nothing of N+1 was fetched.
      for (const path of fixture.chunkPaths) expect(site.requestsFor(path), path).toHaveLength(1);
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
      for (const path of [nextFixture.indexPath, ...nextFixture.chunkPaths]) {
        expect(site.requestsFor(path), path).toHaveLength(0);
      }
      expect(await harness.state(id)).toMatchObject({ status: 'ready' });
    });
  });
}
