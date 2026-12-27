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

  it('release() leaves a hold armed for a later request; clearFaults() first disarms it', async () => {
    const site = await start();
    const path = '/search/a.json';
    const outcomes = (): string[] => site.requestsFor(path).map((r) => r.outcome);

    site.fault(path, { hold: true, times: 1 });
    site.release(path); // nothing is held yet, so this frees nothing
    const late = fetch(`${site.origin}${path}`);
    await waitFor(() => outcomes().length === 1, 'the late request');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(outcomes()).toEqual(['pending']);

    // clearFaults() does not touch a request that is already held, only release() does.
    site.clearFaults();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(outcomes()).toEqual(['pending']);
    site.release(path);
    expect(await (await late).text()).toHaveLength(1000);

    site.fault(path, { hold: true, times: 1 });
    site.clearFaults();
    site.release(path);
    expect(await (await fetch(`${site.origin}${path}`)).text()).toHaveLength(1000);
    expect(outcomes()).toEqual(['sent', 'sent']);
  });

  it('close() ends a request that is still held', async () => {
    const site = await start();
    site.fault('/search/a.json', { hold: true });
    const ended = expect(fetch(`${site.origin}/search/a.json`)).rejects.toThrow(TypeError);
    await waitFor(() => site.requestsFor('/search/a.json').length === 1, 'the held request');
    await site.close();
    server = undefined;
    await ended;
    await waitFor(
      () => site.requestsFor('/search/a.json')[0]?.outcome === 'closed-by-client',
      'the closed connection',
    );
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

  it('sends a chosen Content-Length, or none (chunked transfer)', async () => {
    const site = await start();
    site.fault('/search/a.json', { contentLength: 'none', times: 1 });
    const chunked = await fetch(`${site.origin}/search/a.json`);
    expect(chunked.headers.get('content-length')).toBeNull();
    expect(chunked.headers.get('transfer-encoding')).toBe('chunked');
    expect(await chunked.text()).toHaveLength(1000);

    site.fault('/search/a.json', { contentLength: 600, times: 1 });
    const short = await fetch(`${site.origin}/search/a.json`);
    expect(short.headers.get('content-length')).toBe('600');
    expect(short.headers.get('connection')).toBe('close');
    expect(await short.text()).toHaveLength(600);

    site.fault('/search/a.json', { contentLength: 1100, times: 1 });
    const long = await fetch(`${site.origin}/search/a.json`);
    expect(long.headers.get('content-length')).toBe('1100');
    await expect(long.text()).rejects.toThrow();
  });

  it('answers as a CORS-enabled second origin only when asked to', async () => {
    const site = await start();
    expect(
      (await fetch(`${site.origin}/search/a.json`)).headers.get('access-control-allow-origin'),
    ).toBeNull();
    const remote = await FaultServer.start(new Map([['/search/a.json', file('{}')]]), {
      cors: true,
    });
    try {
      expect(remote.origin).not.toBe(site.origin);
      const response = await fetch(`${remote.origin}/search/a.json`);
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
      const preflight = await fetch(`${remote.origin}/search/a.json`, { method: 'OPTIONS' });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('access-control-allow-origin')).toBe('*');
      expect(preflight.headers.get('access-control-allow-methods')).toBe('GET, HEAD');
      // Faults keep the CORS header.
      remote.fault('/search/a.json', { status: 302, headers: { location: '/elsewhere' } });
      const redirect = await fetch(`${remote.origin}/search/a.json`, { redirect: 'manual' });
      expect(redirect.status).toBe(302);
      expect(redirect.headers.get('access-control-allow-origin')).toBe('*');
    } finally {
      await remote.close();
    }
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
