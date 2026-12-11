/**
 * The Worker side of protocol v1 (`serveWorker`), driven directly through a recording scope
 * with a real host and served artifacts: hello, init, progress, ready, request envelopes,
 * error serialization, reload paths, and L14 (malformed main-to-Worker messages throw).
 */
import type { SearchResponse } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import { subtleSha256, type Sha256Hex } from '../src/host/integrity.ts';
import { PROTOCOL_VERSION, RUNTIME, type FromWorker } from '../src/protocol.ts';
import { serveWorker, type WorkerEnvironment } from '../src/worker-runtime.ts';
import {
  buildArtifacts,
  doc,
  fileName,
  MANIFEST_URL,
  must,
  respond,
  serveSite,
  type Artifacts,
  waitFor,
} from './helpers.ts';

const artifacts = buildArtifacts(
  Array.from({ length: 20 }, (_, i) =>
    doc(`d${String(i).padStart(2, '0')}`, { content: `Words ${i} about unique${i} search.` }),
  ),
  { filters: ['type'], docStore: { chunkTargetBytes: 1024 } },
);
const partition = must(artifacts.manifest.partitions[0]);
const indexPath = partition.index.path;
const chunkPaths = partition.docStore.chunks.map((c) => c.path);
const sha256 = subtleSha256(globalThis.crypto);

function chunkOf(id: string): string {
  return must(
    chunkPaths.find((path) =>
      (JSON.parse(must(artifacts.files.get(path))) as Array<{ id: string }>).some(
        (d) => d.id === id,
      ),
    ),
  );
}

const INIT = {
  v: 1,
  type: 'init',
  manifestUrl: MANIFEST_URL.href,
  limits: { maxIndexRawBytes: 25 * 1024 * 1024, docStoreCacheBytes: 8 * 1024 * 1024 },
  reloadPaths: [] as string[],
};

function start(
  site: Artifacts = artifacts,
  options: { intercept?: Parameters<typeof serveSite>[1]; environment?: WorkerEnvironment } = {},
) {
  const { fetch, calls } = serveSite(site, options.intercept);
  const posted: FromWorker[] = [];
  let listener: ((event: { data: unknown }) => void) | undefined;
  serveWorker(
    {
      postMessage: (message) => posted.push(structuredClone(message)),
      addEventListener: (_type, l) => {
        listener = l;
      },
    },
    { fetch, sha256, ...options.environment },
  );
  const send = (data: unknown): void => {
    must(listener)({ data });
  };
  const of = <T extends FromWorker['type']>(type: T) =>
    posted.filter((m): m is Extract<FromWorker, { type: T }> => m.type === type);
  /** Wait for the outcome of init: `ready`, or an init error (`id: null`). */
  const initialized = (): Promise<void> =>
    waitFor(
      () => posted.some((m) => m.type === 'ready' || (m.type === 'error' && m.id === null)),
      'the outcome of init',
    );
  /** Wait for the `result` or `error` of request `id`. */
  const answered = (id: number): Promise<void> =>
    waitFor(
      () => posted.some((m) => (m.type === 'result' || m.type === 'error') && m.id === id),
      `the answer to request ${id}`,
    );
  return { posted, send, calls, of, initialized, answered };
}

/** Start a Worker, send init, and wait for the actual outcome of init. */
async function ready(...args: Parameters<typeof start>) {
  const worker = start(...args);
  worker.send(INIT);
  await worker.initialized();
  return worker;
}

const search = (id: number, q: string) => ({
  v: 1,
  type: 'search',
  id,
  request: { q, prefix: false, fuzzy: false },
});

describe('startup and init', () => {
  it('posts hello first, with the protocol version and runtime build', () => {
    const { posted } = start();
    expect(posted).toEqual([{ v: 1, type: 'hello', protocol: PROTOCOL_VERSION, runtime: RUNTIME }]);
  });

  it('loads on init: progress, then ready with the manifest buildId', async () => {
    const { posted, calls, of } = await ready();
    const progress = of('progress');
    const total = partition.index.bytes;
    expect(progress[0]).toEqual({ v: 1, type: 'progress', loadedBytes: 0, totalBytes: total });
    expect(progress.at(-1)?.loadedBytes).toBe(total);
    expect(posted.at(-1)).toEqual({
      v: 1,
      type: 'ready',
      integrity: 'verified',
      buildId: artifacts.manifest.buildId,
    });
    expect(calls.map((c) => fileName(new URL(c.url)))).toEqual(['manifest.json', indexPath]);
  });

  it('waits for a delayed init: a digest slower than any fixed number of event-loop turns', async () => {
    const digest = must(sha256);
    const slow: Sha256Hex = async (bytes) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return digest(bytes);
    };
    const { posted } = await ready(artifacts, { environment: { sha256: slow } });
    expect(posted.at(-1)).toMatchObject({ type: 'ready', integrity: 'verified' });
  });

  it("reports integrity 'unavailable' without crypto.subtle", async () => {
    const { posted } = await ready(artifacts, { environment: { sha256: undefined } });
    expect(posted.at(-1)).toMatchObject({ type: 'ready', integrity: 'unavailable' });
  });

  it('fetches init reload paths with cache: reload', async () => {
    const worker = start();
    worker.send({ ...INIT, reloadPaths: [indexPath] });
    await worker.initialized();
    expect(worker.calls.find((c) => c.url.endsWith(indexPath))?.init.cache).toBe('reload');
  });

  it('a coded load failure is an init error (id null), not retryable for core codes', async () => {
    const json = JSON.parse(artifacts.manifestText) as Record<string, any>;
    json.analyzer.fingerprint = '0'.repeat(64);
    const { posted } = await ready({ ...artifacts, manifestText: JSON.stringify(json) });
    expect(posted.at(-1)).toEqual({
      v: 1,
      type: 'error',
      id: null,
      error: { origin: 'core', code: 'ANALYZER_MISMATCH', message: expect.any(String) },
      generationLost: false,
    });
  });

  it('an index that fails verification carries its reload path', async () => {
    const { posted } = await ready(artifacts, {
      intercept: (url) =>
        fileName(url) === indexPath
          ? respond(must(artifacts.files.get(indexPath)).replace('"', "'"))
          : undefined,
    });
    expect(posted.at(-1)).toMatchObject({
      type: 'error',
      id: null,
      error: { origin: 'client', code: 'INDEX_INTEGRITY_FAILED', retryable: true },
      reloadPath: indexPath,
    });
  });

  it('a manifest 404 has no reload path', async () => {
    const { posted } = await ready(artifacts, {
      intercept: (url) =>
        url.href === MANIFEST_URL.href ? respond('x', { status: 404 }) : undefined,
    });
    const last = posted.at(-1);
    expect(last).toMatchObject({ type: 'error', id: null, error: { code: 'INDEX_FETCH_FAILED' } });
    expect(last).not.toHaveProperty('reloadPath');
  });

  it('an unexpected exception is sent with origin unexpected', async () => {
    const { posted } = await ready(artifacts, {
      environment: {
        sha256: () => {
          throw new RangeError('digest exploded');
        },
      },
    });
    expect(posted.at(-1)).toMatchObject({
      type: 'error',
      id: null,
      error: { origin: 'unexpected', name: 'RangeError', message: 'digest exploded' },
    });
  });
});

describe('requests', () => {
  it('posts released before the result; the envelope carries the generation buildId', async () => {
    const { posted, send, answered } = await ready();
    const before = posted.length;
    send(search(1, 'unique3'));
    await answered(1);
    const after = posted.slice(before);
    expect(after.map((m) => m.type)).toEqual(['released', 'result']);
    const result = after[1] as Extract<FromWorker, { type: 'result' }>;
    expect(result.id).toBe(1);
    expect(result.buildId).toBe(artifacts.manifest.buildId);
    expect(result.result.buildId).toBe(artifacts.manifest.buildId);
    expect((result.result as SearchResponse).results.map((r) => r.id)).toEqual(['d03']);
  });

  it('answers suggest with a suggestions result', async () => {
    const { posted, send, answered } = await ready();
    send({ v: 1, type: 'suggest', id: 4, request: { q: 'uniq' } });
    await answered(4);
    expect(posted.at(-1)).toMatchObject({
      type: 'result',
      id: 4,
      result: { suggestions: expect.any(Array) },
    });
  });

  it('an invalid request is a core error; the generation stays valid', async () => {
    const { posted, send, answered } = await ready();
    send({ v: 1, type: 'search', id: 2, request: { q: 'x', limit: 0 } });
    await answered(2);
    expect(posted.at(-1)).toMatchObject({
      type: 'error',
      id: 2,
      error: { origin: 'core', code: 'QUERY_INVALID' },
      generationLost: false,
    });
  });

  it('a chunk failing verification ends the generation and carries the chunk path', async () => {
    const target = chunkOf('d05');
    const { posted, send, answered } = await ready(artifacts, {
      intercept: (url) =>
        fileName(url) === target
          ? respond(must(artifacts.files.get(target)).replace('Words', 'Wordz'))
          : undefined,
    });
    send(search(1, 'unique5'));
    await answered(1);
    expect(posted.at(-1)).toMatchObject({
      type: 'error',
      id: 1,
      error: { origin: 'client', code: 'INDEX_INTEGRITY_FAILED' },
      generationLost: true,
      reloadPath: target,
    });
    send({ v: 1, type: 'suggest', id: 2, request: { q: 'uniq' } });
    await answered(2);
    expect(posted.at(-1)).toMatchObject({ type: 'error', id: 2, generationLost: true });
  });

  it('a chunk 404 ends the generation without a reload path', async () => {
    const target = chunkOf('d07');
    const { posted, send, answered } = await ready(artifacts, {
      intercept: (url) => (fileName(url) === target ? respond('x', { status: 404 }) : undefined),
    });
    send(search(1, 'unique7'));
    await answered(1);
    const last = posted.at(-1);
    expect(last).toMatchObject({
      type: 'error',
      id: 1,
      generationLost: true,
      error: { code: 'INDEX_FETCH_FAILED' },
    });
    expect(last).not.toHaveProperty('reloadPath');
  });
});

describe('T-WL8 / L14: malformed messages from the main thread throw', () => {
  it.each<[string, unknown]>([
    ['a non-object', 'init'],
    ['v: 2', { ...INIT, v: 2 }],
    ['an unknown type', { v: 1, type: 'dispose' }],
    ['init with a relative URL', { ...INIT, manifestUrl: 'manifest.json' }],
    ['a request before ready', search(1, 'x')],
  ])('%s', (_name, message) => {
    const { send } = start();
    expect(() => {
      send(message);
    }).toThrow(/protocol violation/);
  });

  it('a second init, and a request after a failed init', async () => {
    const worker = await ready(artifacts, {
      intercept: (url) =>
        url.href === MANIFEST_URL.href ? respond('x', { status: 404 }) : undefined,
    });
    expect(() => {
      worker.send(INIT);
    }).toThrow(/second init/);
    expect(() => {
      worker.send(search(1, 'x'));
    }).toThrow(/before ready/);
  });
});
