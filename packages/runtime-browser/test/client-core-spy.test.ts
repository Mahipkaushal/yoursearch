/**
 * Client behaviour that needs a hand on core (mocked in this file only):
 *
 * - T-ER6: caller signals never reach core, so core's own ABORTED never reaches a caller.
 * - T-ER4: an unexpected exception during a query is `INTERNAL_ERROR` with its cause, and
 *   the client stays ready.
 * - T-G4: on the main-thread path, a response core finishes after the generation was lost
 *   never reaches its caller, who receives the same E as everyone else.
 */
import type * as Core from '@yoursearch/core';
import { describe, expect, it, vi } from 'vitest';

import { createClient } from '../src/client.ts';
import { SearchClientError } from '../src/errors.ts';
import { createLocalLaunch } from '../src/executor/local-executor.ts';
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
  settle,
} from './helpers.ts';

/** Options objects core's search and suggest were called with. */
const coreOptions = vi.hoisted(() => [] as unknown[]);
/** Query text -> promise that core's response waits for. */
const gates = vi.hoisted(() => new Map<string, Promise<void>>());
/** Query text -> exception core throws synchronously. */
const throws = vi.hoisted(() => new Map<string, Error>());

vi.mock('@yoursearch/core', async (importOriginal) => {
  const actual = await importOriginal<typeof Core>();
  const hold = <T>(q: string, pending: Promise<T>): Promise<T> => {
    const gate = gates.get(q);
    return gate === undefined
      ? pending
      : pending.then(async (value) => {
          await gate;
          return value;
        });
  };
  const check = (q: string, options: unknown): void => {
    coreOptions.push(options);
    const error = throws.get(q);
    if (error !== undefined) throw error;
  };
  return {
    ...actual,
    openIndex: (input: Core.OpenIndexInput): Core.SearchIndex => {
      const index = actual.openIndex(input);
      return {
        manifest: index.manifest,
        search: (request, options) => {
          check(request.q, options);
          return hold(request.q, index.search(request, options));
        },
        suggest: (request, options) => {
          check(request.q, options);
          return hold(request.q, index.suggest(request, options));
        },
      };
    },
  };
});

const artifacts = buildArtifacts(
  Array.from({ length: 30 }, (_, i) =>
    doc(`d${String(i).padStart(2, '0')}`, {
      content: `Words ${['alpha', 'omega'][i % 2] ?? ''} unique${i}`,
    }),
  ),
  { filters: ['type'], docStore: { chunkTargetBytes: 1024 } },
);
const chunkPaths = must(artifacts.manifest.partitions[0]).docStore.chunks.map((c) => c.path);
/** The chunk holding document d29, which the failing search needs. */
const chunkOfD29 = must(
  chunkPaths.find((path) =>
    (JSON.parse(must(artifacts.files.get(path))) as Array<{ id: string }>).some(
      (d) => d.id === 'd29',
    ),
  ),
);

function client(intercept?: Parameters<typeof serveSite>[1]) {
  const { fetch } = serveSite(artifacts, intercept);
  return createClient(
    { manifestUrl: MANIFEST_URL.href, worker: false },
    createLocalLaunch({ fetch, sha256: subtleSha256(globalThis.crypto) }),
  );
}

describe('core boundary', () => {
  it('T-ER6: caller signals are never passed to core', async () => {
    coreOptions.length = 0;
    const c = client();
    const controller = new AbortController();
    await c.search({ q: 'alpha' }, { signal: controller.signal });
    await c.suggest({ q: 'alp' }, { signal: controller.signal });
    const aborted = c.search({ q: 'omega' }, { signal: controller.signal });
    controller.abort();
    await expect(aborted).rejects.toBeInstanceOf(SearchClientError);
    expect(coreOptions.length).toBeGreaterThanOrEqual(2);
    for (const options of coreOptions) expect(options).toBeUndefined();
  });

  it('T-ER4 (query): an unexpected exception is INTERNAL_ERROR with its cause; the client stays ready', async () => {
    const bug = new TypeError('engine bug');
    throws.set('boom', bug);
    const c = client();
    const error = await c.search({ q: 'boom' }).catch((e: unknown) => e);
    throws.clear();
    expect(error).toBeInstanceOf(SearchClientError);
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR', retryable: true, cause: bug });
    expect((error as Error).message).toContain('TypeError: engine bug');
    expect(c.state.status).toBe('ready');
    expect((await c.search({ q: 'alpha' })).total).toBeGreaterThan(0);
  });
});

describe('T-G4: a completion after the loss is discarded at the delivery point', () => {
  it('the gated suggestion gets the same E as the failing search', async () => {
    const held = deferred<Response>();
    const c = client((url) => (fileName(url) === chunkOfD29 ? held.promise : undefined));
    await c.preload();

    const gate = deferred<undefined>();
    gates.set('alp', gate.promise);
    // Core computes the suggestion now, but its response waits for the gate.
    const suggestion = c.suggest({ q: 'alp' }).catch((e: unknown) => e);
    // A search that needs the last chunk, which then disappears.
    const failing = c
      .search({ q: 'unique29', prefix: false, fuzzy: false })
      .catch((e: unknown) => e);
    await settle();
    held.resolve(respond('gone', { status: 404 }));
    const E = await failing;
    expect(E).toMatchObject({ code: 'INDEX_FETCH_FAILED' });
    expect(c.state.status).toBe('error');

    gate.resolve(undefined);
    expect(await suggestion).toBe(E);
    gates.clear();
  });
});
