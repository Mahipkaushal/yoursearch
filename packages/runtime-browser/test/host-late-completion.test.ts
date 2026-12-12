/**
 * T-G3: a request that completes after the generation was invalidated resolves to error E
 * with `generationLost: true`, never to a result, even when core produced its response
 * from data verified before the invalidation.
 *
 * Core's responses are delayed by a gate (a wrapper around `openIndex`, mocked in this file
 * only), so the completion order is deterministic: core finishes, the generation is
 * invalidated, then the host sees the completion.
 */
import type * as Core from '@yoursearch/core';
import { describe, expect, it, vi } from 'vitest';

import { loadHost } from '../src/host/host.ts';
import { subtleSha256 } from '../src/host/integrity.ts';
import {
  buildArtifacts,
  deferred,
  doc,
  fileName,
  MANIFEST_URL,
  must,
  respond,
  serveSite,
} from './helpers.ts';

/** Query text -> promise that core's response for it waits for. */
const gates = vi.hoisted(() => new Map<string, Promise<void>>());
/** Query texts whose core response has been computed (before the gate). */
const computed = vi.hoisted(() => new Set<string>());

vi.mock('@yoursearch/core', async (importOriginal) => {
  const actual = await importOriginal<typeof Core>();
  const hold = <T>(q: unknown, pending: Promise<T>): Promise<T> => {
    const gate = typeof q === 'string' ? gates.get(q) : undefined;
    if (gate === undefined) return pending;
    return pending.then(async (value) => {
      computed.add(q as string);
      await gate;
      return value;
    });
  };
  return {
    ...actual,
    openIndex: (input: Core.OpenIndexInput): Core.SearchIndex => {
      const index = actual.openIndex(input);
      return {
        manifest: index.manifest,
        search: (request, options) => hold(request.q, index.search(request, options)),
        suggest: (request, options) => hold(request.q, index.suggest(request, options)),
      };
    },
  };
});

const artifacts = buildArtifacts(
  Array.from({ length: 30 }, (_, i) =>
    doc(`d${String(i).padStart(2, '0')}`, {
      content: `Words ${['alpha', 'omega'][i % 2] ?? ''} ${i}`,
    }),
  ),
  { filters: ['type'], docStore: { chunkTargetBytes: 1024 } },
);
const chunks = must(artifacts.manifest.partitions[0]).docStore.chunks.map((c) => c.path);
const lastChunk = must(chunks.at(-1));

describe('Host: completion after invalidation (T-G3)', () => {
  it('a search and a suggestion computed before the invalidation resolve to E', async () => {
    const { fetch } = serveSite(artifacts, (url) =>
      fileName(url) === lastChunk ? respond('gone', { status: 404, url: url.href }) : undefined,
    );
    const host = await loadHost({
      manifestUrl: MANIFEST_URL,
      maxIndexRawBytes: 25 * 1024 * 1024,
      docStoreCacheBytes: 8 * 1024 * 1024,
      reloadPaths: new Set(),
      fetch,
      sha256: subtleSha256(globalThis.crypto),
      signal: new AbortController().signal,
    });

    // Warm the cache for the first document so the gated search needs no fetch.
    const warm = await host.search({ q: 'd00', limit: 1 });
    expect(warm.ok).toBe(true);

    const gate = deferred<undefined>();
    gates.set('d00', gate.promise);
    gates.set('alp', gate.promise);
    const search = host.search({ q: 'd00', limit: 1 });
    const suggest = host.suggest({ q: 'alp' });
    await vi.waitFor(() => {
      expect(computed).toEqual(new Set(['d00', 'alp']));
    });

    // A search for a document in the last chunk hits the 404: the generation is lost.
    const lastDoc = (JSON.parse(must(artifacts.files.get(lastChunk))) as Array<{ id: string }>)[0];
    const failing = await host.search({ q: must(lastDoc).id, limit: 1 });
    expect(failing).toMatchObject({ ok: false, generationLost: true });
    const e = failing.ok ? undefined : failing.error;
    expect(e).toMatchObject({ code: 'INDEX_FETCH_FAILED' });

    // Core's responses arrive now; neither reaches the caller.
    gate.resolve(undefined);
    expect(await search).toEqual({ ok: false, error: e, generationLost: true });
    expect(await suggest).toEqual({ ok: false, error: e, generationLost: true });
  });
});
