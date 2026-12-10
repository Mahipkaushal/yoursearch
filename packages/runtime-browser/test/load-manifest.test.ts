import { parseManifest, YourSearchError } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import { SearchClientError } from '../src/errors.ts';
import {
  loadManifest,
  MAX_MANIFEST_BYTES,
  type LoadedManifest,
  type LoadManifestOptions,
} from '../src/host/load-manifest.ts';
import {
  buildArtifacts,
  fakeFetch,
  MANIFEST_URL,
  manifestJson,
  respond,
  SITE,
  type FetchCall,
} from './helpers.ts';

const artifacts = buildArtifacts();
const DEFAULT_MAX = 25 * 1024 * 1024;
const encoder = new TextEncoder();

/** The single partition of the fixture build. */
const PARTITION = (() => {
  const partition = artifacts.manifest.partitions[0];
  if (partition === undefined) throw new Error('fixture build has no partition');
  return partition;
})();

/** Run the manifest stage with responses from `handler`; return the outcome and the calls. */
async function run(
  handler: Parameters<typeof fakeFetch>[0],
  overrides: Partial<LoadManifestOptions> = {},
): Promise<{ result?: LoadedManifest; error?: unknown; calls: FetchCall[] }> {
  const { fetch, calls } = fakeFetch(handler);
  try {
    const result = await loadManifest({
      manifestUrl: MANIFEST_URL,
      maxIndexRawBytes: DEFAULT_MAX,
      fetch,
      signal: new AbortController().signal,
      ...overrides,
    });
    return { result, calls };
  } catch (error) {
    return { error, calls };
  }
}

const serve =
  (body: BodyInit | null, init: Parameters<typeof respond>[1] = {}) =>
  () =>
    respond(body, { url: MANIFEST_URL.href, ...init });

function expectClientError(error: unknown, code: string, retryable: boolean): SearchClientError {
  expect(error).toBeInstanceOf(SearchClientError);
  const e = error as SearchClientError;
  expect(e.code).toBe(code);
  expect(e.retryable).toBe(retryable);
  return e;
}

/** A body stream that records whether it was cancelled. */
function trackedStream(chunks: readonly Uint8Array[]): {
  stream: ReadableStream<Uint8Array>;
  cancelled: () => boolean;
} {
  let cancelled = false;
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index++];
      if (chunk === undefined) controller.close();
      else controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  return { stream, cancelled: () => cancelled };
}

describe('loadManifest: valid manifests (T-M1)', () => {
  it('returns the validated manifest, the declared index size, and artifact URLs', async () => {
    const { result, calls } = await run(serve(artifacts.manifestText));
    expect(result).toBeDefined();
    const loaded = result as LoadedManifest;
    expect(loaded.manifest).toEqual(parseManifest(JSON.parse(artifacts.manifestText)));
    expect(loaded.manifest.buildId).toBe(artifacts.manifest.buildId);
    expect(loaded.indexBytes).toBe(PARTITION.index.bytes);
    expect(loaded.origin).toBe(SITE);
    expect(loaded.artifactUrl(PARTITION.index).href).toBe(`${SITE}/search/${PARTITION.index.path}`);
    expect(calls).toHaveLength(1);
  });

  it('requests the manifest with no-cache, same-origin credentials, and the attempt signal', async () => {
    const controller = new AbortController();
    const { calls } = await run(serve(artifacts.manifestText), { signal: controller.signal });
    expect(calls[0]?.url).toBe(MANIFEST_URL.href);
    expect(calls[0]?.init).toMatchObject({
      cache: 'no-cache',
      credentials: 'same-origin',
      redirect: 'follow',
    });
    expect(calls[0]?.init.signal).toBe(controller.signal);
  });

  it('resolves artifacts against the final URL after a same-origin redirect (T-O3, unit level)', async () => {
    const { result } = await run(
      serve(artifacts.manifestText, { url: `${SITE}/v2/manifest.json` }),
    );
    const index = PARTITION.index;
    expect(result?.url.href).toBe(`${SITE}/v2/manifest.json`);
    expect(result?.artifactUrl(index).href).toBe(`${SITE}/v2/${index.path}`);
  });

  it('accepts a manifest of exactly MAX_MANIFEST_BYTES', async () => {
    const padded = artifacts.manifestText.padEnd(MAX_MANIFEST_BYTES, ' ');
    expect(encoder.encode(padded).byteLength).toBe(MAX_MANIFEST_BYTES);
    const { result, error } = await run(serve(padded));
    expect(error).toBeUndefined();
    expect(result?.manifest.buildId).toBe(artifacts.manifest.buildId);
  });

  it('keeps unknown manifest keys (forward compatibility, M3-D1b)', async () => {
    const json = manifestJson(artifacts);
    json.futureField = 1;
    const { result } = await run(serve(JSON.stringify(json)));
    expect((result?.manifest as unknown as Record<string, unknown>).futureField).toBe(1);
  });
});

describe('loadManifest: core validation errors propagate unchanged (T-M2 to T-M4, T-O2)', () => {
  const cases: ReadonlyArray<[string, (m: Record<string, any>) => void, string]> = [
    ['formatVersion 2 (T-M2)', (m) => (m.formatVersion = 2), 'INDEX_FORMAT_UNSUPPORTED'],
    [
      'engine serialization version (T-M3)',
      (m) => (m.engine.serializationVersion = 99),
      'INDEX_FORMAT_UNSUPPORTED',
    ],
    ['analyzer version (T-M4)', (m) => (m.analyzer.version = 99), 'ANALYZER_MISMATCH'],
    [
      'analyzer fingerprint (T-M4)',
      (m) => (m.analyzer.options.minTokenLength = 3),
      'ANALYZER_MISMATCH',
    ],
    [
      'artifact path with a slash (T-O2)',
      (m) => (m.partitions[0].index.path = 'a/b.json'),
      'INDEX_FORMAT_UNSUPPORTED',
    ],
    [
      'artifact path with a scheme (T-O2)',
      (m) => (m.partitions[0].docStore.chunks[0].path = 'https://evil.example/x.json'),
      'INDEX_FORMAT_UNSUPPORTED',
    ],
  ];

  it.each(cases)('%s', async (_name, mutate, code) => {
    const json = manifestJson(artifacts);
    mutate(json);
    const { error, calls } = await run(serve(JSON.stringify(json)));
    expect(error).toBeInstanceOf(YourSearchError);
    expect((error as YourSearchError).code).toBe(code);
    expect(calls).toHaveLength(1); // no artifact request
  });
});

describe('loadManifest: bodies that are not a manifest (T-M5)', () => {
  const bodies: ReadonlyArray<[string, BodyInit | null]> = [
    ['HTML fallback page served with 200', '<!doctype html><html><body>Not found</body></html>'],
    ['JSON truncated during a deploy', artifacts.manifestText.slice(0, 200)],
    ['empty body', ''],
    ['no body', null],
    ['invalid UTF-8', new Uint8Array([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d])],
  ];

  it.each(bodies)('%s: retryable INDEX_FETCH_FAILED', async (_name, body) => {
    const { error } = await run(serve(body));
    expectClientError(error, 'INDEX_FETCH_FAILED', true);
  });

  it('names the likely causes when the body is not JSON', async () => {
    const { error } = await run(serve('<html></html>'));
    expect((error as Error).message).toMatch(/HTML fallback page|truncated/);
  });
});

describe('loadManifest: manifest size cap (T-M6)', () => {
  it('fails with INDEX_TOO_LARGE as soon as the body exceeds the cap, and cancels the read', async () => {
    const chunk = new Uint8Array(64 * 1024).fill(0x20);
    let pulls = 0;
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const { error } = await run(serve(endless));
    expectClientError(error, 'INDEX_TOO_LARGE', false);
    expect(cancelled).toBe(true);
    // 16 chunks fill the cap; the 17th exceeds it. Allow the stream's read-ahead.
    expect(pulls).toBeLessThanOrEqual(MAX_MANIFEST_BYTES / chunk.byteLength + 3);
  });

  it('rejects a manifest one byte over the cap', async () => {
    const { error } = await run(serve(artifacts.manifestText.padEnd(MAX_MANIFEST_BYTES + 1, ' ')));
    expectClientError(error, 'INDEX_TOO_LARGE', false);
  });
});

describe('loadManifest: HTTP and network failures (T-M8)', () => {
  it.each([404, 410, 500, 503])('HTTP %i: retryable, body released', async (status) => {
    const body = trackedStream([encoder.encode('<html>error</html>')]);
    const { error } = await run(serve(body.stream, { status }));
    const e = expectClientError(error, 'INDEX_FETCH_FAILED', true);
    expect(e.message).toContain(`HTTP ${status}`);
    expect(body.cancelled()).toBe(true);
  });

  it('network failure (fetch rejects): retryable, with the cause kept', async () => {
    const cause = new TypeError('Failed to fetch');
    const { error } = await run(() => Promise.reject(cause));
    const e = expectClientError(error, 'INDEX_FETCH_FAILED', true);
    expect(e.cause).toBe(cause);
    expect(e.message).toContain('TypeError: Failed to fetch');
  });

  it('connection reset while reading the body: retryable', async () => {
    let sent = false;
    const failing = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) controller.error(new TypeError('network error'));
        else {
          sent = true;
          controller.enqueue(encoder.encode(artifacts.manifestText.slice(0, 100)));
        }
      },
    });
    const { error } = await run(serve(failing));
    expectClientError(error, 'INDEX_FETCH_FAILED', true);
  });
});

describe('loadManifest: origin rule (T-O4, unit level)', () => {
  it('rejects a manifest finally served from another origin, without reading it', async () => {
    const body = trackedStream([encoder.encode(artifacts.manifestText)]);
    const { error } = await run(
      serve(body.stream, { url: 'https://cdn.example/search/manifest.json' }),
    );
    const e = expectClientError(error, 'INDEX_FETCH_FAILED', false);
    expect(e.message).toContain('https://cdn.example');
    expect(body.cancelled()).toBe(true);
  });

  it('checks the origin before the status', async () => {
    const { error } = await run(
      serve('missing', { status: 404, url: 'https://cdn.example/manifest.json' }),
    );
    expectClientError(error, 'INDEX_FETCH_FAILED', false);
  });
});

describe('loadManifest: declared index size (T-S1)', () => {
  const indexBytes = PARTITION.index.bytes;

  it('rejects an index declared above maxIndexRawBytes before any artifact request', async () => {
    const { error, calls } = await run(serve(artifacts.manifestText), {
      maxIndexRawBytes: indexBytes - 1,
    });
    const e = expectClientError(error, 'INDEX_TOO_LARGE', false);
    expect(e.message).toContain(String(indexBytes));
    expect(calls.map((c) => c.url)).toEqual([MANIFEST_URL.href]);
  });

  it('accepts an index declared exactly at the limit', async () => {
    const { result } = await run(serve(artifacts.manifestText), { maxIndexRawBytes: indexBytes });
    expect(result?.indexBytes).toBe(indexBytes);
  });

  it('sums the index files of every partition', async () => {
    // openIndex rejects several partitions later (T-M9, step S4); the declared size of all
    // of them still counts here, so an oversized multi-partition index is never downloaded.
    const json = manifestJson(artifacts);
    json.partitions.push({ ...json.partitions[0], id: 'second', documentCount: 0 });
    const { error } = await run(serve(JSON.stringify(json)), { maxIndexRawBytes: indexBytes });
    expectClientError(error, 'INDEX_TOO_LARGE', false);
    const { result } = await run(serve(JSON.stringify(json)), { maxIndexRawBytes: 2 * indexBytes });
    expect(result?.indexBytes).toBe(2 * indexBytes);
  });
});

describe('loadManifest: declared chunk size (per-chunk ceiling, S3 review decision)', () => {
  /** The fixture manifest with one chunk declaring `bytes`. */
  function withChunkBytes(bytes: number): string {
    const json = manifestJson(artifacts);
    json.partitions[0].docStore.chunks[0].bytes = bytes;
    return JSON.stringify(json);
  }

  it('rejects a chunk declared above maxIndexRawBytes before any artifact request', async () => {
    const limit = 10 * PARTITION.index.bytes;
    const { error, calls } = await run(serve(withChunkBytes(limit + 1)), {
      maxIndexRawBytes: limit,
    });
    const e = expectClientError(error, 'INDEX_TOO_LARGE', false);
    expect(e.message).toContain(String(limit + 1));
    expect(e.message).toContain('which also limits each chunk');
    expect(calls.map((c) => c.url)).toEqual([MANIFEST_URL.href]);
  });

  it('accepts a chunk declared exactly at the limit', async () => {
    const limit = 10 * PARTITION.index.bytes;
    const { result } = await run(serve(withChunkBytes(limit)), { maxIndexRawBytes: limit });
    expect(result?.indexBytes).toBe(PARTITION.index.bytes);
  });

  it('is not a cumulative limit: chunks summing above maxIndexRawBytes are accepted', async () => {
    const json = manifestJson(artifacts);
    const chunk = json.partitions[0].docStore.chunks[0];
    const limit = PARTITION.index.bytes;
    json.partitions[0].docStore.chunks = Array.from({ length: 10 }, (_, i) => ({
      ...chunk,
      path: `main.docs.${i}.json`,
      bytes: limit, // each at the limit, ten times the limit in total
    }));
    const { result, error } = await run(serve(JSON.stringify(json)), { maxIndexRawBytes: limit });
    expect(error).toBeUndefined();
    expect(result?.manifest.partitions[0]?.docStore.chunks).toHaveLength(10);
  });
});

describe('loadManifest: aborting the attempt', () => {
  it('rejects with ABORTED without a request when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const { error, calls } = await run(serve(artifacts.manifestText), {
      signal: controller.signal,
    });
    expectClientError(error, 'ABORTED', false);
    expect(calls).toHaveLength(0);
  });

  it('maps an abort during the request to ABORTED, not a fetch failure', async () => {
    const controller = new AbortController();
    const { error } = await run(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
          controller.abort();
        }),
      { signal: controller.signal },
    );
    expectClientError(error, 'ABORTED', false);
  });

  it('maps an abort while reading the body to ABORTED', async () => {
    const controller = new AbortController();
    const { error } = await run(
      (_url, init) => {
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(encoder.encode(artifacts.manifestText.slice(0, 50)));
            init.signal?.addEventListener('abort', () => {
              c.error(new DOMException('The operation was aborted.', 'AbortError'));
            });
          },
          pull() {
            controller.abort();
          },
        });
        return respond(stream, { url: MANIFEST_URL.href });
      },
      { signal: controller.signal },
    );
    expectClientError(error, 'ABORTED', false);
  });
});
