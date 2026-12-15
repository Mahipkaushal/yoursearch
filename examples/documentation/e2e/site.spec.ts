/**
 * examples/documentation in real browsers: the static site (M4 step S8). Search is in
 * search.spec.ts.
 *
 * - Every page renders: each route of public/pages/site.json, opened directly through its
 *   route shell, shows its title as the first heading, with no console errors.
 * - DOC-9 (without search): a deep link with a heading anchor renders the page, scrolls to
 *   the heading, and focuses it.
 * - The router: links to pages of the site navigate without reloading, focus moves to the
 *   page's first heading (or the linked heading), and Back works.
 * - Under the strict CSP of examples/basic: zero violations.
 */
import { STRICT_CSP } from '../scripts/serve.ts';
import { expect, markDocument, pages, sameDocument, test, where } from './fixtures.ts';

test.describe('every page, opened directly, shows its title as the first heading', () => {
  test('the site lists 33 pages', () => {
    expect(pages).toHaveLength(33);
  });
  for (const entry of pages) {
    test(entry.route, async ({ page, site }) => {
      await page.goto(`${site.origin}${entry.route}`);
      await expect(page.locator('main h1').first()).toHaveText(entry.title);
      await expect(page).toHaveTitle(`${entry.title} | YourSearch`);
      expect(site.problems).toEqual([]);
    });
  }
});

test('DOC-9: a deep link renders the page and focuses the linked heading', async ({
  page,
  site,
}) => {
  await page.goto(`${site.origin}/docs/architecture#31-dependency-graph`);
  const heading = page.locator('[id="31-dependency-graph"]');
  await expect(heading).toHaveText('3.1 Dependency Graph');
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(site.problems).toEqual([]);
});

test.describe('the router', () => {
  test('a sidebar link navigates without reloading; focus moves to the title', async ({
    page,
    site,
  }) => {
    await page.goto(`${site.origin}/`);
    await expect(page.locator('main h1').first()).toHaveText('YourSearch documentation');
    await markDocument(page);
    const nav = page.getByRole('navigation', { name: 'Pages' });
    await nav.getByRole('link', { name: 'Configuration' }).click();
    await expect.poll(() => where(page)).toBe('/guides/configuration');
    const title = page.locator('main h1').first();
    await expect(title).toHaveText('Configuration');
    await expect(title).toBeFocused();
    await expect(nav.getByRole('link', { name: 'Configuration' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await sameDocument(page)).toBe(true);
    expect(site.problems).toEqual([]);
  });

  test('a link in the content opens another page', async ({ page, site }) => {
    await page.goto(`${site.origin}/guides/configuration`);
    await page.getByRole('main').getByRole('link', { name: 'content model', exact: true }).click();
    await expect.poll(() => where(page)).toBe('/docs/content-model');
    await expect(page.locator('main h1').first()).toBeFocused();
    expect(site.problems).toEqual([]);
  });

  test('an anchor on the same page focuses its heading; Back returns', async ({ page, site }) => {
    // The ui README links to its own styles section.
    await page.goto(`${site.origin}/packages/ui`);
    await markDocument(page);
    await page.getByRole('link', { name: 'below' }).click();
    await expect.poll(() => where(page)).toBe('/packages/ui#styles-m4-step-s6');
    await expect(page.locator('[id="styles-m4-step-s6"]')).toBeFocused();
    await page.evaluate(() => {
      history.back();
    });
    await expect.poll(() => where(page)).toBe('/packages/ui');
    expect(await sameDocument(page)).toBe(true);
    expect(site.problems).toEqual([]);
  });
});

test('a path without a page is a 404 from the server', async ({ site }) => {
  const response = await fetch(`${site.origin}/docs/unknown`);
  expect(response.status).toBe(404);
});

test.describe('under the strict CSP', () => {
  test.use({ csp: STRICT_CSP });

  test('pages render and navigate with zero violations', async ({ page, site }) => {
    await page.goto(`${site.origin}/`);
    await expect(page.locator('main h1').first()).toHaveText('YourSearch documentation');
    await page
      .getByRole('navigation', { name: 'Pages' })
      .getByRole('link', { name: 'Theming' })
      .click();
    await expect(page.locator('main h1').first()).toHaveText('Theming');
    await page.goto(`${site.origin}/reference/errors`);
    await expect(page.getByRole('table')).toBeVisible();
    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    expect(site.problems).toEqual([]);
  });
});
