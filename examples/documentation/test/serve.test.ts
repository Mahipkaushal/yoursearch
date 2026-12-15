/**
 * examples/documentation: the static file server (scripts/serve.ts) and the route shells
 * (scripts/build.ts) it serves: a directory serves its index.html, so `/docs/x` works
 * without rewrite rules.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { writeRouteShells } from '../scripts/build.ts';
import { resolvePath, serve, STRICT_CSP, type RunningServer } from '../scripts/serve.ts';

describe('resolvePath', () => {
  const dir = resolve('/srv/site');

  it('maps URL paths to files below the folder', () => {
    expect(resolvePath(dir, '/')).toBe(join(dir, 'index.html'));
    expect(resolvePath(dir, '/docs/a/')).toBe(join(dir, 'docs', 'a', 'index.html'));
    expect(resolvePath(dir, '/docs/a')).toBe(join(dir, 'docs', 'a'));
    expect(resolvePath(dir, '/a%20b.txt')).toBe(join(dir, 'a b.txt'));
  });

  it('refuses paths that leave the folder or cannot be decoded', () => {
    expect(resolvePath(dir, '/../secret')).toBeUndefined();
    expect(resolvePath(dir, '/docs/../../secret')).toBeUndefined();
    expect(resolvePath(dir, '/%2e%2e/secret')).toBeUndefined();
    expect(resolvePath(dir, '/..%2fsecret')).toBeUndefined();
    expect(resolvePath(dir, '/%E0%A4%A')).toBeUndefined();
    expect(resolvePath(dir, '/%00')).toBeUndefined();
  });
});

describe('serve with route shells', () => {
  let dir: string;
  let server: RunningServer | undefined;
  const log: string[] = [];

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'yoursearch-doc-serve-'));
    mkdirSync(join(dir, 'assets'));
    mkdirSync(join(dir, 'empty'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>shell</title>');
    writeFileSync(join(dir, 'assets', 'app.js'), 'export {};');
    writeRouteShells(['/docs/architecture', '/reference/errors/core-aborted'], dir);
  });

  afterAll(async () => {
    await server?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes one copy of index.html per route', () => {
    const shell = readFileSync(join(dir, 'index.html'));
    expect(readFileSync(join(dir, 'docs', 'architecture', 'index.html'))).toEqual(shell);
    expect(readFileSync(join(dir, 'reference', 'errors', 'core-aborted', 'index.html'))).toEqual(
      shell,
    );
  });

  it('serves routes, files, and headers; refuses the rest', async () => {
    server = await serve({
      dir,
      headers: { 'content-security-policy': STRICT_CSP },
      onRequest: (method, path) => log.push(`${method} ${path}`),
    });
    for (const path of ['/', '/docs/architecture', '/docs/architecture/']) {
      const page = await fetch(`${server.origin}${path}`);
      expect(page.status, path).toBe(200);
      expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(page.headers.get('content-security-policy')).toBe(STRICT_CSP);
      expect(await page.text()).toContain('<title>shell</title>');
    }
    const script = await fetch(`${server.origin}/assets/app.js`);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    const head = await fetch(`${server.origin}/docs/architecture`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');

    const missing = await fetch(`${server.origin}/docs/unknown`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-security-policy')).toBe(STRICT_CSP);
    expect((await fetch(`${server.origin}/empty`)).status).toBe(404);
    expect((await fetch(`${server.origin}/`, { method: 'POST' })).status).toBe(405);
    expect(log.at(-1)).toBe('POST /');
  });

  it('keeps the strict policy free of unsafe sources', () => {
    expect(STRICT_CSP).not.toMatch(/unsafe|\*|data:|blob:/);
    for (const directive of ['script-src', 'worker-src', 'connect-src', 'style-src']) {
      expect(STRICT_CSP).toContain(`${directive} 'self'`);
    }
  });
});
