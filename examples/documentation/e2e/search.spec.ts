/**
 * Search on examples/documentation in real browsers (M4 step S9), on the built site from
 * its plain static server:
 *
 * - DOC-3: the journey. Ctrl/Cmd+K, type, filter by type, ArrowDown, Enter: the result's
 *   page opens without a reload, at its heading anchor, with focus on that heading. Also
 *   for a result on the page already shown.
 * - DOC-4 (Chromium; it checks content, not an engine): every heading anchor the index
 *   stores exists as an id on the rendered page.
 * - DOC-5: Markdown, MDX, and JSON documents are all found, and the type and package
 *   filters narrow the results.
 * - DOC-6: under the strict CSP, zero violations; search runs in the Worker; every request
 *   stays on the site's origin.
 * - DOC-7: the retry flow, with the server's fault switch (`?fault=index-404`).
 * - DOC-8: axe on the home page, a document page, and the open dialog (results, active
 *   option, filtered, and filtered with the list scrolling), in light and dark; and the theme
 *   choice.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { INDEX_404, STRICT_CSP } from '../scripts/serve.ts';
import {
  dialogOf,
  dist,
  expect,
  footerStatus,
  inputOf,
  markDocument,
  optionsOf,
  sameDocument,
  searchRequests,
  test,
  where,
} from './fixtures.ts';

/** Wait until the results of `query` are shown (the status names the query). */
async function searched(page: Page, query: string): Promise<void> {
  await expect(dialogOf(page).locator('.ys-status')).toContainText(`"${query}"`);
}

/**
 * The texts of an element class in the shown results. A CSS locator on purpose: in Firefox
 * (Playwright 1.65.2), allTextContents() through the role locators of the open dialog
 * crashes the page process, while the same texts read this way do not.
 */
function resultTexts(page: Page, className: string): Promise<string[]> {
  return page.locator(`dialog[open] [role="option"] ${className}`).allTextContents();
}

/** The shortcut's label appears once its listener is registered (after the first render). */
async function shortcutReady(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: /^Search/ }).locator('kbd')).toBeVisible();
}

/** Open the dialog with the shortcut, from wherever focus is, and search. */
async function openAndSearch(page: Page, query: string): Promise<void> {
  await shortcutReady(page);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(dialogOf(page)).toBeVisible();
  await expect(inputOf(page)).toBeFocused();
  await inputOf(page).fill(query);
  await searched(page, query);
}

/**
 * Choose the active option with Enter and check where it leads: the page of the option's
 * title, at the heading the option shows, which has focus. Returns that heading's id.
 */
async function chooseActive(page: Page): Promise<string> {
  const active = dialogOf(page).locator('[role="option"][aria-selected="true"]');
  const heading = (await active.locator('.ys-result-heading').textContent()) ?? '';
  expect(heading, 'the chosen result names a heading').not.toBe('');
  await page.keyboard.press('Enter');
  await expect(dialogOf(page)).toBeHidden();
  const focused = page.locator(':focus');
  await expect(focused).toHaveText(heading);
  await expect(focused).toBeInViewport();
  const id = (await focused.getAttribute('id')) ?? '';
  expect(await focused.evaluate((element) => /^H[1-6]$/.test(element.tagName))).toBe(true);
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toBe(`#${id}`);
  return id;
}

test.describe('DOC-3: the journey', () => {
  test('shortcut, type, filter by type, ArrowDown, Enter: the heading of the result has focus', async ({
    page,
    site,
  }) => {
    await page.goto(`${site.origin}/`);
    await expect(page.locator('main h1').first()).toHaveText('YourSearch documentation');
    await markDocument(page);
    // Nothing is loaded before the reader turns to search.
    await expect(footerStatus(page)).toHaveAttribute('data-search-status', 'idle');
    expect(searchRequests(site)).toEqual([]);

    await openAndSearch(page, 'worker');
    const types = dialogOf(page).getByRole('group', { name: 'Type' });
    const designDocs = types.getByRole('checkbox', { name: /^Design document \(\d+\)$/ });
    await designDocs.focus();
    await page.keyboard.press('Space');
    await expect(designDocs).toBeChecked();
    // Filtering keeps focus on the checkbox (WCAG 3.2.2); every result is now a design document.
    await expect(designDocs).toBeFocused();
    const label = await designDocs.evaluate((box) => box.closest('label')?.textContent ?? '');
    const count = Number(/\((\d+)\)/.exec(label)?.[1]);
    expect(count).toBeGreaterThan(1);
    await expect(optionsOf(page)).toHaveCount(Math.min(count, 10));
    await expect(optionsOf(page).locator('.result-type')).toHaveText(
      Array.from({ length: Math.min(count, 10) }, () => 'Design document'),
    );

    await inputOf(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(optionsOf(page).first()).toHaveAttribute('aria-selected', 'true');
    const title = (await optionsOf(page).first().locator('.ys-result-title').textContent()) ?? '';
    await chooseActive(page);
    expect(await where(page)).toMatch(/^\/docs\/[a-z-]+#.+$/);
    await expect(page.locator('main h1').first()).toHaveText(title);
    await expect(page).toHaveTitle(`${title} | YourSearch`);
    expect(await sameDocument(page)).toBe(true);
    await expect(footerStatus(page)).toHaveAttribute('data-search-execution', 'worker');
    expect(site.problems).toEqual([]);
  });

  test('a result on the page already shown moves focus to its heading', async ({ page, site }) => {
    await page.goto(`${site.origin}/docs/architecture`);
    const title = page.locator('main h1').first();
    await expect(title).toHaveText('YourSearch: Architecture');
    await markDocument(page);
    await openAndSearch(page, 'dependency graph');
    await expect(optionsOf(page).first().locator('.ys-result-title')).toHaveText(
      'YourSearch: Architecture',
    );
    await page.keyboard.press('ArrowDown');
    const id = await chooseActive(page);
    expect(await where(page)).toBe(`/docs/architecture#${id}`);
    expect(await sameDocument(page)).toBe(true);
    expect(site.problems).toEqual([]);
  });
});

interface StoredDocument {
  readonly url: string;
  readonly title: string;
  readonly headings?: ReadonlyArray<{ readonly anchor?: string }>;
}

/** The documents the site's index stores, read through its manifest (not the folder). */
function storedDocuments(): StoredDocument[] {
  const folder = join(dist, 'search');
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')) as {
    readonly partitions: ReadonlyArray<{
      readonly docStore: { readonly chunks: ReadonlyArray<{ readonly path: string }> };
    }>;
  };
  return manifest.partitions
    .flatMap((partition) => partition.docStore.chunks)
    .flatMap(
      (chunk) => JSON.parse(readFileSync(join(folder, chunk.path), 'utf8')) as StoredDocument[],
    );
}

test.describe('DOC-4: anchor parity', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'a content check: one engine');
  const documents = storedDocuments();

  test('the index stores documents with heading anchors', () => {
    expect(documents.length).toBeGreaterThan(20);
    const headings = documents.flatMap((document) => document.headings ?? []);
    expect(headings.filter((heading) => heading.anchor !== undefined).length).toBeGreaterThan(100);
  });

  for (const document of documents) {
    test(document.url, async ({ page, site }) => {
      await page.goto(`${site.origin}${document.url}`);
      await expect(page.locator('main h1').first()).toHaveText(document.title);
      const ids = new Set(
        await page.locator('main [id]').evaluateAll((elements) => elements.map((e) => e.id)),
      );
      const missing = (document.headings ?? [])
        .map((heading) => heading.anchor)
        .filter((anchor): anchor is string => anchor !== undefined && !ids.has(anchor));
      expect(missing).toEqual([]);
      expect(site.problems).toEqual([]);
    });
  }
});

test('DOC-5: Markdown, MDX, and JSON are all found; the type and package filters narrow them', async ({
  page,
  site,
}) => {
  await page.goto(`${site.origin}/`);
  await openAndSearch(page, 'worker');
  const types = dialogOf(page).getByRole('group', { name: 'Type' });
  // Markdown (design documents and package READMEs), MDX (guides), and JSON (error codes).
  for (const type of ['Design document', 'Package', 'Guide', 'Error code']) {
    const box = types.getByRole('checkbox', { name: new RegExp(`^${type} \\(\\d+\\)$`) });
    await box.check();
    // The earlier results stay until the filtered ones arrive: wait for those.
    await expect
      .poll(async () => [...new Set(await resultTexts(page, '.result-type'))], { message: type })
      .toEqual([type]);
    await box.uncheck();
  }

  const packages = dialogOf(page).getByRole('group', { name: 'Package' });
  const runtime = packages.getByRole('checkbox', {
    name: /^@yoursearch\/runtime-browser \(\d+\)$/,
  });
  await runtime.check();
  // The unfiltered list may already hold these error codes among other types: wait until
  // only error codes are shown, then check that each names the package.
  await expect
    .poll(async () => [...new Set(await resultTexts(page, '.result-type'))])
    .toEqual(['Error code']);
  const count = await optionsOf(page).count();
  expect(count).toBeGreaterThan(0);
  expect(await resultTexts(page, '.result-package')).toEqual(
    Array.from({ length: count }, () => '@yoursearch/runtime-browser'),
  );
  expect(site.problems).toEqual([]);
});

test.describe('DOC-6: under the strict CSP', () => {
  const REPORT_PATH = '/csp-report';
  test.use({ csp: `${STRICT_CSP}; report-uri ${REPORT_PATH}` });

  test('zero violations, the Worker path, and every request on the origin', async ({
    page,
    site,
  }) => {
    await page.goto(`${site.origin}/guides/configuration`);
    await expect(page.locator('main h1').first()).toHaveText('Configuration');
    // The trigger starts loading on focus, before the dialog opens.
    await page.getByRole('button', { name: /^Search/ }).focus();
    await expect(footerStatus(page)).toHaveAttribute('data-search-status', 'ready');
    await expect(footerStatus(page)).toHaveAttribute('data-search-execution', 'worker');
    await expect(footerStatus(page)).toHaveText('Search runs in a Web Worker.');
    expect(page.workers()).toHaveLength(1);
    expect(searchRequests(site)).toContain('GET /search/manifest.json');

    await openAndSearch(page, 'content security policy');
    await page.keyboard.press('ArrowDown');
    await chooseActive(page);
    for (const url of site.urls) expect(url.startsWith(`${site.origin}/`), url).toBe(true);
    // Reports are sent asynchronously: give them time to arrive before counting none.
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    expect(site.served.filter((entry) => entry.endsWith(REPORT_PATH))).toEqual([]);
    expect(site.problems).toEqual([]);

    // Control: a request to another origin violates connect-src, and both detectors see it.
    await page.evaluate(async () => {
      // Port 59999 is not on the Fetch standard's bad-port list, so CSP is what blocks it.
      await fetch('http://127.0.0.1:59999/blocked').catch(() => undefined);
    });
    await expect
      .poll(() => page.evaluate(() => window.cspViolations))
      .toEqual(['connect-src http://127.0.0.1:59999/blocked']);
    await expect
      .poll(() => site.served.filter((entry) => entry === `POST ${REPORT_PATH}`).length)
      .toBeGreaterThan(0);
  });
});

test.describe('DOC-7: retry', () => {
  test.use({ faults: true });

  test('with the fault switch, the index fails once; retry shows the results', async ({
    page,
    site,
  }) => {
    await page.goto(`${site.origin}/?fault=${INDEX_404}`);
    await expect(page.locator('main h1').first()).toHaveText('YourSearch documentation');
    await shortcutReady(page);
    await page.keyboard.press('ControlOrMeta+k');
    await inputOf(page).fill('worker');
    await expect(
      dialogOf(page).getByText('Search is not available right now.').last(),
    ).toBeVisible();
    await expect(footerStatus(page)).toHaveAttribute('data-search-status', 'error');
    await expect(optionsOf(page)).toHaveCount(0);

    const retry = dialogOf(page).getByRole('button', { name: 'Try again' });
    await retry.focus();
    await page.keyboard.press('Enter');
    await searched(page, 'worker');
    await expect(optionsOf(page)).toHaveCount(10);
    await expect(retry).toHaveCount(0);
    await expect(footerStatus(page)).toHaveAttribute('data-search-execution', 'worker');
    const index = searchRequests(site).filter((entry) => /\.index\.[0-9a-f]+\.json$/.test(entry));
    expect(index).toHaveLength(2);
    // The failed request is the only problem the browser reports.
    for (const problem of site.problems) expect(problem).toMatch(/404/);
  });
});

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** axe on the whole page: no violations, reported with the failing selectors. */
async function expectNoViolations(page: Page, state: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const violations = results.violations.map((violation) => ({
    rule: violation.id,
    nodes: violation.nodes.map((node) => node.target.join(' ')),
  }));
  expect(violations, `axe violations: ${state}`).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`DOC-8: axe, ${colorScheme} scheme`, () => {
    test.use({ colorScheme });
    // axe over a long document page takes several seconds per run in Firefox under load.
    test.slow();

    test('the home page', async ({ page, site }) => {
      await page.goto(`${site.origin}/`);
      await expect(page.locator('main h1').first()).toHaveText('YourSearch documentation');
      await expect(page.getByRole('button', { name: /^Search/ }).locator('kbd')).toBeVisible();
      await expectNoViolations(page, 'home');
    });

    test('a document page', async ({ page, site }) => {
      await page.goto(`${site.origin}/docs/architecture`);
      await expect(page.locator('main h1').first()).toHaveText('YourSearch: Architecture');
      await expectNoViolations(page, 'document page');
    });

    test('the open dialog: results, filters, an active option', async ({ page, site }) => {
      await page.goto(`${site.origin}/`);
      await openAndSearch(page, 'worker');
      await expectNoViolations(page, 'results');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(optionsOf(page).nth(1)).toHaveAttribute('aria-selected', 'true');
      await expectNoViolations(page, 'active option');
      await dialogOf(page)
        .getByRole('checkbox', { name: /^Error code/ })
        .check();
      await expect(optionsOf(page).first().locator('.result-package')).toBeVisible();
      await expectNoViolations(page, 'filtered');
      // A filter that leaves more results than fit, all on one page: no "Load more" button,
      // so the list scrolls with nothing focusable in it (axe scrollable-region-focusable).
      await dialogOf(page)
        .getByRole('checkbox', { name: /^Error code/ })
        .uncheck();
      await dialogOf(page)
        .getByRole('checkbox', { name: /^Design document/ })
        .check();
      await expect
        .poll(async () => [...new Set(await resultTexts(page, '.result-type'))])
        .toEqual(['Design document']);
      await expect(dialogOf(page).locator('.ys-more')).toHaveCount(0);
      const listScrolls = await dialogOf(page)
        .locator('[role="listbox"]')
        .evaluate((element) => element.scrollHeight > element.clientHeight + 1);
      expect(listScrolls, 'the filtered list scrolls').toBe(true);
      await expectNoViolations(page, 'filtered, the list scrolls');
    });
  });
}

test('the theme choice forces a scheme over the system one, and is kept', async ({
  page,
  site,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${site.origin}/`);
  const theme = page.getByRole('combobox', { name: 'Theme' });
  await expect(theme).toHaveValue('system');
  const background = (): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  const light = await background();
  await theme.selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-ys-theme', 'dark');
  expect(await background()).not.toBe(light);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Theme' })).toHaveValue('dark');
  await expect(page.locator('html')).toHaveAttribute('data-ys-theme', 'dark');
  await test.step('axe in the forced dark scheme, dialog open', async () => {
    await openAndSearch(page, 'retry');
    await page.keyboard.press('ArrowDown');
    await expectNoViolations(page, 'forced dark');
  });
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('system');
  await expect(page.locator('html')).not.toHaveAttribute('data-ys-theme', /.*/);
  expect(await background()).toBe(light);
  expect(site.problems).toEqual([]);
});
