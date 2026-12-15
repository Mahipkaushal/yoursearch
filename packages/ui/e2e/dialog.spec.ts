/**
 * SearchDialog (M4 planning review section 11.3): R-2 (open, close, focus, shortcut; also in
 * the React 18.3 lane), R-4 (filters), R-5 (retry), R-6 (load more), R-11 (unmount), and
 * R-14 (narrow viewport and text spacing, with the default styles).
 */
import { expect, INDEX_PATH, test, WORKER_TOTAL, type UiHarness } from './fixtures.ts';

const dialogOf = (app: UiHarness) => app.page.getByRole('dialog', { name: 'Search' });
const triggerOf = (app: UiHarness) => app.page.getByRole('button', { name: /^Search/ });

async function openAndSearch(app: UiHarness, query: string): Promise<void> {
  await triggerOf(app).click();
  await expect(app.input()).toBeFocused();
  await app.input().pressSequentially(query);
}

test.describe('R-2 dialog', { tag: '@react-18' }, () => {
  test('the trigger opens it; Escape closes it; focus returns to the trigger', async ({ app }) => {
    await app.mount({ scenario: 'dialog', strict: false });
    const dialog = dialogOf(app);
    await expect(dialog).toBeHidden();
    await triggerOf(app).click();
    await expect(dialog).toBeVisible();
    await expect(app.input()).toBeFocused();
    await app.input().press('Escape');
    await expect(dialog).toBeHidden();
    await expect(triggerOf(app)).toBeFocused();
    expect((await app.entries('open')).map((e) => e.open)).toEqual([true, false]);
    expect(app.problems).toEqual([]);
  });

  test('Ctrl/⌘+K opens it from an unrelated input; the close button returns focus there', async ({
    app,
  }) => {
    await app.mount({ scenario: 'dialog', strict: false });
    // The label is decided after mount (platform dependent).
    await expect(triggerOf(app).locator('kbd')).toHaveText(/^(Ctrl K|⌘ K)$/);
    const unrelated = app.page.getByTestId('unrelated');
    await unrelated.click();
    await unrelated.press('ControlOrMeta+k');
    await expect(dialogOf(app)).toBeVisible();
    await expect(app.input()).toBeFocused();
    // The shortcut keydown was handled (not left to the browser).
    expect((await app.entries('shortcut')).at(-1)?.defaultPrevented).toBe(true);
    await app.input().pressSequentially('worker');
    // In the dialog, the results are always shown.
    await expect(app.options()).toHaveCount(10);
    // Pressed again while open: focus goes back to the input.
    await app.page.getByRole('button', { name: 'Close' }).focus();
    await app.page.keyboard.press('ControlOrMeta+k');
    await expect(app.input()).toBeFocused();
    await app.page.getByRole('button', { name: 'Close' }).click();
    await expect(dialogOf(app)).toBeHidden();
    await expect(unrelated).toBeFocused();
    expect(app.problems).toEqual([]);
  });

  test('a backdrop click closes it; the query is kept for the next opening', async ({ app }) => {
    await app.mount({ scenario: 'dialog', strict: false });
    await openAndSearch(app, 'worker');
    await expect(app.options()).toHaveCount(10);
    await app.page.mouse.click(3, 3);
    await expect(dialogOf(app)).toBeHidden();
    await triggerOf(app).click();
    await expect(app.input()).toHaveValue('worker');
    await expect(app.options()).toHaveCount(10);
    // With results shown and an option active, one Escape closes the dialog and keeps the
    // query (the search field's own Escape-clears behaviour is prevented).
    await app.input().press('ArrowDown');
    await app.input().press('Escape');
    await expect(dialogOf(app)).toBeHidden();
    await triggerOf(app).click();
    await expect(app.input()).toHaveValue('worker');
  });

  test('Enter on an option selects it and closes the dialog', async ({ app }) => {
    await app.mount({ scenario: 'dialog', strict: false, select: 'log' });
    await openAndSearch(app, 'worker');
    // The results of the whole query: typed slowly, a prefix's results may show first, and
    // the final results reset the active option (by design), so Enter would select nothing.
    await expect(app.page.getByRole('status')).toHaveText(
      `${String(WORKER_TOTAL)} results for "worker"`,
    );
    await expect(app.options()).toHaveCount(10);
    await app.input().press('ArrowDown');
    await app.input().press('Enter');
    await expect(dialogOf(app)).toBeHidden();
    expect(await app.entries('select')).toHaveLength(1);
    await expect(triggerOf(app)).toBeFocused();
  });

  test('an application that moves focus after a selection keeps it', async ({ app }) => {
    // A single-page app navigates on selection and focuses the new heading (M4 planning
    // review section 8.3): the dialog's close must not take focus back to the trigger.
    await app.mount({ scenario: 'dialog', strict: false, select: 'focus' });
    await openAndSearch(app, 'worker');
    await expect(app.page.getByRole('status')).toHaveText(
      `${String(WORKER_TOTAL)} results for "worker"`,
    );
    await app.input().press('ArrowDown');
    await app.input().press('Enter');
    await expect(dialogOf(app)).toBeHidden();
    const target = app.page.getByTestId('target');
    await expect(target).toBeFocused();
    // The dialog's close event is a task queued by close(): let it run, then check again.
    await app.page.evaluate(() => new Promise((done) => setTimeout(done, 50)));
    await expect(target).toBeFocused();
    expect(await app.entries('select')).toHaveLength(1);
    expect(app.problems).toEqual([]);
  });
});

test('R-4: filters search at once, update counts, and keep focus', async ({ app }) => {
  await app.mount({ scenario: 'dialog', strict: false });
  await openAndSearch(app, 'worker');
  const type = app.page.getByRole('group', { name: 'Type' });
  const tags = app.page.getByRole('group', { name: 'Tags' });
  await expect(type.getByRole('checkbox')).toHaveCount(2);
  await expect(type.getByRole('checkbox', { name: 'doc (25)' })).toBeVisible();
  await expect(tags.getByRole('checkbox', { name: 'alpha (17)' })).toBeVisible();

  const doc = type.getByRole('checkbox', { name: 'doc (25)' });
  // The keyboard: WebKit, like Safari, does not focus a checkbox on a mouse click.
  await doc.focus();
  await doc.press('Space');
  await expect(doc).toBeChecked();
  await expect(doc).toBeFocused();
  // Disjunctive counts: the type counts stay, the tag counts follow the selection.
  await expect(tags.getByRole('checkbox', { name: 'alpha (9)' })).toBeVisible();
  await expect(tags.getByRole('checkbox', { name: 'beta (16)' })).toBeVisible();
  await expect(app.options().first()).toHaveAttribute('aria-setsize', '25');

  // A selected value without matches stays visible with a count of 0, and can be cleared.
  await app.input().fill('endpoint');
  const zero = type.getByRole('checkbox', { name: 'doc (0)' });
  await expect(zero).toBeChecked();
  await expect(type.getByRole('checkbox', { name: 'api (10)' })).toBeVisible();
  await expect(app.options()).toHaveCount(0);
  await zero.focus();
  await zero.press('Space');
  await expect(zero).toHaveCount(0);
  await expect(app.options()).toHaveCount(10);
  // Focus stays in the fieldset instead of falling to the page.
  await expect(type.getByRole('checkbox', { name: 'api (10)' })).toBeFocused();

  // "Clear filters" clears every selection and keeps focus.
  await type.getByRole('checkbox', { name: 'api (10)' }).press('Space');
  await expect(app.options()).toHaveCount(10);
  const clear = app.page.getByRole('button', { name: 'Clear filters' });
  await clear.focus();
  await clear.press('Enter');
  await expect(type.getByRole('checkbox', { name: 'api (10)' })).not.toBeChecked();
  await expect(clear).toBeFocused();
  await expect(clear).toHaveAttribute('aria-disabled', 'true');
  expect(app.problems).toEqual([]);
});

test('R-5: an index error shows a retry button; retry shows the results', async ({ app, site }) => {
  site.fault(INDEX_PATH, { status: 404 });
  await app.mount({ scenario: 'dialog', strict: false });
  await openAndSearch(app, 'worker');
  await expect(app.page.getByText('Search is not available right now.').last()).toBeVisible();
  const retry = app.page.getByRole('button', { name: 'Try again' });
  site.clearFaults();
  await retry.focus();
  await retry.press('Enter');
  await expect(app.options()).toHaveCount(10);
  await expect(retry).toHaveCount(0);
  // The focused retry button is gone: focus is back in the input, not on the page.
  await expect(app.input()).toBeFocused();
  expect(app.problems).toEqual([]);
});

test('R-6: load more appends pages up to the total', async ({ app }) => {
  await app.mount({ scenario: 'dialog', strict: false });
  await openAndSearch(app, 'worker');
  await expect(app.options()).toHaveCount(10);
  await expect(app.options().first()).toHaveAttribute('aria-setsize', String(WORKER_TOTAL));
  const loadMore = app.page.getByRole('button', { name: 'Load more results' });
  await loadMore.focus();
  for (let count = 20; count <= WORKER_TOTAL; count += 10) {
    await loadMore.press('Enter');
    await expect(app.options()).toHaveCount(count);
  }
  await expect(loadMore).toHaveCount(0);
  await expect(app.options().last()).toHaveAttribute('aria-posinset', String(WORKER_TOTAL));
  // The focused button disappeared with the last page: focus is back in the input.
  await expect(app.input()).toBeFocused();
  expect(app.problems).toEqual([]);
});

test.describe('R-11 unmount', () => {
  test('during a search: no errors', async ({ app, site }) => {
    site.fault(INDEX_PATH, { hold: true });
    await app.mount({ scenario: 'inline', strict: false });
    await app.input().click();
    await app.input().pressSequentially('worker');
    await expect(app.page.getByRole('status')).toHaveText('Loading search');
    // The index request is held at the server: unmount while it is in flight.
    await expect
      .poll(() => site.requestsFor(INDEX_PATH).some((r) => r.outcome === 'pending'))
      .toBe(true);
    await app.unmount();
    site.release(INDEX_PATH);
    await app.page.waitForTimeout(300);
    expect(app.problems).toEqual([]);
    expect(await app.live()).toEqual([]);
  });

  test('with the dialog open: the shortcut listener is gone', async ({ app }) => {
    await app.mount({ scenario: 'dialog', strict: false });
    await app.page.keyboard.press('ControlOrMeta+k');
    await expect(dialogOf(app)).toBeVisible();
    await app.unmount();
    await expect(app.page.getByRole('dialog')).toHaveCount(0);
    await app.page.keyboard.press('ControlOrMeta+k');
    expect((await app.entries('shortcut')).map((e) => e.defaultPrevented)).toEqual([true, false]);
    expect(app.problems).toEqual([]);
  });
});

test.describe('R-14 narrow viewport and text spacing', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the open dialog has no horizontal scrolling at 320 px, also with text spacing', async ({
    app,
  }) => {
    await app.mount({ scenario: 'dialog', strict: false });
    await openAndSearch(app, 'worker');
    await expect(app.options()).toHaveCount(10);
    const overflow = () =>
      app.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    // Below 40rem the dialog fills the viewport (base.css).
    expect(await dialogOf(app).boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 640 });
    // WCAG 1.4.12 text spacing.
    await app.page.addStyleTag({
      content:
        '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; ' +
        'word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }',
    });
    expect(await overflow()).toBeLessThanOrEqual(0);
    expect(await overflow()).toBeLessThanOrEqual(0);
    // Nothing clips its text: options, buttons, filter labels, and the input.
    const clipped = await app.page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '[role="option"], dialog button, .ys-filter-option, .ys-input, .ys-dialog-title',
        ),
      ]
        .filter(
          (element) =>
            element.scrollHeight > element.clientHeight + 1 ||
            element.scrollWidth > element.clientWidth + 1,
        )
        .map((element) => element.outerHTML.slice(0, 80)),
    );
    expect(clipped).toEqual([]);
  });
});
