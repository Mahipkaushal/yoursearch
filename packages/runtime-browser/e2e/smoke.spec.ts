/**
 * The S8 smoke test (planning review step S8): T-W1 and T-M1 in every browser. The default
 * client runs the built standalone Worker; both execution modes reach `ready` on the
 * CLI-built fixture, and every response carries the manifest's `buildId`.
 */
import { expect, fixture, MANIFEST_PATH, MODES, test } from './fixtures.ts';

test('T-W1: the default client runs the search in the built Worker', async ({ harness, page }) => {
  const id = await harness.create({ manifestUrl: MANIFEST_PATH });
  await harness.preload(id);
  expect(await harness.state(id)).toEqual({
    status: 'ready',
    execution: 'worker',
    integrity: 'verified',
  });
  expect(page.workers()).toHaveLength(1);
  expect(await harness.statuses(id)).toEqual(['loading', 'ready']);
});

for (const mode of MODES) {
  test(`T-M1 (${mode.name}): every response carries the manifest's buildId`, async ({
    harness,
    site,
  }) => {
    const id = await harness.create(mode.spec);
    const search = await harness.run(id, 'search', { q: 'search' });
    const suggest = await harness.run(id, 'suggest', { q: 'conf' });
    expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: mode.name });
    for (const outcome of [search, suggest]) {
      if (!outcome.ok) throw new Error(`request failed: ${JSON.stringify(outcome.error)}`);
      expect(outcome.value).toMatchObject({ buildId: fixture.manifest.buildId });
    }
    expect(search).toMatchObject({
      value: { results: expect.arrayContaining([expect.anything()]) },
    });
    expect(suggest).toMatchObject({
      value: { suggestions: expect.arrayContaining([expect.anything()]) },
    });
    // Only the page, the runtime, and declared artifacts were requested, all same-origin.
    const declared = new Set([MANIFEST_PATH, fixture.indexPath, ...fixture.chunkPaths]);
    for (const { path } of site.requests) {
      expect(
        path === '/' ||
          path.startsWith('/e2e/') ||
          path.startsWith('/runtime/') ||
          declared.has(path),
        path,
      ).toBe(true);
    }
  });
}
