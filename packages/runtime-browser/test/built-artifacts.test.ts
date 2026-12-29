/**
 * Tests against the built package, not the sources (S7; T-B2 to T-B4): the files `pnpm build`
 * writes to packages/runtime-browser/dist, the published file list and exports, the
 * `sideEffects` declaration, the generated runtime version, the self-contained Worker run in
 * a real worker thread over real HTTP, and the code-split main-thread fallback.
 *
 * Needs `pnpm build` first (as `pnpm verify` and CI run it). Bundle sizes are not gated
 * here: the authoritative size check is `pnpm bundle-size` in the Ubuntu Node 24 CI job (T5).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { Worker as ThreadWorker } from 'node:worker_threads';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  BUDGETS,
  bundleConsumer,
  bundleRuntimeBrowser,
  classifyClient,
  containsMiniSearch,
  DIST_DIR,
  measure,
  miniSearchBanner,
  miniSearchPackage,
  scan,
  scanConsumer,
} from '../../../scripts/build-runtime-browser.ts';
import {
  runtimeId,
  runtimeVersionSource,
  RUNTIME_VERSION_FILE,
} from '../../../scripts/generate-versions.ts';
import type * as PublicApiModule from '../src/index.ts';
import { RUNTIME } from '../src/protocol.ts';
import { buildArtifacts, doc, must, type Artifacts } from './helpers.ts';

type PublicApi = typeof PublicApiModule;

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = resolve(here, '..');
const dist = join(pkgDir, 'dist');
const REPO_ROOT = resolve(pkgDir, '..', '..');
const toPosix = (path: string): string => path.split(sep).join('/');

/** Every .js file under `dir`, relative to it, with forward slashes. */
function jsFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.js'))
    .map(toPosix)
    .sort();
}

beforeAll(() => {
  if (!existsSync(join(dist, 'worker.js')) || !existsSync(join(dist, 'standalone', 'client.js'))) {
    throw new Error('packages/runtime-browser/dist is not built: run `pnpm build` first');
  }
});

describe('package metadata and published files', () => {
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
    exports: Record<string, unknown>;
    sideEffects: unknown;
  };

  it('exports ./worker as the built, self-contained Worker', () => {
    expect(manifest.exports['./worker']).toBe('./dist/worker.js');
    const require = createRequire(join(pkgDir, 'package.json'));
    // Self-reference through the package's own exports map.
    const resolved = require.resolve('@yoursearch/runtime-browser/worker');
    expect(resolved).toBe(join(dist, 'worker.js'));
    const code = readFileSync(resolved, 'utf8');
    expect(code).not.toMatch(/\bimport\s*[({"'\w*]|\bexport\s*[{*\w]/);
  });

  it('resolves every export target to a built file', () => {
    const require = createRequire(join(pkgDir, 'package.json'));
    expect(require.resolve('@yoursearch/runtime-browser')).toBe(join(dist, 'index.js'));
    expect(existsSync(join(dist, 'index.d.ts'))).toBe(true);
  });

  it('declares side effects only for the two Worker files, which exist', () => {
    expect(manifest.sideEffects).toEqual(['./dist/worker.js', './dist/standalone/worker.js']);
    for (const file of manifest.sideEffects as string[]) {
      expect(existsSync(join(pkgDir, file))).toBe(true);
    }
  });

  it('publishes the Worker, the tsc output, and every standalone file (npm pack)', () => {
    const npm = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: pkgDir,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    expect(npm.status, npm.stderr).toBe(0);
    const [packed] = JSON.parse(npm.stdout) as Array<{ files: Array<{ path: string }> }>;
    const files = new Set(must(packed).files.map((f) => f.path));
    for (const file of [
      'package.json',
      'dist/worker.js',
      'dist/index.js',
      'dist/index.d.ts',
      'dist/client.js',
      'dist/executor/local-executor.js',
      ...jsFiles(join(dist, 'standalone')).map((f) => `dist/standalone/${f}`),
    ]) {
      expect(files, file).toContain(file);
    }
    expect(files).not.toContain('dist/worker.d.ts');
    expect([...files].filter((f) => f.startsWith('src/') || f.startsWith('test/'))).toEqual([]);
  });

  it('leaves the Worker out of the tsc output: dist/worker.js is the esbuild bundle', () => {
    expect(existsSync(join(dist, 'worker.d.ts'))).toBe(false);
    expect(readFileSync(join(dist, 'worker.js'))).toEqual(
      readFileSync(join(dist, 'standalone', 'worker.js')),
    );
  });
});

describe('MiniSearch licence notice (M5 S2)', () => {
  it('starts every shipped bundle that contains MiniSearch, and no other bundle', async () => {
    const banner = miniSearchBanner();
    expect(banner).toMatch(
      /^\/\*! MiniSearch 7\.2\.0 \| Copyright 2022 Luca Ongaro \| MIT License/,
    );
    const dir = mkdtempSync(join(tmpdir(), 'ys-notice-'));
    try {
      const built = await bundleRuntimeBrowser(dir);
      const withEngine: string[] = [];
      for (const meta of [built.worker, built.client]) {
        for (const output of Object.keys(meta.outputs).filter((o) => o.endsWith('.js'))) {
          const file = toPosix(relative(dir, resolve(REPO_ROOT, output)));
          const code = readFileSync(join(dist, file), 'utf8');
          if (containsMiniSearch(meta, output)) {
            withEngine.push(file);
            expect(code.startsWith(banner), file).toBe(true);
          } else {
            expect(code, file).not.toContain('MiniSearch 7.2.0 | Copyright');
          }
        }
      }
      // The Worker and the lazy main-thread fallback carry the engine; the client does not.
      expect(withEngine.sort()).toEqual(
        [
          'worker.js',
          ...jsFiles(join(dist, 'standalone'))
            .filter((f) => f.startsWith('local-executor-'))
            .map((f) => `standalone/${f}`),
        ].sort(),
      );
      expect(readFileSync(join(dist, 'standalone', 'worker.js'), 'utf8').startsWith(banner)).toBe(
        true,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ships the complete MIT licence text and copyright notice in THIRD_PARTY_NOTICES.md', () => {
    const { version, license } = miniSearchPackage();
    const notices = readFileSync(join(pkgDir, 'THIRD_PARTY_NOTICES.md'), 'utf8').replaceAll(
      '\r\n',
      '\n',
    );
    expect(notices).toContain(`## MiniSearch ${version}`);
    expect(notices).toContain(license.replaceAll('\r\n', '\n').trimEnd());
    expect(license).toMatch(/^Copyright 2022 Luca Ongaro/);
    expect(license).toContain('The above copyright notice and this permission notice shall be');
    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
      files: string[];
    };
    expect(manifest.files).toContain('THIRD_PARTY_NOTICES.md');
  });
});

describe('import-time side effects match the sideEffects declaration', () => {
  it('importing every module but the Worker changes no global', async () => {
    const modules = jsFiles(dist).filter((f) => !f.endsWith('worker.js'));
    expect(modules).toContain('index.js');
    expect(modules).toContain('standalone/client.js');
    const before = Object.getOwnPropertyNames(globalThis).sort();
    for (const file of modules) await import(pathToFileURL(join(dist, file)).href);
    expect(Object.getOwnPropertyNames(globalThis).sort()).toEqual(before);
  });

  it('evaluating the Worker serves the protocol at once: it posts hello', () => {
    const posted: unknown[] = [];
    const listeners: string[] = [];
    runInNewContext(readFileSync(join(dist, 'worker.js'), 'utf8'), {
      postMessage: (message: unknown) => posted.push(message),
      addEventListener: (type: string) => listeners.push(type),
    });
    expect(posted).toEqual([{ v: 1, type: 'hello', protocol: 1, runtime: RUNTIME }]);
    expect(listeners).toEqual(['message']);
  });
});

describe('generated runtime version', () => {
  it('matches package.json', () => {
    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
      name: string;
      version: string;
    };
    expect(runtimeId()).toBe(`${manifest.name}@${manifest.version}`);
    expect(readFileSync(RUNTIME_VERSION_FILE, 'utf8')).toBe(runtimeVersionSource(runtimeId()));
    expect(RUNTIME).toBe(runtimeId());
  });

  it('is the same in the Worker, the standalone client, and the tsc output', () => {
    const literal = `"${runtimeId()}"`;
    expect(readFileSync(join(dist, 'worker.js'), 'utf8')).toContain(literal);
    expect(readFileSync(join(dist, 'standalone', 'client.js'), 'utf8')).toContain(literal);
    expect(readFileSync(join(dist, 'runtime-version.js'), 'utf8')).toContain(`'${runtimeId()}'`);
  });
});

describe('bundle scans and determinism (T-B2, T-B3, T-B4)', () => {
  it('two builds are byte-identical, and neither has forbidden content', async () => {
    const dirs = [mkdtempSync(join(tmpdir(), 'ys-b4-')), mkdtempSync(join(tmpdir(), 'ys-b4-'))];
    try {
      const builds = [];
      for (const dir of dirs) builds.push(await bundleRuntimeBrowser(dir));
      for (const built of builds) expect(scan(built)).toEqual([]);
      const [a, b] = dirs.map((dir) => jsFiles(dir));
      expect(a).toEqual(b);
      for (const file of must(a)) {
        expect(readFileSync(join(must(dirs[0]), file)), file).toEqual(
          readFileSync(join(must(dirs[1]), file)),
        );
      }
      // The build in dist (from `pnpm build`) is the same as a fresh one.
      expect(a).toEqual(
        jsFiles(dist).filter((f) => f === 'worker.js' || f.startsWith('standalone/')),
      );
      for (const file of must(a)) {
        expect(readFileSync(join(dist, file)), file).toEqual(
          readFileSync(join(must(dirs[0]), file)),
        );
      }
    } finally {
      for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the bundler-consumer build of dist/index.js is measured, budgeted, and scanned', async () => {
    const consumer = await bundleConsumer();
    expect(scanConsumer(consumer)).toEqual([]);
    // The fallback stays a lazy chunk for bundler consumers too.
    const { initial, fallback } = classifyClient(consumer.meta, 'dist/index.js');
    expect(initial.length).toBeGreaterThan(0);
    expect(fallback.length).toBeGreaterThan(0);
    const dir = mkdtempSync(join(tmpdir(), 'ys-consumer-'));
    try {
      const report = measure(await bundleRuntimeBrowser(dir), consumer);
      const group = report.groups.find(
        (g) => g.name === 'consumer initial (dist/index.js bundled)',
      );
      expect(group?.budget).toBe(BUDGETS.clientInitial);
      expect(group?.files.map((f) => f.file)).toEqual(
        initial.map((o) => `bundler-consumer/${o.split('/').at(-1) ?? ''}`),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // Measured in memory only: nothing is written next to the package output.
    expect(existsSync(join(DIST_DIR, 'bundler-consumer'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------
// End to end: the built client, the built Worker in a worker thread, and real HTTP.
// ---------------------------------------------------------------------------------------

const site: Artifacts = buildArtifacts(
  Array.from({ length: 24 }, (_, i) =>
    doc(`d${String(i).padStart(2, '0')}`, {
      title: `Topic ${i}`,
      content: `Words ${i} about unique${i} search and shared terms.`,
    }),
  ),
  { filters: ['type'], docStore: { chunkTargetBytes: 1024 } },
);

let server: Server;
let manifestUrl: string;
const requested: string[] = [];
let built: PublicApi;

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    requested.push(path);
    const name = path.replace(/^\/search\//, '');
    const body = name === 'manifest.json' ? site.manifestText : site.files.get(name);
    if (!path.startsWith('/search/') || body === undefined) {
      response.writeHead(404).end('not found');
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(body);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  manifestUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/search/manifest.json`;
  built = (await import(pathToFileURL(join(dist, 'standalone', 'client.js')).href)) as PublicApi;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
});

/**
 * The built standalone Worker in a Node worker thread, behind the part of the Web Worker
 * interface the client uses. A small bootstrap gives the thread a Web-Worker-like global
 * scope (`postMessage`, `addEventListener('message')`), then imports the built file.
 */
class ThreadWorkerAdapter {
  terminated = false;
  private readonly thread: ThreadWorker;
  private readonly wrapped = new Map<(event: Event) => void, (value: unknown) => void>();

  constructor(file: string) {
    this.thread = new ThreadWorker(
      [
        "const { parentPort, workerData } = require('node:worker_threads');",
        'globalThis.postMessage = (message) => parentPort.postMessage(message);',
        'globalThis.addEventListener = (type, listener) => {',
        "  if (type === 'message') parentPort.on('message', (data) => listener({ data }));",
        '};',
        'import(workerData.url);',
      ].join('\n'),
      { eval: true, workerData: { url: pathToFileURL(file).href } },
    );
  }

  postMessage(message: unknown): void {
    this.thread.postMessage(message);
  }

  addEventListener(type: 'message' | 'messageerror' | 'error', listener: (event: Event) => void) {
    const wrapped =
      type === 'error'
        ? (error: unknown) => {
            listener({ message: (error as Error).message } as unknown as Event);
          }
        : (data: unknown) => {
            listener({ data } as unknown as Event);
          };
    this.wrapped.set(listener, wrapped);
    this.thread.on(type, wrapped);
  }

  removeEventListener(type: 'message' | 'messageerror' | 'error', listener: (e: Event) => void) {
    const wrapped = this.wrapped.get(listener);
    if (wrapped !== undefined) this.thread.off(type, wrapped);
  }

  terminate(): void {
    this.terminated = true;
    void this.thread.terminate();
  }
}

const QUERIES = ['unique7', 'shared terms', 'topic', 'words 1'];

async function responses(client: ReturnType<PublicApi['createSearchClient']>) {
  const searches = [];
  for (const q of QUERIES) searches.push(await client.search({ q }));
  return { searches, suggest: await client.suggest({ q: 'uniq' }) };
}

describe('built Worker, end to end over HTTP in a worker thread', () => {
  it('becomes ready in the Worker, verifies integrity, and matches the built fallback', async () => {
    const workers: ThreadWorkerAdapter[] = [];
    const client = built.createSearchClient({
      manifestUrl,
      worker: () => {
        const worker = new ThreadWorkerAdapter(join(dist, 'standalone', 'worker.js'));
        workers.push(worker);
        return worker as unknown as Worker;
      },
    });
    const local = built.createSearchClient({ manifestUrl, worker: false });
    try {
      await client.preload();
      expect(client.state).toEqual({ status: 'ready', execution: 'worker', integrity: 'verified' });
      const fromWorker = await responses(client);
      await local.preload();
      expect(local.state).toEqual({
        status: 'ready',
        execution: 'main-thread',
        integrity: 'verified',
      });
      expect(fromWorker).toEqual(await responses(local));
      expect(fromWorker.searches[0]?.results[0]?.id).toBe('d07');
      expect(fromWorker.searches[0]?.buildId).toBe(site.manifest.buildId);
    } finally {
      client.destroy();
      local.destroy();
    }
    expect(workers).toHaveLength(1);
    expect(must(workers[0]).terminated).toBe(true);
  });

  it('rejects an invalid query with a core error and stays ready', async () => {
    const client = built.createSearchClient({
      manifestUrl,
      worker: () =>
        new ThreadWorkerAdapter(join(dist, 'standalone', 'worker.js')) as unknown as Worker,
    });
    try {
      const error = (await client.search({ q: 'x', limit: 0 }).catch((e: unknown) => e)) as Error;
      expect(error.name).toBe('YourSearchError');
      expect(error).not.toBeInstanceOf(built.SearchClientError);
      expect(error).toMatchObject({ code: 'QUERY_INVALID' });
      expect(client.state).toMatchObject({ status: 'ready', execution: 'worker' });
    } finally {
      client.destroy();
    }
  });

  it('a missing manifest is a SearchClientError of the built client, from the Worker', async () => {
    const client = built.createSearchClient({
      manifestUrl: manifestUrl.replace('manifest.json', 'missing.json'),
      worker: () =>
        new ThreadWorkerAdapter(join(dist, 'standalone', 'worker.js')) as unknown as Worker,
    });
    try {
      const error = await client.search({ q: 'x' }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(built.SearchClientError);
      expect(error).toMatchObject({ code: 'INDEX_FETCH_FAILED', retryable: true });
      expect(client.state).toMatchObject({ status: 'error' });
    } finally {
      client.destroy();
    }
  });
});

describe('built code-split fallback', () => {
  it('worker: false loads the fallback chunk and searches on the main thread', async () => {
    const client = built.createSearchClient({ manifestUrl, worker: false });
    try {
      const response = await client.search({ q: 'unique3' });
      expect(response.results[0]?.id).toBe('d03');
      expect(client.state).toEqual({
        status: 'ready',
        execution: 'main-thread',
        integrity: 'verified',
      });
    } finally {
      client.destroy();
    }
  });

  it("without a Worker global it falls back with reason 'unsupported'", async () => {
    expect(typeof (globalThis as { Worker?: unknown }).Worker).toBe('undefined');
    const client = built.createSearchClient({ manifestUrl });
    try {
      await client.preload();
      expect(client.state).toEqual({
        status: 'ready',
        execution: 'main-thread',
        integrity: 'verified',
        fallback: 'unsupported',
      });
      expect((await client.suggest({ q: 'uniq' })).suggestions.length).toBeGreaterThan(0);
    } finally {
      client.destroy();
    }
  });

  it("errors raised in the fallback chunk are the built client's classes", async () => {
    const client = built.createSearchClient({
      manifestUrl: manifestUrl.replace('manifest.json', 'missing.json'),
      worker: false,
    });
    try {
      const error = await client.search({ q: 'x' }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(built.SearchClientError);
      expect(error).toMatchObject({ code: 'INDEX_FETCH_FAILED' });
    } finally {
      client.destroy();
    }
  });

  it('fetched only the manifest and artifacts the manifest declares', () => {
    const declared = new Set([
      '/search/manifest.json',
      '/search/missing.json',
      ...site.manifest.partitions.flatMap((p) => [
        `/search/${p.index.path}`,
        ...p.docStore.chunks.map((c) => `/search/${c.path}`),
      ]),
    ]);
    expect(requested.filter((path) => !declared.has(path))).toEqual([]);
  });
});
