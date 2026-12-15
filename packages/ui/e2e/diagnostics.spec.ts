/**
 * Non-gating diagnostics (M4 planning review sections 12.4 and 12.5, step S11): the largest
 * list the UI renders, 550 options (offset 500 plus limit 50), with highlights, in
 * Chromium. Timings are recorded as test annotations and printed, never compared with a
 * threshold: they come from a development machine, not a reference profile (M5). The test
 * asserts behaviour only: 550 options, no further "load more", and arrow keys still work.
 *
 * Its index (560 documents about "diagnostic") is put on this test's own server at
 * /search-large/, so the other suites keep their small index.
 */
import { buildArtifacts, doc } from '../test/site.ts';
import { expect, test } from './fixtures.ts';

const LARGE = '/search-large/';
const PAGE_SIZE = 50;
const MAX_OPTIONS = 550;

test('550 options: load-more timings and option renders (diagnostic)', async ({
  app,
  site,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'a diagnostic in one engine (plan section 12.5)');
  test.slow();
  const artifacts = buildArtifacts(
    Array.from({ length: 560 }, (_, i) =>
      doc(
        `d${String(i)}`,
        `diagnostic list entry ${String(i)} with a diagnostic snippet about rendering`,
        { title: `Diagnostic result ${String(i)}`, type: 'doc', tags: ['alpha'] },
      ),
    ),
    { filters: ['type', 'tags'] },
  );
  const json = (text: string) => ({
    body: new TextEncoder().encode(text),
    contentType: 'application/json',
  });
  site.put(`${LARGE}manifest.json`, json(artifacts.manifestText));
  for (const [name, text] of artifacts.files) site.put(`${LARGE}${name}`, json(text));

  await app.mount({
    scenario: 'inline',
    strict: false,
    countRows: true,
    manifest: `${LARGE}manifest.json`,
    pageSize: PAGE_SIZE,
  });
  const input = app.input();
  await input.click();
  await input.fill('diagnostic');
  await app.searched('diagnostic');
  await expect(app.options()).toHaveCount(PAGE_SIZE);

  /** Click "load more" in the page; resolve after the new rows are painted. */
  const loadMore = (expected: number): Promise<number> =>
    app.page.evaluate(async (count) => {
      const more = document.querySelector<HTMLButtonElement>('.ys-more');
      if (more === null) throw new Error('no load-more button');
      const start = performance.now();
      more.click();
      await new Promise<void>((done) => {
        const check = (): void => {
          if (document.querySelectorAll('[role="option"]').length >= count) done();
          else requestAnimationFrame(check);
        };
        check();
      });
      // The frame after the rows exist: they have been laid out and painted.
      await new Promise((done) => requestAnimationFrame(done));
      return performance.now() - start;
    }, expected);

  const pages: Array<{ options: number; ms: number; rowsRendered: number }> = [];
  for (let options = PAGE_SIZE * 2; options <= MAX_OPTIONS; options += PAGE_SIZE) {
    const before = (await app.entries('row')).length;
    const ms = await loadMore(options);
    await expect(app.options()).toHaveCount(options);
    const rowsRendered = (await app.entries('row')).length - before;
    pages.push({ options, ms: Math.round(ms), rowsRendered });
  }
  // The controller never requests past offset 500.
  await expect(app.page.locator('.ys-more')).toHaveCount(0);

  // Arrow keys at 550 options: the active option moves; rows rendered per press.
  await input.focus();
  const arrows: number[] = [];
  for (const active of [0, 1, 2]) {
    const before = (await app.entries('row')).length;
    await input.press('ArrowDown');
    await expect(app.options().nth(active)).toHaveAttribute('aria-selected', 'true');
    arrows.push((await app.entries('row')).length - before);
  }

  const record = { pages, arrowDownRowsRendered: arrows };
  test.info().annotations.push({ type: 'diagnostic', description: JSON.stringify(record) });
  console.log(`550-option diagnostic: ${JSON.stringify(record)}`);
  expect(app.problems).toEqual([]);
});
