/** examples/basic: the static file server (scripts/serve.ts). */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolvePath, serve, STRICT_CSP, type RunningServer } from '../scripts/serve.ts';

describe('resolvePath', () => {
  const dir = resolve('/srv/site');

  it('maps URL paths to files below the folder, with index.html for folders', () => {
    expect(resolvePath(dir, '/')).toBe(join(dir, 'index.html'));
    expect(resolvePath(dir, '/app/main.js')).toBe(join(dir, 'app', 'main.js'));
    expect(resolvePath(dir, '/a%20b.txt')).toBe(join(dir, 'a b.txt'));
  });

  it('refuses paths that leave the folder or cannot be decoded', () => {
    expect(resolvePath(dir, '/../secret')).toBeUndefined();
    expect(resolvePath(dir, '/app/../../secret')).toBeUndefined();
    expect(resolvePath(dir, '/%2e%2e/secret')).toBeUndefined();
    expect(resolvePath(dir, '/..%2fsecret')).toBeUndefined();
    expect(resolvePath(dir, '/%E0%A4%A')).toBeUndefined();
    expect(resolvePath(dir, `/a${String.fromCharCode(0)}b`)).toBeUndefined();
    expect(resolvePath(dir, '/%00')).toBeUndefined();
  });
});

describe('serve', () => {
  let dir: string;
  let server: RunningServer | undefined;
  const log: string[] = [];

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'yoursearch-basic-serve-'));
    mkdirSync(join(dir, 'app'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>t</title>');
    writeFileSync(join(dir, 'app', 'main.js'), 'export {};');
  });

  afterAll(async () => {
    await server?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves files with their content type, extra headers, and a request log', async () => {
    server = await serve({
      dir,
      headers: { 'content-security-policy': STRICT_CSP },
      onRequest: (method, path) => log.push(`${method} ${path}`),
    });
    expect(server.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const page = await fetch(`${server.origin}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('content-security-policy')).toBe(STRICT_CSP);
    expect(await page.text()).toContain('<title>t</title>');
    const script = await fetch(`${server.origin}/app/main.js`);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');

    const missing = await fetch(`${server.origin}/nope.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-security-policy')).toBe(STRICT_CSP);
    expect((await fetch(`${server.origin}/app`)).status).toBe(404);
    expect((await fetch(`${server.origin}/`, { method: 'POST' })).status).toBe(405);
    expect(log).toEqual(['GET /', 'GET /app/main.js', 'GET /nope.js', 'GET /app', 'POST /']);
  });

  it('keeps the strict policy free of unsafe sources', () => {
    expect(STRICT_CSP).not.toMatch(/unsafe|\*|data:|blob:/);
    for (const directive of ['script-src', 'worker-src', 'connect-src']) {
      expect(STRICT_CSP).toContain(`${directive} 'self'`);
    }
  });
});
