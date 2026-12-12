/**
 * Shared Playwright fixtures for the runtime-browser suites.
 *
 * - `site`: a fresh fault-injecting server per test (e2e/server.ts) serving the test page,
 *   the built standalone runtime (dist/standalone, as `pnpm build` wrote it) at /runtime/,
 *   the CLI-built fixture artifacts (e2e/global-setup.ts) at /search/, and the page scripts
 *   at /e2e/.
 * - `harness`: the page loaded from that server, with typed wrappers around
 *   `window.harness` (e2e/page/harness.ts).
 * - `remote`: a second fault-injecting server on another port (another origin) that allows
 *   CORS, serving the same site. Started only by tests that use it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test as base, type Page } from '@playwright/test';
import type { IndexManifest, SearchRequest, SuggestRequest } from '@yoursearch/core';
import * as esbuild from 'esbuild';

import type { ClientSpec, Kind, Outcome } from './page/harness.ts';
import { FaultServer, type SiteFile } from './server.ts';

export { expect } from '@playwright/test';
export type { ClientSpec, ErrorInfo, Outcome } from './page/harness.ts';

const here = dirname(fileURLToPath(import.meta.url));
const standaloneDir = resolve(here, '..', 'dist', 'standalone');

export const MANIFEST_PATH = '/search/manifest.json';
export const WORKER_PATH = '/runtime/worker.js';
/** The test Worker (e2e/page/test-worker.ts): the real Worker plus one injected fault. */
export type TestWorkerMode = 'crash-on-search' | 'stale-hello' | 'digest-throws';
export const testWorker = (mode: TestWorkerMode): string => `/e2e/test-worker.js?mode=${mode}`;
/** The stale test Worker requests this path if it ever receives `init` (T-W8). */
export const STALE_INIT_BEACON = '/e2e/stale-worker-received-init';
export const artifactPath = (name: string): string => `/search/${name}`;

/** The CLI-built artifacts of this run. */
export interface Fixture {
  readonly dir: string;
  readonly manifest: IndexManifest;
  readonly files: ReadonlyMap<string, Uint8Array>;
  /** URL path of the index file. */
  readonly indexPath: string;
  /** URL paths of the document-store chunks, in manifest order. */
  readonly chunkPaths: readonly string[];
}

function loadFixture(variable: string): Fixture {
  const dir = process.env[variable];
  if (dir === undefined) throw new Error(`${variable} is not set (global setup)`);
  const files = new Map(readdirSync(dir).map((name) => [name, readFileSync(join(dir, name))]));
  const manifestBytes = files.get('manifest.json');
  if (manifestBytes === undefined) throw new Error(`no manifest.json in ${dir}`);
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as IndexManifest;
  const [partition] = manifest.partitions;
  if (partition === undefined) throw new Error('the fixture manifest has no partition');
  return {
    dir,
    manifest,
    files,
    indexPath: artifactPath(partition.index.path),
    chunkPaths: partition.docStore.chunks.map((c) => artifactPath(c.path)),
  };
}

/** Build N: what the test site serves at /search/. */
export const fixture: Fixture = loadFixture('YOURSEARCH_E2E_ARTIFACTS');
/** Build N+1: the next deploy (same content, another `buildId`, other file names). */
export const nextFixture: Fixture = loadFixture('YOURSEARCH_E2E_ARTIFACTS_NEXT');

/** The bytes of an artifact of `build`, by URL path (for example `fixture.indexPath`). */
export function artifactBytes(build: Fixture, path: string): Uint8Array {
  const bytes = build.files.get(path.slice('/search/'.length));
  if (bytes === undefined) throw new Error(`no artifact ${path}`);
  return bytes;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.html': 'text/html; charset=utf-8',
};
export const contentType = (name: string): string =>
  CONTENT_TYPES[extname(name)] ?? 'application/octet-stream';
const encoder = new TextEncoder();

const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>runtime-browser e2e</title>
<link rel="icon" href="data:,">
<script type="module" src="/e2e/harness.js"></script>
</html>
`;

/** A page script, with its TypeScript types stripped (no bundling: imports stay as written). */
function pageScript(name: string): SiteFile {
  const source = readFileSync(join(here, 'page', `${name}.ts`), 'utf8');
  const { code } = esbuild.transformSync(source, {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
    sourcefile: `${name}.ts`,
  });
  return { body: encoder.encode(code), contentType: contentType('page.js') };
}

/** Upload every file of `build` to /search/, the manifest last, as a deploy would. */
export function deploy(server: FaultServer, build: Fixture): void {
  for (const [name, body] of build.files) {
    if (name !== 'manifest.json') {
      server.put(artifactPath(name), { body, contentType: contentType(name) });
    }
  }
  const manifest = artifactBytes(build, MANIFEST_PATH);
  server.put(MANIFEST_PATH, { body: manifest, contentType: contentType('manifest.json') });
}

/** Delete the index and chunk files of `build` from /search/. */
export function removeArtifacts(server: FaultServer, build: Fixture): void {
  for (const path of [build.indexPath, ...build.chunkPaths]) server.remove(path);
}

let site: ReadonlyMap<string, SiteFile> | undefined;

/** The files every test server starts with (built once per Playwright worker process). */
export function siteFiles(): ReadonlyMap<string, SiteFile> {
  if (site !== undefined) return site;
  const files = new Map<string, SiteFile>();
  files.set('/', { body: encoder.encode(PAGE), contentType: contentType('index.html') });
  files.set('/e2e/harness.js', pageScript('harness'));
  files.set('/e2e/test-worker.js', pageScript('test-worker'));
  for (const name of readdirSync(standaloneDir)) {
    files.set(`/runtime/${name}`, {
      body: readFileSync(join(standaloneDir, name)),
      contentType: contentType(name),
    });
  }
  for (const [name, body] of fixture.files) {
    files.set(artifactPath(name), { body, contentType: contentType(name) });
  }
  site = files;
  return site;
}

/** The two execution modes, as client specs over the fixture manifest. */
export const MODES = [
  { name: 'worker', spec: { manifestUrl: MANIFEST_PATH } },
  { name: 'main-thread', spec: { manifestUrl: MANIFEST_PATH, worker: false } },
] as const satisfies ReadonlyArray<{ name: string; spec: ClientSpec }>;

export type ModeName = (typeof MODES)[number]['name'];

type Request<K extends Kind> = K extends 'search' ? SearchRequest : SuggestRequest;

/** Typed calls into `window.harness`. */
export class HarnessPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  create(spec: ClientSpec): Promise<number> {
    return this.page.evaluate((s) => window.harness.create(s), spec);
  }

  state(id: number): Promise<unknown> {
    return this.page.evaluate((i) => window.harness.state(i), id);
  }

  /** The `status` of every state published so far, with repeats collapsed. */
  async statuses(id: number): Promise<string[]> {
    const states = await this.page.evaluate((i) => window.harness.states(i), id);
    const out: string[] = [];
    for (const { status } of states) if (out.at(-1) !== status) out.push(status);
    return out;
  }

  status(id: number): Promise<string> {
    return this.page.evaluate((i) => window.harness.state(i).status, id);
  }

  async waitForStatus(id: number, status: 'ready' | 'error' | 'loading'): Promise<unknown> {
    await this.page.waitForFunction(([i, s]) => window.harness.state(i).status === s, [
      id,
      status,
    ] as const);
    return this.state(id);
  }

  preload(id: number): Promise<void> {
    return this.page.evaluate((i) => window.harness.preload(i), id);
  }

  /** Start loading without waiting for the attempt to settle. */
  beginPreload(id: number): Promise<void> {
    return this.page.evaluate((i) => {
      void window.harness.preload(i);
    }, id);
  }

  destroy(id: number): Promise<void> {
    return this.page.evaluate((i) => {
      window.harness.destroy(i);
    }, id);
  }

  run<K extends Kind>(id: number, kind: K, request: Request<K>): Promise<Outcome> {
    return this.page.evaluate(([i, k, r]) => window.harness.run(i, k, r), [
      id,
      kind,
      request,
    ] as const);
  }

  start<K extends Kind>(
    id: number,
    kind: K,
    request: Request<K>,
    withSignal = false,
  ): Promise<number> {
    return this.page.evaluate(([i, k, r, s]) => window.harness.start(i, k, r, s), [
      id,
      kind,
      request,
      withSignal,
    ] as const);
  }

  abort(opId: number): Promise<void> {
    return this.page.evaluate((o) => {
      window.harness.abort(o);
    }, opId);
  }

  settled(opId: number): Promise<Outcome> {
    return this.page.evaluate((o) => window.harness.settled(o), opId);
  }

  isSettled(opId: number): Promise<boolean> {
    return this.page.evaluate((o) => window.harness.isSettled(o), opId);
  }

  factoryCalls(id: number): Promise<number> {
    return this.page.evaluate((i) => window.harness.factoryCalls(i), id);
  }

  notifiedAfterDestroy(id: number): Promise<number> {
    return this.page.evaluate((i) => window.harness.notifiedAfterDestroy(i), id);
  }

  clientErrorClassId(): Promise<number> {
    return this.page.evaluate(() => window.harness.clientErrorClassId());
  }

  /** `securitypolicyviolation` events the document received, in order. */
  cspViolations(): Promise<ReturnType<typeof window.harness.cspViolations>> {
    return this.page.evaluate(() => window.harness.cspViolations());
  }

  /** Reload the page (for example after changing its response headers). */
  async reload(): Promise<void> {
    await this.page.reload();
    await this.page.waitForFunction(() => 'harness' in window);
  }
}

export const test = base.extend<{ site: FaultServer; harness: HarnessPage; remote: FaultServer }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure their first argument.
  site: async ({}, use) => {
    const server = await FaultServer.start(siteFiles());
    await use(server);
    await server.close();
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure their first argument.
  remote: async ({}, use) => {
    const server = await FaultServer.start(siteFiles(), { cors: true });
    await use(server);
    await server.close();
  },
  harness: async ({ page, site: server }, use) => {
    await page.goto(`${server.origin}/`);
    await page.waitForFunction(() => 'harness' in window);
    await use(new HarnessPage(page));
  },
});
