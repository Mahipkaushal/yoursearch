/**
 * A minimal static file server for examples/documentation (no dependencies), on the pattern
 * of examples/basic. Any static server that serves `<dir>/index.html` for a directory works;
 * this one exists so `pnpm start` needs nothing else, and so the end-to-end tests serve the
 * site the way a reader would.
 *
 *   node scripts/serve.ts [--port 8080] [--csp] [--faults]
 *
 * With DOCS_BASE set (scripts/site-base.ts), it serves the build for that base path.
 * `--csp` sends `STRICT_CSP` with every response: scripts, workers, styles, and
 * connections limited to the site's own origin, and no inline code.
 *
 * `--faults` turns on the development fault switch, which makes the search's retry flow
 * demonstrable: open any page with `?fault=index-404`, and the next request for a search
 * index file answers 404, once. Search then shows its error with a retry button, and the
 * retry succeeds. Never use it for a real site.
 *
 * It serves files below one folder only (a directory serves its index.html), answers GET and
 * HEAD, and listens on 127.0.0.1. For a path without a file, it answers 404 with the site's
 * 404.html if there is one, as GitHub Pages does.
 */
import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { siteBase } from './site-base.ts';

/** A strict policy the site satisfies without exceptions (the policy of examples/basic). */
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

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export interface ServeOptions {
  /** The folder to serve. */
  readonly dir: string;
  /** 0 picks a free port. */
  readonly port?: number;
  /** Extra headers sent with every response (for example a Content-Security-Policy). */
  readonly headers?: Readonly<Record<string, string>>;
  /** Called for every request (the end-to-end tests keep a request log). */
  readonly onRequest?: (method: string, path: string) => void;
  /** The development fault switch (`?fault=index-404`, see above). Default false. */
  readonly faults?: boolean;
}

/** The fault the switch knows: a 404 for the next request of a partition's index file. */
export const INDEX_404 = 'index-404';
/** A partition's index file, as `yoursearch build` names it below the site's search folder. */
const INDEX_FILE = /^(?:\/[\w-]+)?\/search\/[^/]+\.index\.[0-9a-f]+\.json$/;

export interface RunningServer {
  readonly origin: string;
  close(): Promise<void>;
}

/** The file below `dir` that a URL path names, or `undefined` if it would leave `dir`. */
export function resolvePath(dir: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return undefined;
  }
  if (decoded.includes(String.fromCharCode(0))) return undefined;
  const base = resolve(dir);
  const file = resolve(base, `.${decoded.endsWith('/') ? `${decoded}index.html` : decoded}`);
  return file === base || file.startsWith(base + sep) ? file : undefined;
}

/** The file to send for a path: the file itself, or a directory's index.html. */
async function fileFor(path: string): Promise<string> {
  const info = await stat(path);
  if (info.isFile()) return path;
  if (info.isDirectory()) {
    const index = join(path, 'index.html');
    if ((await stat(index)).isFile()) return index;
  }
  throw new Error('not a file');
}

/** The nearest 404.html, from the missing file's folder up to `dir`; undefined without one. */
async function notFoundPage(dir: string, missing: string): Promise<Buffer | undefined> {
  const top = resolve(dir);
  for (let at = dirname(missing); at.startsWith(top); at = dirname(at)) {
    try {
      return await readFile(join(at, '404.html'));
    } catch {
      if (at === top) return undefined;
    }
  }
  return undefined;
}

export async function serve(options: ServeOptions): Promise<RunningServer> {
  /** The switch is armed by a request with `?fault=index-404` and fires once. */
  let indexFault = false;
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;
    options.onRequest?.(request.method ?? 'GET', path);
    const answer = (status: number, body: string): void => {
      response.writeHead(status, {
        'content-type': 'text/plain; charset=utf-8',
        ...options.headers,
      });
      response.end(body);
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      answer(405, 'method not allowed');
      return;
    }
    if (options.faults === true) {
      if (url.searchParams.get('fault') === INDEX_404) indexFault = true;
      else if (indexFault && INDEX_FILE.test(path)) {
        indexFault = false;
        answer(404, 'not found (fault switch)');
        return;
      }
    }
    const target = resolvePath(options.dir, path);
    if (target === undefined) {
      answer(400, 'bad path');
      return;
    }
    void fileFor(target)
      .then(async (file) => {
        const body = await readFile(file);
        response.writeHead(200, {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
          'content-length': String(body.byteLength),
          ...options.headers,
        });
        response.end(request.method === 'HEAD' ? undefined : body);
      })
      .catch(async () => {
        const page = await notFoundPage(options.dir, target);
        if (page === undefined) {
          answer(404, 'not found');
          return;
        }
        response.writeHead(404, { 'content-type': TYPES['.html'], ...options.headers });
        response.end(request.method === 'HEAD' ? undefined : page);
      });
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? 0, '127.0.0.1', done);
  });
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => {
          done();
        });
      }),
  };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const portAt = args.indexOf('--port');
  const port = portAt === -1 ? 8080 : Number(args[portAt + 1]);
  const { base, serveDir: dir } = siteBase();
  const faults = args.includes('--faults');
  const running = await serve({
    dir,
    port,
    faults,
    ...(args.includes('--csp') ? { headers: { 'content-security-policy': STRICT_CSP } } : {}),
  });
  console.log(`Serving ${dir} at ${running.origin}${base} (Ctrl+C to stop)`);
  if (faults) {
    console.log(
      `Fault switch on: open ${running.origin}${base}?fault=${INDEX_404} to try the retry flow`,
    );
  }
}
