/**
 * The static server of the browser harness: gzip for clients that accept it, the caching
 * headers of the hosting guide, and cross-origin isolation, which Chromium's
 * measureUserAgentSpecificMemory needs. Every run uses a fresh browser context, so its first
 * load still downloads everything.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import * as esbuild from 'esbuild';

import { root, type Corpus } from './corpora.ts';

const here = dirname(fileURLToPath(import.meta.url));
export const standaloneDir = join(root, 'packages', 'runtime-browser', 'dist', 'standalone');
export const uiDir = join(root, 'packages', 'ui');

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
};

const page = (title: string, head: string, body = ''): string => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<link rel="icon" href="data:,">
${head}
${body}
</html>
`;

/** The search page: production React and the built ui package, as an application bundles them. */
async function bundleUiPage(): Promise<Uint8Array> {
  const result = await esbuild.build({
    entryPoints: [join(here, 'ui-page.tsx')],
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    // React is a dependency of packages/ui, not of this package.
    nodePaths: [join(uiDir, 'node_modules')],
    // Not benchmarks/tsconfig.json: its `paths` point at type declarations.
    tsconfigRaw: {},
    logLevel: 'silent',
  });
  const [file] = result.outputFiles;
  if (file === undefined) throw new Error('esbuild wrote no ui page');
  return file.contents;
}

export interface Site {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly gzip: ReadonlyMap<string, Uint8Array>;
}

export async function buildSite(corpora: readonly Corpus[]): Promise<Site> {
  const encoder = new TextEncoder();
  const files = new Map<string, Uint8Array>();
  files.set(
    '/',
    encoder.encode(page('YourSearch bench', '<script type="module" src="/bench.js"></script>')),
  );
  files.set(
    '/ui',
    encoder.encode(
      page(
        'YourSearch ui bench',
        '<link rel="stylesheet" href="/styles.css"><script type="module" src="/ui.js"></script>',
        '<div id="root"></div>',
      ),
    ),
  );
  const { code } = esbuild.transformSync(readFileSync(join(here, 'page.ts'), 'utf8'), {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
  });
  files.set('/bench.js', encoder.encode(code));
  files.set('/ui.js', await bundleUiPage());
  files.set('/styles.css', readFileSync(join(uiDir, 'dist', 'styles.css')));
  for (const name of readdirSync(standaloneDir)) {
    files.set(`/runtime/${name}`, readFileSync(join(standaloneDir, name)));
  }
  for (const corpus of corpora) {
    for (const [name, bytes] of corpus.files) files.set(`/corpus/${corpus.name}/${name}`, bytes);
  }
  return {
    files,
    gzip: new Map([...files].map(([path, bytes]) => [path, gzipSync(bytes, { level: 6 })])),
  };
}

export async function serve(site: Site): Promise<{ origin: string; server: Server }> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const plain = site.files.get(path);
    const hashed = path.startsWith('/corpus/') && !path.endsWith('/manifest.json');
    const headers = {
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp',
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      vary: 'accept-encoding',
    };
    if (plain === undefined) {
      response.writeHead(404, headers).end();
      return;
    }
    const compressed = /\bgzip\b/.test(request.headers['accept-encoding'] ?? '')
      ? site.gzip.get(path)
      : undefined;
    const body = compressed ?? plain;
    response.writeHead(200, {
      ...headers,
      'content-type': TYPES[extname(path) === '' ? '.html' : extname(path)] ?? 'text/plain',
      'content-length': String(body.byteLength),
      ...(compressed === undefined ? {} : { 'content-encoding': 'gzip' }),
    });
    response.end(body);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { origin: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, server };
}
