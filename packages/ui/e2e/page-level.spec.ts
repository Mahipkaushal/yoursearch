/**
 * Page-level behaviour (M4 planning review section 11.3 and 11.5): R-9 (several providers),
 * R-12 (strict CSP), and S-3 (hydration of server-rendered markup).
 */
import { expect, INDEX_PATH, releaseWhenHeld, STRICT_CSP, test } from './fixtures.ts';

test.describe('R-9 several providers', () => {
  test('separate clients: unique ids, independent results', async ({ app }) => {
    await app.mount({ scenario: 'multi', strict: false });
    await app.input('a').click();
    await app.input('a').pressSequentially('worker');
    // Focus, not a click: box a's open listbox overlays box b below it (base.css).
    await app.input('b').focus();
    await app.input('b').pressSequentially('endpoint');
    await expect(app.options('b')).toHaveCount(10);
    await expect(app.options('b').first()).toContainText('Endpoint');
    // Leaving box a collapsed its listbox; it still holds its own results.
    await app.input('a').click();
    await app.input('a').press('ArrowDown');
    await expect(app.options('a')).toHaveCount(10);
    await expect(app.options('a').first()).toContainText('Worker topic');
    const duplicates = await app.page.evaluate(() => {
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
      return ids.filter((id, i) => ids.indexOf(id) !== i);
    });
    expect(duplicates).toEqual([]);
    expect(app.problems).toEqual([]);
  });

  test('a shared client: the documented warning appears once; nothing loops', async ({
    app,
    site,
  }) => {
    site.fault(INDEX_PATH, { hold: true });
    await app.mount({ scenario: 'multi', strict: false, shared: true });
    // fill(): one input event each, so each box sends one search (no mid-word debounce).
    await app.input('a').fill('worker');
    await expect.poll(async () => (await app.entries('search')).length).toBe(1);
    // Box b searches the same client while a's search waits: a's is superseded by b's.
    await app.input('b').fill('endpoint');
    await expect.poll(async () => (await app.entries('search')).length).toBe(2);
    await releaseWhenHeld(site, INDEX_PATH);
    await expect(app.options('b')).toHaveCount(10);
    // Nothing loops: no search is re-sent automatically after the external cancellation.
    await app.page.waitForTimeout(500);
    expect(await app.entries('search')).toHaveLength(2);
    expect(app.problems).toHaveLength(1);
    expect(app.problems[0]).toContain('@yoursearch/ui: a search of this controller was cancelled');
  });
});

test('R-12: under the strict CSP, no violations, and the Worker is used', async ({
  app,
  site,
  page,
}) => {
  site.fault('/', { headers: { 'Content-Security-Policy': STRICT_CSP } });
  await app.open('/');
  await app.mount({ scenario: 'dialog', strict: false });
  await page.getByRole('button', { name: /^Search/ }).click();
  await app.input().pressSequentially('worker');
  await expect(app.options()).toHaveCount(10);
  await expect.poll(() => page.workers().length).toBe(1);
  expect(await app.entries('csp')).toEqual([]);
  expect(app.problems).toEqual([]);
});

test('S-3: server-rendered markup hydrates without errors, and search works', async ({
  app,
  page,
}) => {
  await app.open('/hydrate');
  const inline = page.getByTestId('inline');
  await expect(inline.getByRole('combobox')).toHaveValue('worker');
  await app.hydrate();
  // The inline provider searches its initial query once its client exists.
  await expect(inline.locator('[role="option"]')).toHaveCount(10);
  await expect(inline.getByRole('status')).toHaveText('50 results for "worker"');
  await inline.getByRole('combobox').fill('endpoint');
  await expect(inline.getByRole('option')).toHaveCount(10);
  // Collapse the inline listbox first: it overlays the content under the search box, the
  // dialog's trigger included.
  await inline.getByRole('combobox').press('Escape');
  // The dialog: its shortcut label appears after hydration; it opens and searches.
  const trigger = page.getByTestId('dialog').getByRole('button', { name: /^Search/ });
  await expect(trigger.locator('kbd')).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await dialog.getByRole('combobox').pressSequentially('worker');
  await expect(dialog.getByRole('option')).toHaveCount(10);
  expect(await app.entries('recoverable')).toEqual([]);
  expect(app.problems).toEqual([]);
});
