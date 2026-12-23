/**
 * SearchBox and SearchResults inline (M4 planning review section 11.3): R-1 (typing,
 * aria-activedescendant, Enter, the default navigation; also in the React 18.3 lane), R-3
 * (focus stays in the input; the active option is visible), R-7 (status region content),
 * R-13 (re-render budget), and R-17 (pointer selection, no middle click; no interactive
 * descendants, also by axe's nested-interactive rule). Option names and descriptions (manual
 * check M-3, also in the React 18.3 lane): the title names an option, the rest describes it.
 * F-14 (keyboard access to the panel's buttons inline): Tab goes from the input through Clear
 * search to Load more or Try again with the results open; leaving the search collapses them.
 *
 * The test index has 50 documents about "worker" and 10 about "endpoint"; the page size is 10.
 */
import { AxeBuilder } from '@axe-core/playwright';

import { expect, INDEX_PATH, releaseWhenHeld, test, WORKER_TOTAL } from './fixtures.ts';

test.describe('R-1 inline search', { tag: '@react-18' }, () => {
  test('typing shows results; arrows move aria-activedescendant; Enter selects', async ({
    app,
  }) => {
    await app.mount({ scenario: 'inline', strict: false, select: 'log' });
    const input = app.input();
    await input.click();
    await input.pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    // Manual selection: no option is active until the user moves to one.
    expect(await input.getAttribute('aria-activedescendant')).toBeNull();

    const option = async (index: number): Promise<string> =>
      (await app.options().nth(index).getAttribute('id')) ?? '';
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', await option(0));
    await expect(app.options().nth(0)).toHaveAttribute('aria-selected', 'true');
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', await option(1));
    await expect(app.options().nth(0)).toHaveAttribute('aria-selected', 'false');
    await input.press('ArrowUp');
    await expect(input).toHaveAttribute('aria-activedescendant', await option(0));

    await input.press('Enter');
    await expect.poll(() => app.entries('select')).toHaveLength(1);
    const [selection] = await app.entries('select');
    expect(selection).toMatchObject({ index: 0, ctrlKey: false, metaKey: false });
    expect(selection?.href).toMatch(/^\/docs\/w\d+$/);
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('worker');
    expect(app.problems).toEqual([]);
  });

  test('without onSelect, Enter on an option follows its link', async ({ app, page }) => {
    await app.mount({ scenario: 'inline', strict: false });
    const input = app.input();
    await input.click();
    await input.pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    await input.press('ArrowDown');
    await input.press('Enter');
    await page.waitForURL(/\/docs\/w\d+$/);
  });
});

test('R-3: focus stays in the input; the active option is scrolled into view', async ({ app }) => {
  await app.mount({ scenario: 'inline', strict: false, select: 'log' });
  const input = app.input();
  await input.click();
  await input.pressSequentially('worker');
  await app.searched('worker');
  const loadMore = app.page.getByRole('button', { name: 'Load more results' });
  for (let count = 10; count < WORKER_TOTAL; count += 10) {
    await expect(app.options()).toHaveCount(count);
    await loadMore.click();
  }
  await expect(app.options()).toHaveCount(WORKER_TOTAL);
  await expect(loadMore).toHaveCount(0);
  // Clicking "load more" kept focus in the input.
  await expect(input).toBeFocused();

  // ArrowUp from no active option wraps to the last one, far below the fold.
  await input.press('ArrowUp');
  const last = app.options().nth(WORKER_TOTAL - 1);
  await expect(last).toHaveAttribute('aria-selected', 'true');
  await expect(last).toBeInViewport();
  await expect(input).toBeFocused();
  await input.press('ArrowDown');
  await expect(app.options().nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(app.options().nth(0)).toBeInViewport();
  await expect(input).toBeFocused();
  expect(app.problems).toEqual([]);
});

test.describe('R-7 status region', () => {
  /** Wait past the announcement delay (provisional 500 ms) so a repeat would have shown up. */
  const settle = (app: { page: { waitForTimeout(ms: number): Promise<void> } }) =>
    app.page.waitForTimeout(900);

  /**
   * The status texts, without "Loading search": focusing the input starts loading the index,
   * so a query typed quickly may correctly wait for it (covered by its own test below).
   */
  const texts = async (app: {
    entries(type: 'status'): Promise<Array<{ readonly text: string }>>;
  }): Promise<string[]> =>
    (await app.entries('status')).map((e) => e.text).filter((t) => t !== 'Loading search');

  test('results are announced once per settled query', async ({ app }) => {
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    // One input event: typed key by key, a slow machine may pause long enough for a prefix
    // to settle, which is then announced too (correctly).
    await app.input().fill('worker');
    const expected = `${String(WORKER_TOTAL)} results for "worker"`;
    await expect(app.page.getByRole('status')).toHaveText(expected);
    await settle(app);
    expect((await texts(app)).filter((t) => t === expected)).toHaveLength(1);
    // Paging appends without a new announcement.
    await app.page.getByRole('button', { name: 'Load more results' }).click();
    await expect(app.options()).toHaveCount(20);
    await settle(app);
    expect(await texts(app)).toEqual([expected]);
  });

  test('no results', async ({ app }) => {
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('zzzz');
    await expect(app.page.getByRole('status')).toHaveText('No results for "zzzz"');
    await expect(app.page.getByText('No results for "zzzz"', { exact: true })).toHaveCount(2);
    await settle(app);
    expect(await texts(app)).toEqual(['No results for "zzzz"']);
  });

  test('loading, then results, when the query waits for the index', async ({ app, site }) => {
    site.fault(INDEX_PATH, { hold: true });
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await expect(app.page.getByRole('status')).toHaveText('Loading search');
    await releaseWhenHeld(site, INDEX_PATH);
    await expect(app.page.getByRole('status')).toHaveText(/^50 results/);
    await settle(app);
    expect((await app.entries('status')).map((e) => e.text)).toEqual([
      'Loading search',
      '50 results for "worker"',
    ]);
  });

  test('an index error is announced at once', async ({ app, site }) => {
    site.fault(INDEX_PATH, { status: 404 });
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await expect(app.page.getByRole('status')).toHaveText('Search is not available right now.');
    await settle(app);
    expect((await texts(app)).filter((t) => t.startsWith('Search is not'))).toHaveLength(1);
  });
});

test.describe('R-13 re-render budget', () => {
  test('ArrowDown re-renders at most two option rows', async ({ app }) => {
    await app.mount({ scenario: 'inline', strict: false, countRows: true });
    const input = app.input();
    await input.click();
    await input.pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    for (const [press, active] of [
      [1, 0],
      [2, 1],
      [3, 2],
    ] as const) {
      const before = (await app.entries('row')).length;
      await input.press('ArrowDown');
      await expect(app.options().nth(active)).toHaveAttribute('aria-selected', 'true');
      const rendered = (await app.entries('row')).slice(before);
      // The first press activates one option; later presses change two.
      expect(rendered.length, `press ${String(press)}`).toBeLessThanOrEqual(press === 1 ? 1 : 2);
    }
  });

  test('typing and arrows do not re-render SearchFilters unless facets change', async ({
    app,
    site,
  }) => {
    // While the index loads, typing changes the query and the status, never the facets.
    site.fault(INDEX_PATH, { hold: true });
    await app.mount({ scenario: 'inline', strict: false });
    const profiles = async (): Promise<number> => (await app.entries('profile')).length;
    // The baseline once the client exists: its arrival re-renders the provider's children.
    await expect.poll(() => app.live()).toHaveLength(1);
    await app.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const mounted = await profiles();
    await app.input().click();
    await app.input().pressSequentially('worker');
    await expect(app.page.getByRole('status')).toHaveText('Loading search');
    expect(await profiles()).toBe(mounted);

    await releaseWhenHeld(site, INDEX_PATH);
    await expect(app.options()).toHaveCount(10);
    await expect(app.page.getByRole('group', { name: 'Type' })).toBeVisible();
    const withFacets = await profiles();
    for (let i = 0; i < 3; i++) await app.input().press('ArrowDown');
    await expect(app.options().nth(2)).toHaveAttribute('aria-selected', 'true');
    expect(await profiles()).toBe(withFacets);
  });
});

test.describe('R-17 pointer selection', () => {
  test('a primary-button click selects', async ({ app }) => {
    await app.mount({ scenario: 'inline', strict: false, select: 'log' });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await app.options().nth(2).click();
    await expect.poll(() => app.entries('select')).toHaveLength(1);
    expect((await app.entries('select'))[0]).toMatchObject({
      index: 2,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    await expect(app.input()).toHaveAttribute('aria-expanded', 'false');
    await expect(app.input()).toBeFocused();
  });

  test('Ctrl or ⌘ + click opens the result in a new page without an opener', async ({
    app,
    page,
  }) => {
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    const popup = page.context().waitForEvent('page');
    await app
      .options()
      .nth(0)
      .click({ modifiers: ['ControlOrMeta'] });
    const opened = await popup;
    await opened.waitForURL(/\/docs\/w\d+$/);
    expect(await opened.evaluate(() => window.opener as unknown)).toBeNull();
    expect(page.url()).toBe(`${app.origin}/`);
  });

  test('a middle click does nothing: no selection, no navigation', async ({ app, page }) => {
    await app.mount({ scenario: 'inline', strict: false, select: 'log' });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    let pages = 0;
    page.context().on('page', () => {
      pages++;
    });
    await app.options().nth(0).click({ button: 'middle' });
    // Nothing happens; wait long enough that a selection or a new page would have shown.
    await page.waitForTimeout(500);
    expect(await app.entries('select')).toEqual([]);
    expect(pages).toBe(0);
    expect(page.url()).toBe(`${app.origin}/`);
  });

  test('options contain no focusable or interactive descendants', async ({ app }) => {
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    const interactive = await app.page
      .locator('[role="option"]')
      .locator('a, button, input, select, textarea, [tabindex], [contenteditable]')
      .count();
    expect(interactive).toBe(0);
    // axe's nested-interactive rule (added in step S6), and proof that it checked the options.
    const results = await new AxeBuilder({ page: app.page })
      .include('[role="listbox"]')
      .withRules(['nested-interactive'])
      .analyze();
    expect(results.violations).toEqual([]);
    const checked = results.passes.flatMap((rule) => rule.nodes).length;
    expect(checked).toBe(10);
  });
});

test('R-8: result text that looks like markup is rendered as text', async ({ app, page }) => {
  await app.mount({ scenario: 'inline', strict: false });
  await app.input().click();
  await app.input().pressSequentially('markup');
  await expect(app.options()).toHaveCount(1);
  // The whole row: the option (the title) and its details (the snippet).
  const row = page.locator('.ys-result').first();
  await expect(app.options().first().locator('.ys-result-title')).toHaveText(
    '<img src=x onerror="window.pwned = 1"> markup',
  );
  await expect(row.locator('.ys-result-snippet')).toContainText('<script>');
  // Only the row's own parts and <mark> elements were created, one per highlighted range,
  // each the matched word.
  const elements = await row.evaluate((element) =>
    [...element.querySelectorAll('*')].map((e) => e.tagName.toLowerCase()),
  );
  expect(elements.filter((tag) => !['div', 'span', 'mark'].includes(tag))).toEqual([]);
  const marks = await row.locator('mark.ys-highlight').allTextContents();
  expect(marks.length).toBeGreaterThanOrEqual(2);
  for (const mark of marks) expect(mark.toLowerCase()).toBe('markup');
  expect(await page.evaluate(() => 'pwned' in window)).toBe(false);
  expect(app.problems).toEqual([]);
});

test.describe('Option names and descriptions (manual check M-3)', { tag: '@react-18' }, () => {
  // A screen reader says the name, then the position: a short name keeps "2 of 50" audible.
  // The option holds the title only, so its name is its visible text (WCAG 2.5.3); the
  // details beside it in the row describe it.
  test('the title names each option; the details describe it; the position is kept', async ({
    app,
  }) => {
    await app.mount({ scenario: 'inline', strict: false, select: 'log' });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    for (const index of [0, 1, 9]) {
      const option = app.options().nth(index);
      const row = app.page.locator('.ys-result').nth(index);
      const details = row.locator('.ys-result-details');
      const title = (await option.textContent()) ?? '';
      const snippet = (await details.locator('.ys-result-snippet').textContent()) ?? '';
      expect(title).toMatch(/^Worker topic [0-9]+$/);
      expect(snippet).toContain('worker execution notes');
      await expect(option).toHaveAccessibleName(title);
      await expect(option).toHaveAccessibleDescription(snippet);
      await expect(option).not.toHaveAttribute('aria-labelledby');
      await expect(option).toHaveAttribute(
        'aria-describedby',
        (await details.getAttribute('id')) ?? '',
      );
      await expect(option).toHaveAttribute('aria-posinset', String(index + 1));
      await expect(option).toHaveAttribute('aria-setsize', String(WORKER_TOTAL));
      // The details are shown, in the row, and not a second copy in the accessibility tree.
      await expect(details).toBeVisible();
      await expect(details).toHaveAttribute('aria-hidden', 'true');
      await expect(row).toHaveAttribute('role', 'presentation');
    }
    // The visual result keeps its highlights in the title and the snippet.
    const first = app.page.locator('.ys-result').first();
    await expect(first.locator('.ys-result-title mark').first()).toBeVisible();
    await expect(first.locator('.ys-result-snippet mark').first()).toBeVisible();
    // The active row is marked for styling, and the option keeps its short name.
    await app.input().press('ArrowDown');
    await expect(app.options().first()).toHaveAttribute('aria-selected', 'true');
    await expect(first).toHaveAttribute('data-ys-active', 'true');
    await expect(app.options().first()).toHaveAccessibleName('Worker topic 0');
    // A click on a row's details selects that row's result, like a click on its title.
    const third = app.page.locator('.ys-result').nth(2);
    const thirdTitle = (await app.options().nth(2).textContent()) ?? '';
    await third.locator('.ys-result-snippet').click();
    await expect.poll(() => app.entries('select')).toHaveLength(1);
    const [clicked] = await app.entries('select');
    expect(clicked).toMatchObject({ index: 2 });
    expect(thirdTitle).toMatch(/^Worker topic [0-9]+$/);
    expect(clicked?.href).toBe(`/docs/w${thirdTitle.replace('Worker topic ', '')}`);
  });

  test('a renderResult with a title only: no details, no description', async ({ app }) => {
    await app.mount({ scenario: 'inline', strict: false, countRows: true });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    const option = app.options().first();
    await expect(option).toHaveAccessibleName('Worker topic 0');
    await expect(option).not.toHaveAttribute('aria-describedby');
    await expect(app.page.locator('.ys-result-details')).toHaveCount(0);
  });
});

test.describe('F-14: inline, Tab reaches the panel buttons; leaving the search collapses it', () => {
  test('Tab: input, Clear search, Load more, with the results open; Shift+Tab back', async ({
    app,
  }) => {
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await expect(app.options()).toHaveCount(10);
    const clear = app.page.getByRole('button', { name: 'Clear search' });
    const more = app.page.getByRole('button', { name: 'Load more results' });

    await app.page.keyboard.press('Tab');
    await expect(clear).toBeFocused();
    await expect(app.input()).toHaveAttribute('aria-expanded', 'true');
    await expect(app.page.getByRole('listbox')).toBeVisible();
    await app.page.keyboard.press('Tab');
    await expect(more).toBeFocused();
    await expect(app.input()).toHaveAttribute('aria-expanded', 'true');
    // Load more works from the keyboard.
    await app.page.keyboard.press('Enter');
    await expect(app.options()).toHaveCount(20);

    // Back the other way, still open.
    await more.focus();
    await app.page.keyboard.press('Shift+Tab');
    await expect(clear).toBeFocused();
    await expect(app.input()).toHaveAttribute('aria-expanded', 'true');
    await app.page.keyboard.press('Shift+Tab');
    await expect(app.input()).toBeFocused();
    await expect(app.input()).toHaveAttribute('aria-expanded', 'true');

    // The arrow keys still move the active option from the input.
    const first = (await app.options().first().getAttribute('id')) ?? '';
    const second = (await app.options().nth(1).getAttribute('id')) ?? '';
    await app.input().press('ArrowDown');
    await expect(app.input()).toHaveAttribute('aria-activedescendant', first);
    await app.input().press('ArrowDown');
    await expect(app.input()).toHaveAttribute('aria-activedescendant', second);
    await expect(app.input()).toBeFocused();
  });

  test('leaving the search collapses it: Tab past Load more, Tab past Clear search, Shift+Tab from the input', async ({
    app,
  }) => {
    // Past Load more, to the filters that follow the search.
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await app.page.getByRole('button', { name: 'Load more results' }).focus();
    await app.page.keyboard.press('Tab');
    await expect(app.input()).toHaveAttribute('aria-expanded', 'false');
    await expect(app.page.getByRole('listbox')).toHaveCount(0);
    await app.unmount();

    // Every result loaded, so no button in the panel: Tab from Clear search leaves the search.
    await app.mount({ scenario: 'inline', strict: false, pageSize: 50 });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await expect(app.page.locator('.ys-more')).toHaveCount(0);
    await app.page.keyboard.press('Tab');
    await expect(app.page.getByRole('button', { name: 'Clear search' })).toBeFocused();
    await expect(app.input()).toHaveAttribute('aria-expanded', 'true');
    await app.page.keyboard.press('Tab');
    await expect(app.input()).toHaveAttribute('aria-expanded', 'false');
    await app.unmount();

    // Shift+Tab from the input leaves the search backwards.
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await app.searched('worker');
    await app.page.keyboard.press('Shift+Tab');
    await expect(app.input()).toHaveAttribute('aria-expanded', 'false');
  });

  test('error: Tab goes through Clear search to Try again, which retries', async ({
    app,
    site,
  }) => {
    // The index fails once; the retry succeeds.
    site.fault(INDEX_PATH, { status: 404, times: 1 });
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    const retry = app.page.getByRole('button', { name: 'Try again' });
    await expect(retry).toBeVisible();
    await app.page.keyboard.press('Tab');
    await expect(app.page.getByRole('button', { name: 'Clear search' })).toBeFocused();
    await expect(retry).toBeVisible();
    await app.page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    await app.page.keyboard.press('Enter');
    // The button goes, and focus returns to the input.
    await expect(app.options()).toHaveCount(10);
    await expect(app.input()).toBeFocused();
  });
});
