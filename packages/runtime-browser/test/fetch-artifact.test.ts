import { createHash, randomBytes } from 'node:crypto';

import type { FileRef } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import { SearchClientError, serializeError } from '../src/errors.ts';
import {
  ArtifactError,
  decodeArtifactText,
  fetchArtifact,
  type FetchArtifactOptions,
  type FetchedArtifact,
} from '../src/host/fetch-artifact.ts';
import { subtleSha256 } from '../src/host/integrity.ts';
import { loadManifest } from '../src/host/load-manifest.ts';
import {
  buildArtifacts,
  doc,
  fakeFetch,
  MANIFEST_URL,
  must,
  respond,
  sha256,
  SITE,
  type FetchCall,
} from './helpers.ts';

const encoder = new TextEncoder();
const MiB = 1024 * 1024;

/** Bytes backed by a plain ArrayBuffer, as Response bodies and crypto.subtle require. */
type Bytes = Uint8Array<ArrayBuffer>;

// A fixture with non-ASCII content, so chunk boundaries can split multi-byte characters.
const artifacts = buildArtifacts([
  doc('a', { content: 'Café crème and 東京 notes about search. '.repeat(20) }),
  doc('b'),
]);
const partition = (() => {
  const p = artifacts.manifest.partitions[0];
  if (p === undefined) throw new Error('fixture build has no partition');
  return p;
})();
const INDEX = partition.index;
const CHUNK = (() => {
  const c = partition.docStore.chunks[0];
  if (c === undefined) throw new Error('fixture build has no chunk');
  return c;
})();
const textOf = (ref: FileRef): string => {
  const text = artifacts.files.get(ref.path);
  if (text === undefined) throw new Error(`no file ${ref.path}`);
  return text;
};
const bytesOf = (ref: FileRef): Uint8Array<ArrayBuffer> => encoder.encode(textOf(ref));
const urlOf = (ref: FileRef): URL => new URL(ref.path, MANIFEST_URL);

/** Run fetchArtifact with responses from `handler`. */
async function get(
  handler: Parameters<typeof fakeFetch>[0],
  overrides: Partial<FetchArtifactOptions> = {},
): Promise<{ result?: FetchedArtifact; error?: unknown; calls: FetchCall[] }> {
  const { fetch, calls } = fakeFetch(handler);
  const ref = overrides.ref ?? INDEX;
  try {
    const result = await fetchArtifact({
      ref,
      url: urlOf(ref),
      origin: SITE,
      maxBytes: 25 * MiB,
      reloadPaths: new Set(),
      sha256: subtleSha256(globalThis.crypto),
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
  (url: URL) =>
    respond(body, { url: url.href, ...init });

/** A stream that delivers `bytes` in pieces of `size` and records cancellation. */
function pieces(
  bytes: Uint8Array,
  size: number,
): { stream: ReadableStream<Uint8Array>; cancelled: () => boolean } {
  let offset = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + size));
      offset += size;
    },
    cancel() {
      cancelled = true;
    },
  });
  return { stream, cancelled: () => cancelled };
}

function expectArtifactError(
  error: unknown,
  code: string,
  reason: string,
  retryable: boolean,
): ArtifactError {
  expect(error).toBeInstanceOf(ArtifactError);
  const e = error as ArtifactError;
  expect(e.code).toBe(code);
  expect(e.reason).toBe(reason);
  expect(e.retryable).toBe(retryable);
  return e;
}

describe('subtleSha256 (crypto.subtle only)', () => {
  it('matches node:crypto over the exact bytes', async () => {
    const digest = subtleSha256(globalThis.crypto);
    expect(digest).toBeDefined();
    for (const size of [0, 1, 63, 64, 65, 100_000]) {
      const bytes = new Uint8Array(randomBytes(size));
      expect(await must(digest)(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
  });

  it('is undefined where crypto.subtle is missing (insecure contexts)', () => {
    expect(subtleSha256(undefined)).toBeUndefined();
    expect(subtleSha256({})).toBeUndefined();
  });
});

describe('fetchArtifact: verified downloads', () => {
  it('returns exactly the served bytes, verified', async () => {
    const { result, calls } = await get(serve(bytesOf(INDEX)));
    expect(result?.integrity).toBe('verified');
    expect(result?.bytes).toEqual(bytesOf(INDEX));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(urlOf(INDEX).href);
    expect(calls[0]?.init).toMatchObject({
      cache: 'default',
      credentials: 'same-origin',
      redirect: 'follow',
    });
  });

  it('passes the attempt signal to the request', async () => {
    const controller = new AbortController();
    const { calls } = await get(serve(bytesOf(INDEX)), { signal: controller.signal });
    expect(calls[0]?.init.signal).toBe(controller.signal);
  });

  it.each([1, 7, 4096])(
    'reassembles %i-byte pieces, including split multi-byte characters',
    async (size) => {
      const { stream } = pieces(bytesOf(CHUNK), size);
      const { result } = await get(serve(stream), { ref: CHUNK });
      expect(result?.integrity).toBe('verified');
      expect(decodeArtifactText(must(result).bytes, CHUNK.path)).toBe(textOf(CHUNK));
      expect(textOf(CHUNK)).toContain('東京');
    },
  );

  it('reports cumulative progress ending at the declared size', async () => {
    const seen: number[] = [];
    const { stream } = pieces(bytesOf(INDEX), 500);
    await get(serve(stream), { onProgress: (n) => seen.push(n) });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(INDEX.bytes);
  });

  it('accepts an empty file declared as 0 bytes', async () => {
    const empty: FileRef = { path: 'empty.json', bytes: 0, sha256: sha256('') };
    for (const body of [null, '']) {
      const { result } = await get(serve(body), { ref: empty });
      expect(result?.integrity).toBe('verified');
      expect(result?.bytes.byteLength).toBe(0);
    }
  });
});

describe('fetchArtifact: the declared size is checked against decoded body bytes', () => {
  it('ignores a Content-Length header that understates the body', async () => {
    const { result } = await get(
      serve(bytesOf(INDEX), { headers: { 'Content-Length': String(INDEX.bytes - 10) } }),
    );
    expect(result?.integrity).toBe('verified');
  });

  it('ignores a Content-Length header that matches the declared size when the body is longer', async () => {
    const longer = new Uint8Array([...bytesOf(INDEX), 0x20]);
    const { error } = await get(
      serve(longer, { headers: { 'Content-Length': String(INDEX.bytes) } }),
    );
    expectArtifactError(error, 'INDEX_INTEGRITY_FAILED', 'size', true);
  });
});

describe('fetchArtifact: bodies longer than declared (T-S2)', () => {
  it('stops reading at the first chunk past the declared size and cancels the body', async () => {
    const piece = new Uint8Array(64 * 1024).fill(0x20);
    let pulls = 0;
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(piece);
      },
      cancel() {
        cancelled = true;
      },
    });
    const big: FileRef = { path: 'big.json', bytes: 200 * 1024, sha256: '0'.repeat(64) };
    const { error } = await get(serve(endless), { ref: big });
    const e = expectArtifactError(error, 'INDEX_INTEGRITY_FAILED', 'size', true);
    expect(e.reloadOnRetry).toBe(true);
    expect(cancelled).toBe(true);
    // Four 64 KiB pieces cross 200 KiB; allow the stream's read-ahead.
    expect(pulls).toBeLessThanOrEqual(4 + 3);
  });

  it('rejects a body that is one byte longer than declared', async () => {
    const { error } = await get(serve(new Uint8Array([...bytesOf(INDEX), 0x0a])));
    expectArtifactError(error, 'INDEX_INTEGRITY_FAILED', 'size', true);
  });
});

describe('fetchArtifact: bodies shorter than declared or cut off (T-S3)', () => {
  it('rejects a body that ends early', async () => {
    const { error } = await get(serve(bytesOf(INDEX).slice(0, INDEX.bytes - 1)));
    const e = expectArtifactError(error, 'INDEX_INTEGRITY_FAILED', 'size', true);
    expect(e.message).toContain(`of the declared ${INDEX.bytes} bytes`);
  });

  it('rejects a missing body when bytes are declared', async () => {
    const { error } = await get(serve(null));
    expectArtifactError(error, 'INDEX_INTEGRITY_FAILED', 'size', true);
  });

  it('rejects a stream that fails before completion as a retryable network failure', async () => {
    const cause = new TypeError('network error');
    let sent = false;
    const failing = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) controller.error(cause);
        else {
          sent = true;
          controller.enqueue(bytesOf(INDEX).slice(0, 100));
        }
      },
    });
    const { error } = await get(serve(failing));
    const e = expectArtifactError(error, 'INDEX_FETCH_FAILED', 'network', true);
    expect(e.cause).toBe(cause);
    expect(e.reloadOnRetry).toBe(false);
  });
});

describe('fetchArtifact: request failures', () => {
  it('rejects a declared size above the per-file ceiling before any request', async () => {
    const { error, calls } = await get(serve(bytesOf(INDEX)), { maxBytes: INDEX.bytes - 1 });
    expectArtifactError(error, 'INDEX_TOO_LARGE', 'too-large', false);
    expect(calls).toHaveLength(0);
  });

  it.each([404, 410, 500, 503])(
    'HTTP %i: retryable, status recorded, body released',
    async (status) => {
      const { stream, cancelled } = pieces(encoder.encode('<html>missing</html>'), 64);
      const { error } = await get(serve(stream, { status }));
      const e = expectArtifactError(error, 'INDEX_FETCH_FAILED', 'http-status', true);
      expect(e.status).toBe(status);
      expect(e.reloadOnRetry).toBe(false);
      expect(cancelled()).toBe(true);
    },
  );

  it('rejects an artifact served from another origin after a redirect, not retryable', async () => {
    const { stream, cancelled } = pieces(bytesOf(INDEX), 1024);
    const { error } = await get(serve(stream, { url: `https://cdn.example/${INDEX.path}` }));
    const e = expectArtifactError(error, 'INDEX_FETCH_FAILED', 'origin', false);
    expect(e.message).toContain('https://cdn.example');
    expect(cancelled()).toBe(true);
  });

  it('maps a rejected request to a retryable network failure', async () => {
    const { error } = await get(() => Promise.reject(new TypeError('Failed to fetch')));
    expectArtifactError(error, 'INDEX_FETCH_FAILED', 'network', true);
  });
});

describe('fetchArtifact: SHA-256 (T-I1, T-I3)', () => {
  const corrupted = (() => {
    const bytes = bytesOf(INDEX);
    bytes[10] = bytes[10] === 0x20 ? 0x21 : 0x20; // same length, different content
    return bytes;
  })();

  it('rejects content of the right length with the wrong hash (T-I1)', async () => {
    const { error } = await get(serve(corrupted));
    const e = expectArtifactError(error, 'INDEX_INTEGRITY_FAILED', 'sha256', true);
    expect(e.reloadOnRetry).toBe(true);
    expect(e.path).toBe(INDEX.path);
  });

  it('reports integrity unavailable without crypto.subtle (T-I3)', async () => {
    const { result } = await get(serve(bytesOf(INDEX)), { sha256: undefined });
    expect(result?.integrity).toBe('unavailable');
    // Without a hash function, same-length corruption cannot be detected; that is the
    // documented meaning of 'unavailable'.
    const { result: unverified } = await get(serve(corrupted), { sha256: undefined });
    expect(unverified?.integrity).toBe('unavailable');
  });

  it('still enforces the exact length without crypto.subtle (T-I3)', async () => {
    const longer = await get(serve(new Uint8Array([...bytesOf(INDEX), 0x20])), {
      sha256: undefined,
    });
    expectArtifactError(longer.error, 'INDEX_INTEGRITY_FAILED', 'size', true);
    const shorter = await get(serve(bytesOf(INDEX).slice(1)), { sha256: undefined });
    expectArtifactError(shorter.error, 'INDEX_INTEGRITY_FAILED', 'size', true);
  });

  it('hashes exactly the downloaded bytes', async () => {
    const hashed: Uint8Array[] = [];
    const digest = subtleSha256(globalThis.crypto);
    const { result } = await get(serve(bytesOf(INDEX)), {
      sha256: (bytes) => {
        hashed.push(bytes.slice());
        return must(digest)(bytes);
      },
    });
    expect(result?.integrity).toBe('verified');
    expect(hashed).toEqual([bytesOf(INDEX)]);
  });
});

describe('decodeArtifactText (T-I5)', () => {
  it('decodes valid UTF-8 artifact text', () => {
    expect(decodeArtifactText(bytesOf(CHUNK), CHUNK.path)).toBe(textOf(CHUNK));
  });

  it('rejects invalid UTF-8 as a retryable integrity failure that reloads on retry', () => {
    let error: unknown;
    try {
      decodeArtifactText(new Uint8Array([0x5b, 0x22, 0xc3, 0x28, 0x22, 0x5d]), CHUNK.path);
    } catch (e) {
      error = e;
    }
    const e = expectArtifactError(error, 'INDEX_INTEGRITY_FAILED', 'encoding', true);
    expect(e.reloadOnRetry).toBe(true);
  });
});

describe('retry with cache: reload for paths that failed verification (M3-D16)', () => {
  /** A server behind an HTTP cache that holds a corrupt copy until a reload bypasses it. */
  const cachedCorruptServer = (good: Bytes, bad: Bytes) => (url: URL, init: RequestInit) =>
    respond(init.cache === 'reload' ? good : bad, { url: url.href });

  it.each([
    ['hash mismatch', (b: Bytes): Bytes => b.map((x, i) => (i === 5 ? x ^ 1 : x))],
    ['truncated copy', (b: Bytes): Bytes => b.slice(0, b.byteLength - 3)],
  ])('%s: the next attempt fetches the failed path with cache reload', async (_name, damage) => {
    const good = bytesOf(INDEX);
    const handler = cachedCorruptServer(good, damage(good));
    const reloadPaths = new Set<string>();

    const first = await get(handler, { reloadPaths });
    expect(first.calls[0]?.init.cache).toBe('default');
    expect(first.error).toBeInstanceOf(ArtifactError);
    const failure = first.error as ArtifactError;
    expect(failure.reloadOnRetry).toBe(true);
    if (failure.reloadOnRetry) reloadPaths.add(failure.path);

    const second = await get(handler, { reloadPaths });
    expect(second.calls[0]?.init.cache).toBe('reload');
    expect(second.result?.integrity).toBe('verified');
  });

  it('does not bypass the cache after a network failure', async () => {
    const first = await get(() => Promise.reject(new TypeError('offline')));
    expect((first.error as ArtifactError).reloadOnRetry).toBe(false);
    const second = await get(serve(bytesOf(INDEX)), { reloadPaths: new Set() });
    expect(second.calls[0]?.init.cache).toBe('default');
  });

  it('only reloads the listed paths', async () => {
    const { calls } = await get(serve(bytesOf(INDEX)), { reloadPaths: new Set(['other.json']) });
    expect(calls[0]?.init.cache).toBe('default');
  });
});

describe('fetchArtifact: aborting the attempt', () => {
  it('rejects with ABORTED and no request when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const { error, calls } = await get(serve(bytesOf(INDEX)), { signal: controller.signal });
    expect(error).toBeInstanceOf(SearchClientError);
    expect((error as SearchClientError).code).toBe('ABORTED');
    expect(calls).toHaveLength(0);
  });

  it('maps an abort while reading the body to ABORTED', async () => {
    const controller = new AbortController();
    const { error } = await get(
      (url, init) => {
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(bytesOf(INDEX).slice(0, 10));
            init.signal?.addEventListener('abort', () => {
              c.error(new DOMException('The operation was aborted.', 'AbortError'));
            });
          },
          pull() {
            controller.abort();
          },
        });
        return respond(stream, { url: url.href });
      },
      { signal: controller.signal },
    );
    expect((error as SearchClientError).code).toBe('ABORTED');
  });

  it('does not return a result when aborted while hashing', async () => {
    const controller = new AbortController();
    const digest = subtleSha256(globalThis.crypto);
    const { result, error } = await get(serve(bytesOf(INDEX)), {
      signal: controller.signal,
      sha256: (bytes) => {
        controller.abort();
        return must(digest)(bytes);
      },
    });
    expect(result).toBeUndefined();
    expect((error as SearchClientError).code).toBe('ABORTED');
  });
});

describe('ArtifactError at the executor boundary', () => {
  it('serializes as a plain client error without host-only details', () => {
    const error = new ArtifactError('INDEX_INTEGRITY_FAILED', 'bad hash', {
      path: 'x.json',
      reason: 'sha256',
      retryable: true,
    });
    expect(error.name).toBe('SearchClientError');
    expect(serializeError(error)).toEqual({
      origin: 'client',
      code: 'INDEX_INTEGRITY_FAILED',
      message: 'bad hash',
      retryable: true,
    });
  });
});

describe('maxIndexRawBytes raised or lowered (T-S6, manifest and artifact stages together)', () => {
  const large = buildArtifacts(
    Array.from({ length: 120 }, (_, i) => doc(`doc-${String(i).padStart(3, '0')}`)),
  );
  const largeIndex = must(large.manifest.partitions[0]).index;
  const server = (url: URL) => {
    if (url.pathname.endsWith('/manifest.json')) {
      return respond(large.manifestText, { url: url.href });
    }
    const name = url.pathname.split('/').at(-1) ?? '';
    const text = large.files.get(name);
    return text === undefined
      ? respond('missing', { status: 404, url: url.href })
      : respond(text, { url: url.href });
  };

  async function loadIndex(limit: number) {
    const { fetch, calls } = fakeFetch(server);
    const signal = new AbortController().signal;
    try {
      const loaded = await loadManifest({
        manifestUrl: MANIFEST_URL,
        maxIndexRawBytes: limit,
        fetch,
        signal,
      });
      const artifact = await fetchArtifact({
        ref: largeIndex,
        url: loaded.artifactUrl(largeIndex),
        origin: loaded.origin,
        maxBytes: limit,
        reloadPaths: new Set(),
        sha256: subtleSha256(globalThis.crypto),
        fetch,
        signal,
      });
      return { artifact, calls };
    } catch (error) {
      return { error, calls };
    }
  }

  it('a lowered limit rejects the index before it is downloaded', async () => {
    const { error, calls } = await loadIndex(largeIndex.bytes - 1);
    expect((error as SearchClientError).code).toBe('INDEX_TOO_LARGE');
    expect(calls).toHaveLength(1); // the manifest only
  });

  it('a limit at or above the declared size loads and verifies the index', async () => {
    for (const limit of [largeIndex.bytes, largeIndex.bytes * 4]) {
      const { artifact, calls } = await loadIndex(limit);
      expect(artifact?.integrity).toBe('verified');
      expect(artifact?.bytes.byteLength).toBe(largeIndex.bytes);
      expect(calls).toHaveLength(2);
    }
  });
});
