/**
 * The Playwright suites' fault-injecting server (e2e/server.ts), tested in Node so that a
 * defect in the test infrastructure cannot pass for browser behaviour. Runs under
 * `pnpm test` with no browser.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { FaultServer, type SiteFile } from '../e2e/server.ts';
import { waitFor } from './helpers.ts';

const file = (text: string, contentType = 'application/json'): SiteFile => ({
  body: new TextEncoder().encode(text),
  contentType,
});

let server: FaultServer | undefined;

async function start(): Promise<FaultServer> {
  server = await FaultServer.start(
    new Map([
      ['/search/manifest.json', file('{"ok":true}')],
      ['/search/a.json', file('0123456789'.repeat(100))],
    ]),
  );
  return server;
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('FaultServer', () => {
  it('serves its files with their content type, no-store, and an exact length', async () => {
    const site = await start();
    expect(site.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const response = await fetch(`${site.origin}/search/manifest.json?x=1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-length')).toBe('11');
    expect(await response.text()).toBe('{"ok":true}');
    expect((await fetch(`${site.origin}/missing`)).status).toBe(404);
    expect(site.requests.map((r) => [r.path, r.outcome])).toEqual([
      ['/search/manifest.json', 'sent'],
      ['/missing', 'sent'],
    ]);
  });

  it('applies status, header, and body faults, for a limited number of requests', async () => {
    const site = await start();
    site.fault('/search/manifest.json', {
      status: 500,
      headers: { 'cache-control': 'immutable' },
      body: 'boom',
      times: 2,
    });
    for (let i = 0; i < 2; i += 1) {
      const response = await fetch(`${site.origin}/search/manifest.json`);
      expect(response.status).toBe(500);
      expect(response.headers.get('cache-control')).toBe('immutable');
      expect(await response.text()).toBe('boom');
    }
    const third = await fetch(`${site.origin}/search/manifest.json`);
    expect([third.status, await third.text()]).toEqual([200, '{"ok":true}']);
    expect(site.requestsFor('/search/manifest.json')).toHaveLength(3);
  });

  it('holds a response until it is released', async () => {
    const site = await start();
    site.fault('/search/a.json', { hold: true, times: 1 });
    let settled = false;
    const pending = fetch(`${site.origin}/search/a.json`).then(async (r) => {
      settled = true;
      return r.text();
    });
    await waitFor(() => site.requestsFor('/search/a.json').length === 1, 'the held request');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(settled).toBe(false);
    expect(site.requestsFor('/search/a.json')[0]?.outcome).toBe('pending');
    site.release('/search/a.json');
    expect(await pending).toHaveLength(1000);
    expect(site.requestsFor('/search/a.json')[0]?.outcome).toBe('sent');
  });

  it('resets the connection', async () => {
    const site = await start();
    site.fault('/search/a.json', { reset: true });
    await expect(fetch(`${site.origin}/search/a.json`)).rejects.toThrow(TypeError);
    expect(site.requestsFor('/search/a.json').every((r) => r.outcome === 'reset')).toBe(true);
  });

  it('stalls a body mid-transfer and records the client closing the connection', async () => {
    const site = await start();
    site.fault('/search/a.json', { stallAfterBytes: 10 });
    const controller = new AbortController();
    const response = await fetch(`${site.origin}/search/a.json`, { signal: controller.signal });
    const reader = must(response.body).getReader();
    const first = await reader.read();
    expect(first.value?.byteLength).toBe(10);
    expect(site.requestsFor('/search/a.json')[0]?.outcome).toBe('pending');
    controller.abort();
    await waitFor(
      () => site.requestsFor('/search/a.json')[0]?.outcome === 'closed-by-client',
      'the closed connection',
    );
  });

  it('replaces and removes files (deploy swaps)', async () => {
    const site = await start();
    site.put('/search/manifest.json', file('{"build":2}'));
    expect(await (await fetch(`${site.origin}/search/manifest.json`)).text()).toBe('{"build":2}');
    site.remove('/search/a.json');
    expect((await fetch(`${site.origin}/search/a.json`)).status).toBe(404);
  });

  it('close() releases held responses and ends open connections', async () => {
    const site = await start();
    site.fault('/search/a.json', { stallAfterBytes: 5 });
    const response = await fetch(`${site.origin}/search/a.json`);
    const reader = must(response.body).getReader();
    await reader.read();
    await site.close();
    server = undefined;
    await expect(reader.read()).rejects.toThrow();
  });
});

function must<T>(value: T | null): T {
  if (value === null) throw new Error('expected a value');
  return value;
}
