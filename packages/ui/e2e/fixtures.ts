/**
 * Shared Playwright fixtures for the ui suites (M4 planning review section 11.3).
 *
 * - The test site: the harness page bundled with React 19 at `/` and with React 18.3 at
 *   `/react-18` (the R-15 lane, TD-29 M4-D4), the built standalone runtime at /runtime/, and
 *   index artifacts built with core's public API at /search/. It is served by the M3
 *   fault-injecting server, reused by relative path for tests only (M4-D22).
 * - `reactLane`: the project option choosing the React version ('19' by default).
 * - `app`: the harness page of that lane, loaded from a fresh server per test, with typed
 *   wrappers around `window.harness` and the page's console warnings and errors.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test as base, type Locator, type Page } from '@playwright/test';
import * as esbuild from 'esbuild';

import { FaultServer, type SiteFile } from '../../runtime-browser/e2e/server.ts';
import { buildArtifacts, doc } from '../test/site.ts';
import type { LogEntry, MountSpec } from './page/harness.tsx';

export { expect } from '@playwright/test';
export type { LogEntry } from './page/harness.tsx';

const here = dirname(fileURLToPath(import.meta.url));
const standaloneDir = resolve(here, '..', '..', 'runtime-browser', 'dist', 'standalone');
/** The test-only workspace project that holds React 18.3 (e2e/react-18/package.json). */
const react18Dir = join(here, 'react-18');

export const MANIFEST_PATH = '/search/manifest.json';
export type ReactLane = '18' | '19';

const encoder = new TextEncoder();
const JS = 'text/javascript; charset=utf-8';

const page = (script: string): SiteFile => ({
  body: encoder.encode(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>ui e2e</title>
<link rel="icon" href="data:,">
<body>
<script type="module" src="${script}"></script>
</body>
</html>
`),
  contentType: 'text/html; charset=utf-8',
});

/**
 * Resolve react and react-dom (and their subpaths, also when react-dom imports react) from
 * the React 18.3 project instead of packages/ui's React 19.
 */
const react18: esbuild.Plugin = {
  name: 'react-18-lane',
  setup(build) {
    build.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, async (args) => {
      if (args.pluginData === 'react-18-lane') return undefined;
      const resolved = await build.resolve(args.path, {
        kind: args.kind,
        resolveDir: react18Dir,
        pluginData: 'react-18-lane',
      });
      return resolved.errors.length > 0 ? { errors: resolved.errors } : { path: resolved.path };
    });
  },
};

/** The harness bundle of `lane`, checked to contain exactly one React version. */
async function bundle(lane: ReactLane): Promise<SiteFile> {
  const result = await esbuild.build({
    entryPoints: [join(here, 'page', 'harness.tsx')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    // Development React: StrictMode replays effects only in development builds.
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: lane === '18' ? [react18] : [],
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
  const reactInputs = Object.keys(result.metafile.inputs).filter((path) =>
    /[\\/]react(-dom)?@/.test(path),
  );
  const wanted = lane === '18' ? /@18\.3\.1[\\/_]/ : /@19\.\d+\.\d+[\\/_]/;
  const foreign = reactInputs.filter((path) => !wanted.test(path));
  if (reactInputs.length === 0 || foreign.length > 0) {
    throw new Error(`the React ${lane} bundle mixes React versions: ${foreign.join(', ')}`);
  }
  const [output] = result.outputFiles;
  if (output === undefined) throw new Error('esbuild wrote no output');
  return { body: output.contents, contentType: JS };
}

const PADDING = ' filler'.repeat(40);
const artifacts = buildArtifacts(
  [
    doc('d1', `worker execution in the browser${PADDING}`),
    doc('d2', `worker fallback on the main thread${PADDING}`),
    doc('d3', `latest wins scheduling for the worker${PADDING}`),
    doc('d4', `documentation site search${PADDING}`),
  ],
  { filters: ['type'] },
);

let site: Promise<ReadonlyMap<string, SiteFile>> | undefined;

/** The files every test server starts with (built once per Playwright worker process). */
function siteFiles(): Promise<ReadonlyMap<string, SiteFile>> {
  site ??= (async () => {
    const [react19, react18Bundle] = await Promise.all([bundle('19'), bundle('18')]);
    const files = new Map<string, SiteFile>([
      ['/', page('/e2e/harness-19.js')],
      ['/react-18', page('/e2e/harness-18.js')],
      ['/e2e/harness-19.js', react19],
      ['/e2e/harness-18.js', react18Bundle],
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
    return files;
  })();
  return site;
}

/** Typed calls into `window.harness`, plus what the page logged. */
export class UiHarness {
  readonly page: Page;
  /** Console warnings and errors, and uncaught page errors, in order. */
  readonly problems: string[] = [];

  constructor(page: Page) {
    this.page = page;
    page.on('console', (message) => {
      if (message.type() === 'warning' || message.type() === 'error') {
        this.problems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on('pageerror', (error) => {
      this.problems.push(`pageerror: ${error.message}`);
    });
  }

  /** The `<output>` the search scenario renders the controller state into. */
  get state(): Locator {
    return this.page.getByTestId('state');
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
    const server = await FaultServer.start(await siteFiles());
    await use(server);
    await server.close();
  },
  app: async ({ page, site: server, reactLane }, use) => {
    const app = new UiHarness(page);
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
