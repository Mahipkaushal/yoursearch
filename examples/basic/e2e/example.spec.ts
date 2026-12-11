/**
 * examples/basic in real browsers (planning review section 9.10):
 *
 * - T-E1: the built page from a plain static server (scripts/serve.ts, no extra headers).
 *   The index loads only when the search box gets focus, and then on the Worker path.
 *   Search and suggestions work, highlights are `<mark>` elements around text nodes, text
 *   from the index that looks like markup stays text, every request goes to the page's own
 *   origin, and nothing is logged as an error.
 * - T-E2: the same journey with the strict policy `STRICT_CSP` on every response, the Worker
 *   script included: still the Worker path, and zero violations. Violations are watched as
 *   the document's `securitypolicyviolation` events and as `report-uri` reports (which the
 *   Worker would send too). A deliberate violation at the end shows both detectors work.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test as base, expect, type Page } from '@playwright/test';

import { serve, STRICT_CSP } from '../scripts/serve.ts';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const REPORT_PATH = '/csp-report';

declare global {
  interface Window {
    cspViolations?: string[];
  }
}

interface Example {
  readonly origin: string;
  /** `METHOD /path` for every request the server received. */
  readonly served: string[];
  /** Every URL the browser requested. */
  readonly urls: string[];
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly dialogs: string[];
}

const test = base.extend<{ csp: string; example: Example }>({
  csp: ['', { option: true }],
  example: async ({ csp, page }, use) => {
    const example: Example = {
      origin: '',
      served: [],
      urls: [],
      consoleErrors: [],
      pageErrors: [],
      dialogs: [],
    };
    const server = await serve({
      dir: dist,
      onRequest: (method, path) => example.served.push(`${method} ${path}`),
      ...(csp === '' ? {} : { headers: { 'content-security-policy': csp } }),
    });
    page.on('console', (message) => {
      if (message.type() === 'error') example.consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => example.pageErrors.push(error.message));
    page.on('dialog', (dialog) => {
      example.dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    page.context().on('request', (request) => example.urls.push(request.url()));
    await page.addInitScript(() => {
      const seen: string[] = [];
      window.cspViolations = seen;
      document.addEventListener('securitypolicyviolation', (event) => {
        seen.push(event.effectiveDirective);
      });
    });
    await page.goto(`${server.origin}/`);
    await use({ ...example, origin: server.origin });
    await server.close();
  },
});

const searchRequests = (example: Example): string[] =>
  example.served.filter((entry) => entry.startsWith('GET /search/'));

/** The reader's journey shared by T-E1 and T-E2. */
async function journey(page: Page, example: Example): Promise<void> {
  const status = page.locator('#status');
  const input = page.locator('#q');
  const results = page.locator('#results');

  // preload() on focus: nothing is requested before the search box gets focus.
  await expect(status).toHaveAttribute('data-status', 'idle');
  expect(searchRequests(example)).toEqual([]);
  await input.focus();
  await expect(status).toHaveAttribute('data-status', 'ready');
  await expect(status).toHaveAttribute('data-execution', 'worker');
  await expect(status).toContainText('in a Web Worker');
  await expect(status).toContainText('integrity verified');
  expect(page.workers()).toHaveLength(1);
  expect(searchRequests(example)).toContain('GET /search/manifest.json');

  // Search with text-node highlights.
  await input.fill('worker');
  await expect(page.locator('#summary')).toContainText('for "worker"');
  await expect(results.locator('li.result').first()).toBeVisible();
  const marks = await results.locator('mark').allTextContents();
  expect(marks.length).toBeGreaterThan(0);
  for (const mark of marks) expect(mark.toLowerCase()).toContain('worker');
  expect(searchRequests(example).some((entry) => entry.includes('/search/default.docs.'))).toBe(
    true,
  );

  // Text from the index that looks like markup is shown as text, never parsed.
  await input.fill('untrusted');
  const title = results.locator('li.result .title').first();
  await expect(title).toHaveText('Rendering <b>untrusted</b> text');
  await expect(title.locator('mark')).toHaveText('untrusted');
  await input.fill('onerror');
  await expect(results.locator('.snippet').first()).toContainText('<img src=x onerror=alert(1)>');
  await expect(results.locator('b, img, script')).toHaveCount(0);

  // Suggestions complete the last term; choosing one searches for it.
  await input.fill('deplo');
  const suggestion = page.locator('#suggestions button').first();
  // Wait for this query's suggestions: the previous query's list stays until they arrive.
  await expect(suggestion).toHaveText(/^deplo/);
  const text = await suggestion.textContent();
  await suggestion.click();
  await expect(input).toHaveValue(text ?? '');
  await expect(page.locator('#summary')).toContainText(`for "${text ?? ''}"`);
  await expect(results.locator('li.result').first()).toBeVisible();

  // Same origin only, and nothing went wrong on the way.
  for (const url of example.urls) expect(url.startsWith(`${example.origin}/`), url).toBe(true);
  expect(example.consoleErrors).toEqual([]);
  expect(example.pageErrors).toEqual([]);
  expect(example.dialogs).toEqual([]);
}

test('T-E1: the example works from a plain static server, on the Worker path', async ({
  example,
  page,
}) => {
  await journey(page, example);
});

test.describe('under a strict CSP', () => {
  test.use({ csp: `${STRICT_CSP}; report-uri ${REPORT_PATH}` });

  test('T-E2: the example works under the strict CSP with zero violations', async ({
    example,
    page,
  }) => {
    await journey(page, example);
    // Reports are sent asynchronously: give them time to arrive before counting none.
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    expect(example.served.filter((entry) => entry.endsWith(REPORT_PATH))).toEqual([]);

    // Control: a request to another origin violates connect-src, and both detectors see it.
    await page.evaluate(async () => {
      // Port 59999 is not on the Fetch standard's bad-port list, so CSP is what blocks it.
      await fetch('http://127.0.0.1:59999/blocked').catch(() => undefined);
    });
    await expect.poll(() => page.evaluate(() => window.cspViolations)).toEqual(['connect-src']);
    await expect
      .poll(() => example.served.filter((entry) => entry === `POST ${REPORT_PATH}`).length)
      .toBeGreaterThan(0);
  });
});
