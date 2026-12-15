/**
 * examples/documentation in real browsers, before search is added (M4 step S8):
 *
 * - Every page renders: each route of public/pages/site.json, opened directly through its
 *   route shell, shows its title as the first heading, with no console errors.
 * - DOC-9 (without search): a deep link with a heading anchor renders the page, scrolls to
 *   the heading, and focuses it.
 * - The router: links to pages of the site navigate without reloading, focus moves to the
 *   page's first heading (or the linked heading), and Back works.
 * - Under the strict CSP of examples/basic: zero violations.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test as base, expect, type Page } from '@playwright/test';

import type { PageIndexEntry } from '../src/page-data.ts';
import { serve, STRICT_CSP } from '../scripts/serve.ts';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const pages = JSON.parse(
  readFileSync(join(dist, 'pages', 'site.json'), 'utf8'),
) as PageIndexEntry[];

declare global {
  interface Window {
    cspViolations?: string[];
    loadMarker?: string;
  }
}

interface Site {
  readonly origin: string;
  readonly problems: string[];
}

/** The page's own location (pushState and Back are same-document navigations). */
const where = (page: Page): Promise<string> =>
  page.evaluate(() => `${location.pathname}${location.hash}`);

const test = base.extend<{ csp: boolean; site: Site }>({
  csp: [false, { option: true }],
  site: async ({ csp, page }, use) => {
    const server = await serve({
      dir: dist,
      ...(csp ? { headers: { 'content-security-policy': STRICT_CSP } } : {}),
    });
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    await page.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.cspViolations?.push(`${event.effectiveDirective} ${event.blockedURI}`);
      });
    });
    await use({ origin: server.origin, problems });
    await server.close();
  },
});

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
    await page.evaluate(() => {
      window.loadMarker = 'same document';
    });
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
    expect(await page.evaluate(() => window.loadMarker)).toBe('same document');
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
    await page.evaluate(() => {
      window.loadMarker = 'same document';
    });
    await page.getByRole('link', { name: 'below' }).click();
    await expect.poll(() => where(page)).toBe('/packages/ui#styles-m4-step-s6');
    await expect(page.locator('[id="styles-m4-step-s6"]')).toBeFocused();
    await page.evaluate(() => {
      history.back();
    });
    await expect.poll(() => where(page)).toBe('/packages/ui');
    expect(await page.evaluate(() => window.loadMarker)).toBe('same document');
    expect(site.problems).toEqual([]);
  });
});

test('a path without a page is a 404 from the server', async ({ site }) => {
  const response = await fetch(`${site.origin}/docs/unknown`);
  expect(response.status).toBe(404);
});

test.describe('under the strict CSP', () => {
  test.use({ csp: true });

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
