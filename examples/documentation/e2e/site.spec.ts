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
 * - WCAG 1.4.10 reflow: at 320 CSS px no page scrolls sideways (the header, a long heading,
 *   and long inline code in every engine; every page in Chromium).
 * - Under the strict CSP of examples/basic: zero violations.
 */
import type { Page } from '@playwright/test';

import { STRICT_CSP } from '../scripts/serve.ts';
import { expect, markDocument, pages, sameDocument, test, where } from './fixtures.ts';

test.describe('every page, opened directly, shows its title as the first heading', () => {
  test('the site lists 42 pages', () => {
    expect(pages).toHaveLength(42);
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
    await expect.poll(() => where(page)).toBe('/guide/configuration');
    const title = page.locator('main h1').first();
    await expect(title).toHaveText('Configuration reference');
    await expect(title).toBeFocused();
    await expect(nav.getByRole('link', { name: 'Configuration' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await sameDocument(page)).toBe(true);
    expect(site.problems).toEqual([]);
  });

  test('a link in the content opens another page', async ({ page, site }) => {
    await page.goto(`${site.origin}/guide/configuration`);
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
    await expect.poll(() => where(page)).toBe('/packages/ui#styles');
    await expect(page.locator('[id="styles"]')).toBeFocused();
    await page.evaluate(() => {
      history.back();
    });
    await expect.poll(() => where(page)).toBe('/packages/ui');
    expect(await sameDocument(page)).toBe(true);
    expect(site.problems).toEqual([]);
  });
});

test('a path without a page is a 404 that says so and leads back', async ({ page, site }) => {
  const response = await page.goto(`${site.origin}/docs/unknown`);
  expect(response?.status()).toBe(404);
  await expect(page.locator('main h1')).toHaveText('Page not found');
  await page.getByRole('link', { name: 'Go to the start page' }).click();
  await expect.poll(() => where(page)).toBe('/');
  await expect(page.locator('main h1')).toHaveText('YourSearch documentation');
});

test('every page carries the strict policy itself, for hosts without headers', async ({
  page,
  site,
}) => {
  await page.goto(`${site.origin}/`);
  const policy = page.locator('head > meta[http-equiv="Content-Security-Policy"]');
  await expect(policy).toHaveAttribute('content', STRICT_CSP);
  // Before every script and stylesheet: it applies only to what comes after it.
  expect(await policy.evaluate((meta) => meta.previousElementSibling === null)).toBe(true);
});

/**
 * How far the page scrolls sideways, and the text and elements that stick out past its right
 * edge outside any scroll region of their own (a long word overflows its block without
 * widening the block, so text is checked apart from elements).
 */
async function horizontalOverflow(page: Page): Promise<{ px: number; offenders: string[] }> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const inScrollRegion = (element: Element | null): boolean => {
      for (let at = element; at !== null && at !== document.body; at = at.parentElement) {
        if (getComputedStyle(at).overflowX !== 'visible') return true;
      }
      return false;
    };
    const offenders: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width === 0 || box.right <= width + 0.5) continue;
      if (inScrollRegion(node.parentElement)) continue;
      const parent = node.parentElement?.tagName.toLowerCase() ?? '';
      offenders.push(`${parent}: ${(node.textContent ?? '').trim().slice(0, 50)}`);
    }
    for (const element of document.querySelectorAll('body *')) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.right <= width + 0.5) continue;
      if (inScrollRegion(element.parentElement)) continue;
      offenders.push(
        `<${element.tagName.toLowerCase()} class="${element.getAttribute('class') ?? ''}">`,
      );
    }
    return { px: document.documentElement.scrollWidth - width, offenders: offenders.slice(0, 5) };
  });
}

test.describe('WCAG 1.4.10: no horizontal scrolling at 320 CSS px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  // Tables, code blocks, and diagrams scroll in their own regions; the page itself must not.
  test('the header, a long heading, and long inline code fit, in every engine', async ({
    page,
    site,
  }) => {
    for (const route of ['/', '/docs/technical-decisions', '/packages/runtime-browser']) {
      await page.goto(`${site.origin}${route}`);
      await expect(page.locator('main h1').first()).toBeVisible();
      // The wordmark is visually hidden at this width; the link keeps its name.
      await expect(page.locator('a.site-title')).toHaveAccessibleName('YourSearch');
      const overflow = await horizontalOverflow(page);
      expect(overflow.px, `${route}: ${overflow.offenders.join(' | ')}`).toBeLessThanOrEqual(0);
    }
  });

  test.describe('every page', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'a content check: one engine');
    for (const entry of pages) {
      test(entry.route, async ({ page, site }) => {
        await page.goto(`${site.origin}${entry.route}`);
        await expect(page.locator('main h1').first()).toHaveText(entry.title);
        const overflow = await horizontalOverflow(page);
        expect(overflow.px, overflow.offenders.join(' | ')).toBeLessThanOrEqual(0);
      });
    }
  });
});

test.describe('under the strict CSP', () => {
  test.use({ csp: STRICT_CSP });

  test('pages render and navigate with zero violations', async ({ page, site }) => {
    await page.goto(`${site.origin}/`);
    await expect(page.locator('main h1').first()).toHaveText('YourSearch documentation');
    await page
      .getByRole('navigation', { name: 'Pages' })
      .getByRole('link', { name: 'Styling and theming' })
      .click();
    await expect(page.locator('main h1').first()).toHaveText('Styling and theming');
    await page.goto(`${site.origin}/reference/errors`);
    await expect(page.getByRole('table')).toBeVisible();
    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    expect(site.problems).toEqual([]);
  });
});
