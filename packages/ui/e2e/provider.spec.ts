/**
 * SearchProvider in real browsers (M4 planning review section 11.3, R-10) and the
 * useSearchState selector bail-out. R-10 also runs in the React 18.3 lane (R-15, tag
 * `@react-18`).
 *
 * R-10: in StrictMode, effects set up, clean up, and set up again. The provider connects
 * once its client exists, and its connect search runs in a microtask (review section 5.12),
 * so one search is expected for the initial query. Two, with the first cancelled by the
 * controller itself (`ABORTED`), would be React's effect timing in that lane: recorded as an
 * annotation, not a failure.
 */
import { expect, MANIFEST_PATH, test, type LogEntry } from './fixtures.ts';

const of = <T extends LogEntry['type']>(log: readonly LogEntry[], type: T) =>
  log.filter((entry): entry is LogEntry & { readonly type: T } => entry.type === type);

for (const strict of [true, false]) {
  test(
    `R-10: ${strict ? 'StrictMode' : 'no StrictMode'}: one effective client, one search, no leaked Worker`,
    { tag: '@react-18' },
    async ({ app, page, site }) => {
      await app.mount({ scenario: 'search', strict, query: 'worker' });
      await expect(app.state).toHaveAttribute('data-status', 'ready');
      await expect(app.state).not.toHaveAttribute('data-count', '0');

      const log = await app.log();
      const factories = of(log, 'factory').map((e) => e.client);
      // StrictMode creates a client, destroys it, and creates the effective one.
      expect(factories).toEqual(strict ? [1, 2] : [1]);
      const effective = factories.at(-1);
      expect(await app.live()).toEqual([effective]);
      expect(of(log, 'destroy').map((e) => e.client)).toEqual(strict ? [1] : []);

      const searches = of(log, 'search');
      expect(searches.every((e) => e.client === effective && e.q === 'worker')).toBe(true);
      test.info().annotations.push({
        type: 'initial-key searches',
        description: `${String(searches.length)} (React ${await app.reactVersion()})`,
      });
      expect(searches.length).toBeGreaterThanOrEqual(1);
      expect(searches.length).toBeLessThanOrEqual(2);
      const settled = of(log, 'settled');
      if (searches.length === 2) expect(settled[0]?.outcome).toBe('ABORTED');
      expect(settled.at(-1)?.outcome).toBe('ok');

      // Only the effective client ever loaded: one manifest request, one Worker.
      expect(site.requestsFor(MANIFEST_PATH)).toHaveLength(1);
      await expect.poll(() => page.workers().length).toBe(1);
      expect(app.problems).toEqual([]);
    },
  );
}

test('useSearchState re-renders only when the selected value changes', async ({ app }) => {
  await app.mount({ scenario: 'state', strict: false });
  const renders = async (name: string): Promise<unknown[]> =>
    (await app.log()).flatMap((e) => (e.type === 'probe' && e.name === name ? [e.value] : []));
  expect(await renders('boolean')).toEqual([false]);
  expect(await renders('object')).toEqual([false]);

  for (const query of ['a', 'ab', 'abc']) await app.setQuery(query);
  // The selected values stay false: no re-render, although the state changed three times.
  expect(await renders('boolean')).toEqual([false]);
  expect(await renders('object')).toEqual([false]);

  await app.setQuery('abcd');
  await expect.poll(() => renders('boolean')).toEqual([false, true]);
  await expect.poll(() => renders('object')).toEqual([false, true]);
  expect(app.problems).toEqual([]);
});

test('SearchProvider calls the callback of the latest render', async ({ app }) => {
  await app.mount({ scenario: 'state', strict: false });
  const calls = async (): Promise<unknown[]> =>
    (await app.log()).flatMap((e) =>
      e.type === 'probe' && e.name === 'onQueryChange' ? [e.value] : [],
    );
  await app.setQuery('a');
  await app.rerender(2);
  await app.setQuery('ab');
  expect(await calls()).toEqual(['0:a', '2:ab']);
  expect(app.problems).toEqual([]);
});
