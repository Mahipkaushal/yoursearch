/**
 * The Playwright fixture of examples/documentation: the built site (dist/, from the global
 * setup) served by its own static server (scripts/serve.ts) for each test, with the
 * problems, requests, and CSP violations the test should see.
 *
 * Options: `csp` sends that Content-Security-Policy with every response ('' for none);
 * `faults` turns on the server's development fault switch (`?fault=index-404`).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test as base, type Locator, type Page } from '@playwright/test';

import type { PageIndexEntry } from '../src/page-data.ts';
import { serve } from '../scripts/serve.ts';

export { expect } from '@playwright/test';

export const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

/** The site's pages, as scripts/build-pages.ts listed them. */
export const pages = JSON.parse(
  readFileSync(join(dist, 'pages', 'site.json'), 'utf8'),
) as PageIndexEntry[];

declare global {
  interface Window {
    cspViolations?: string[];
    loadMarker?: string;
    focusLog?: string[];
  }
}

export interface Site {
  readonly origin: string;
  /** Console errors and warnings, and uncaught exceptions. */
  readonly problems: string[];
  /** `METHOD /path` for every request the server received. */
  readonly served: string[];
  /** Every URL the browser requested, from pages and workers. */
  readonly urls: string[];
}

export const test = base.extend<{ csp: string; faults: boolean; site: Site }>({
  csp: ['', { option: true }],
  faults: [false, { option: true }],
  site: async ({ csp, faults, page }, use) => {
    const site: Site = { origin: '', problems: [], served: [], urls: [] };
    const server = await serve({
      dir: dist,
      faults,
      onRequest: (method, path) => site.served.push(`${method} ${path}`),
      ...(csp === '' ? {} : { headers: { 'content-security-policy': csp } }),
    });
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') {
        site.problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => site.problems.push(`pageerror: ${error.message}`));
    page.context().on('request', (request) => site.urls.push(request.url()));
    await page.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.cspViolations?.push(`${event.effectiveDirective} ${event.blockedURI}`);
      });
    });
    await use({ ...site, origin: server.origin });
    await server.close();
  },
});

/** The page's own location (pushState and Back are same-document navigations). */
export const where = (page: Page): Promise<string> =>
  page.evaluate(() => `${location.pathname}${location.hash}`);

/** Requests for the search index (manifest and artifacts) that the server received. */
export const searchRequests = (site: Site): string[] =>
  site.served.filter((entry) => entry.startsWith('GET /search/'));

/** Mark the current document, to tell a same-document navigation from a reload. */
export async function markDocument(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.loadMarker = 'same document';
  });
}

export const sameDocument = async (page: Page): Promise<boolean> =>
  (await page.evaluate(() => window.loadMarker)) === 'same document';

export const dialogOf = (page: Page): Locator => page.getByRole('dialog', { name: 'Search' });
export const inputOf = (page: Page): Locator => dialogOf(page).getByRole('combobox');
export const optionsOf = (page: Page): Locator => dialogOf(page).getByRole('option');
export const footerStatus = (page: Page): Locator =>
  page.locator('.site-footer [data-search-status]');
