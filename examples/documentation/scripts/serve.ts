/**
 * A minimal static file server for examples/documentation (no dependencies), on the pattern
 * of examples/basic. Any static server that serves `<dir>/index.html` for a directory works;
 * this one exists so `pnpm start` needs nothing else, and so the end-to-end tests serve the
 * site the way a reader would.
 *
 *   node scripts/serve.ts [--port 8080] [--csp]
 *
 * `--csp` sends `STRICT_CSP` with every response: scripts, workers, styles, and
 * connections limited to the site's own origin, and no inline code.
 *
 * It serves files below dist/ only (a directory serves its index.html), answers GET and
 * HEAD, and listens on 127.0.0.1.
 */
import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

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
}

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

export async function serve(options: ServeOptions): Promise<RunningServer> {
  const server: Server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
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
      .catch(() => {
        answer(404, 'not found');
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
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  const running = await serve({
    dir,
    port,
    ...(args.includes('--csp') ? { headers: { 'content-security-policy': STRICT_CSP } } : {}),
  });
  console.log(`Serving ${dir} at ${running.origin}/ (Ctrl+C to stop)`);
}
