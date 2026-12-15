/**
 * Shared Playwright fixtures for the ui suites (M4 planning review section 11.3).
 *
 * - The test site: the harness page with React 19 at `/` and with React 18.3 at `/react-18`
 *   (the R-15 lane, TD-29 M4-D4), the same page with server-rendered markup to hydrate at
 *   `/hydrate` (S-3), each with the built default styles (dist/styles.css), and with
 *   dist/base.css only at `/base-only`, all built once per run by e2e/global-setup.ts; the
 *   built standalone
 *   runtime at /runtime/; and index artifacts built with core's public API at /search/. It is
 *   served by the M3 fault-injecting server, reused by relative path for tests only (M4-D22).
 * - `reactLane`: the project option choosing the React version ('19' by default).
 * - `app`: the harness page of that lane, loaded from a fresh server per test, with typed
 *   wrappers around `window.harness` and the page's console warnings and errors.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test as base, type Locator, type Page } from '@playwright/test';

import { FaultServer, type SiteFile } from '../../runtime-browser/e2e/server.ts';
import { buildArtifacts, doc } from '../test/site.ts';
import type { LogEntry, MountSpec } from './page/harness.tsx';

export { expect };
export type { LogEntry } from './page/harness.tsx';

const here = dirname(fileURLToPath(import.meta.url));
const standaloneDir = resolve(here, '..', '..', 'runtime-browser', 'dist', 'standalone');
const uiDist = resolve(here, '..', 'dist');

export const MANIFEST_PATH = '/search/manifest.json';

/** The strict policy of the M3 browser example (examples/basic/scripts/serve.ts, T-E2). */
export const STRICT_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "connect-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
export type ReactLane = '18' | '19';

const encoder = new TextEncoder();
const JS = 'text/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';

/**
 * The test page, with the default styles (or base.css only). The icon and the stylesheet are
 * same-origin files, so the strict CSP (img-src and style-src 'self') allows them.
 */
const page = (script: string, ssr?: string, stylesheet = '/styles.css'): SiteFile => ({
  body: encoder.encode(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ui e2e</title>
<link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="${stylesheet}">
<body>
${ssr === undefined ? '' : `<div id="ssr">${ssr}</div>`}
<script type="module" src="${script}"></script>
</body>
</html>
`),
  contentType: 'text/html; charset=utf-8',
});

/**
 * 50 documents about "worker" (types doc and guide, tags alpha and beta) and 10 about
 * "endpoint" (type api, tag beta): enough for paging (page size 10), scrolling, and facets.
 * One more document has a title and text that look like markup (R-8).
 */
export const WORKER_TOTAL = 50;
const artifacts = buildArtifacts(
  [
    ...Array.from({ length: WORKER_TOTAL }, (_, i) =>
      doc(`w${String(i)}`, `worker execution notes number ${String(i)} for the browser runtime`, {
        title: `Worker topic ${String(i)}`,
        type: i % 2 === 0 ? 'doc' : 'guide',
        tags: [i % 3 === 0 ? 'alpha' : 'beta'],
      }),
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      doc(`e${String(i)}`, `endpoint reference page ${String(i)}`, {
        title: `Endpoint ${String(i)}`,
        type: 'api',
        tags: ['beta'],
      }),
    ),
    doc('m0', 'markup <script>window.pwned = 2</script> sample <b>bold</b>', {
      title: '<img src=x onerror="window.pwned = 1"> markup',
      type: 'doc',
      tags: ['alpha'],
    }),
  ],
  { filters: ['type', 'tags'] },
);
/**
 * Release the held response for `path` once its request has reached the server. release()
 * only frees requests already held; one arriving later would be held for good.
 */
export async function releaseWhenHeld(server: FaultServer, path: string): Promise<void> {
  await expect.poll(() => server.requestsFor(path).some((r) => r.outcome === 'pending')).toBe(true);
  server.release(path);
}

/** URL path of the index file (for faults). */
export const INDEX_PATH = `/search/${artifacts.manifest.partitions[0]?.index.path ?? ''}`;

let site: ReadonlyMap<string, SiteFile> | undefined;

/** The files every test server starts with (read once per Playwright worker process). */
function siteFiles(): ReadonlyMap<string, SiteFile> {
  if (site === undefined) {
    // Built by e2e/global-setup.ts.
    const pages = process.env.YOURSEARCH_UI_E2E_PAGES;
    if (pages === undefined) throw new Error('YOURSEARCH_UI_E2E_PAGES is not set (global setup)');
    const read = (name: string): Uint8Array => readFileSync(join(pages, name));
    const ssr = readFileSync(join(pages, 'ssr.html'), 'utf8');
    const files = new Map<string, SiteFile>([
      ['/', page('/e2e/harness-19.js')],
      ['/react-18', page('/e2e/harness-18.js')],
      ['/hydrate', page('/e2e/harness-19.js', ssr)],
      ['/base-only', page('/e2e/harness-19.js', undefined, '/base.css')],
      // The package's built stylesheets (pnpm build).
      ['/styles.css', { body: readFileSync(join(uiDist, 'styles.css')), contentType: CSS }],
      ['/base.css', { body: readFileSync(join(uiDist, 'base.css')), contentType: CSS }],
      [
        '/favicon.svg',
        {
          body: encoder.encode('<svg xmlns="http://www.w3.org/2000/svg"/>'),
          contentType: 'image/svg+xml',
        },
      ],
      ['/e2e/harness-19.js', { body: read('harness-19.js'), contentType: JS }],
      ['/e2e/harness-18.js', { body: read('harness-18.js'), contentType: JS }],
      [
        MANIFEST_PATH,
        { body: encoder.encode(artifacts.manifestText), contentType: 'application/json' },
      ],
    ]);
    for (const [name, text] of artifacts.files) {
      files.set(`/search/${name}`, { body: encoder.encode(text), contentType: 'application/json' });
    }
    for (const name of readdirSync(standaloneDir)) {
      files.set(`/runtime/${name}`, {
        body: readFileSync(join(standaloneDir, name)),
        contentType: name.endsWith('.js') ? JS : 'application/octet-stream',
      });
    }
    site = files;
  }
  return site;
}

/** Typed calls into `window.harness`, plus what the page logged. */
export class UiHarness {
  readonly page: Page;
  readonly origin: string;
  /** Console warnings and errors, and uncaught page errors, in order (HTTP errors excluded). */
  readonly problems: string[] = [];
  /** The browser's console reports of failed HTTP requests (expected in fault tests). */
  readonly httpErrors: string[] = [];

  constructor(page: Page, origin: string) {
    this.page = page;
    this.origin = origin;
    page.on('console', (message) => {
      if (message.type() !== 'warning' && message.type() !== 'error') return;
      const text = message.text();
      if (/Failed to load resource|status of \d{3}|HTTP\/\d/.test(text)) this.httpErrors.push(text);
      else this.problems.push(`${message.type()}: ${text}`);
    });
    page.on('pageerror', (error) => {
      this.problems.push(`pageerror: ${error.message}`);
    });
  }

  /** The `<output>` the search scenario renders the controller state into. */
  get state(): Locator {
    return this.page.getByTestId('state');
  }

  /** Load another page of the test site (for example after setting a fault on it). */
  async open(path: string): Promise<void> {
    await this.page.goto(`${this.origin}${path}`);
    await this.page.waitForFunction(() => 'harness' in window);
  }

  /** The combobox input (inside `scope`, a test id, when given). */
  input(scope?: string): Locator {
    return (scope === undefined ? this.page : this.page.getByTestId(scope)).getByRole('combobox');
  }

  /** The visible options of the listbox (inside `scope` when given). */
  options(scope?: string): Locator {
    return (scope === undefined ? this.page : this.page.getByTestId(scope)).getByRole('option');
  }

  /**
   * Wait until the results of `query` itself are shown: its announcement names it in
   * quotes. Typed key by key on a slow machine, a prefix's results may be shown first, and
   * the final results reset the active option (by design), so a test that moves through the
   * options waits for this first.
   */
  async searched(query: string, scope?: string): Promise<void> {
    const root = scope === undefined ? this.page : this.page.getByTestId(scope);
    await expect(root.getByRole('status')).toContainText(`"${query}"`);
  }

  /** The log entries of one type. */
  async entries<T extends LogEntry['type']>(
    type: T,
  ): Promise<Array<LogEntry & { readonly type: T }>> {
    return (await this.log()).filter((e): e is LogEntry & { readonly type: T } => e.type === type);
  }

  hydrate(): Promise<void> {
    return this.page.evaluate(() => {
      window.harness.hydrate();
    });
  }

  reactVersion(): Promise<string> {
    return this.page.evaluate(() => window.harness.reactVersion);
  }

  mount(spec: MountSpec): Promise<void> {
    return this.page.evaluate((s) => {
      window.harness.mount(s);
    }, spec);
  }

  rerender(times: number): Promise<void> {
    return this.page.evaluate((n) => {
      window.harness.rerender(n);
    }, times);
  }

  remount(): Promise<void> {
    return this.page.evaluate(() => {
      window.harness.remount();
    });
  }

  unmount(): Promise<void> {
    return this.page.evaluate(() => {
      window.harness.unmount();
    });
  }

  setQuery(query: string): Promise<void> {
    return this.page.evaluate((q) => {
      window.harness.setQuery(q);
    }, query);
  }

  log(): Promise<LogEntry[]> {
    return this.page.evaluate(() => [...window.harness.log()]);
  }

  live(): Promise<number[]> {
    return this.page.evaluate(() => window.harness.live());
  }
}

export const test = base.extend<{ reactLane: ReactLane; site: FaultServer; app: UiHarness }>({
  reactLane: ['19', { option: true }],
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure their first argument.
  site: async ({}, use) => {
    const server = await FaultServer.start(siteFiles());
    await use(server);
    await server.close();
  },
  app: async ({ page, site: server, reactLane }, use) => {
    const app = new UiHarness(page, server.origin);
    await page.goto(`${server.origin}${reactLane === '18' ? '/react-18' : '/'}`);
    await page.waitForFunction(() => 'harness' in window);
    // Every test checks that its lane really runs the React it claims.
    const version = await app.reactVersion();
    if (!version.startsWith(reactLane === '18' ? '18.3.' : '19.')) {
      throw new Error(`the React ${reactLane} lane runs React ${version}`);
    }
    await use(app);
  },
});
