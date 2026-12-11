/**
 * Search and suggestion parity in real browsers (T-P2, T-P3; M3-D13): for the CLI-built
 * fixture, the Worker and the main thread return exactly what the Node reference loader
 * (`openIndexFromDirectory`) returns: full-response equality, `buildId` included, for
 * searches with results, facets, filters, paging, a truncated query, suggestions, and
 * invalid requests (same class, code, and message).
 *
 * Error ownership across the executor boundary (T-W13, T-ER2): a core error from the Worker
 * and one from the main-thread fallback chunk are instances of the same class object in the
 * page, and that class is not `SearchClientError`.
 */
import type { SearchRequest, SuggestRequest } from '@yoursearch/core';
import { openIndexFromDirectory } from '@yoursearch/indexing';

import { expect, fixture, MODES, test, type Outcome } from './fixtures.ts';

type Request =
  | { readonly kind: 'search'; readonly request: SearchRequest }
  | { readonly kind: 'suggest'; readonly request: SuggestRequest };

const REQUESTS: readonly Request[] = [
  ...['search', 'install', 'configuration', 'cafe', 'café', 'tide tables', 'notes', 'zeta'].map(
    (q): Request => ({ kind: 'search', request: { q } }),
  ),
  { kind: 'search', request: { q: 'search', facets: true } },
  { kind: 'search', request: { q: 'search', filters: { type: ['post'] } } },
  { kind: 'search', request: { q: 'search', offset: 1, limit: 2 } },
  { kind: 'search', request: { q: '', facets: true, limit: 50 } },
  { kind: 'search', request: { q: 'serach', prefix: false } },
  { kind: 'search', request: { q: Array.from({ length: 120 }, (_, i) => `t${i}`).join(' ') } },
  ...['conf', 'ins', 'se', 'ti', 'caf'].map((q): Request => ({ kind: 'suggest', request: { q } })),
  { kind: 'suggest', request: { q: 'se', filters: { type: ['doc'] } } },
  // Invalid requests (T-P3).
  { kind: 'search', request: { q: 'search', limit: 0 } },
  { kind: 'search', request: { q: 'search', offset: -1 } },
  { kind: 'suggest', request: { q: 'se', limit: 1000 } },
];

/** The response fields the coverage check below looks at. */
interface ResponseShape {
  readonly results?: readonly unknown[];
  readonly facets?: unknown;
  readonly query?: { readonly truncated?: boolean };
  readonly suggestions?: readonly unknown[];
  readonly buildId?: string;
}

type Comparable =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: { name: string; code: unknown; message: string } };

async function expectedResponses(): Promise<Comparable[]> {
  const loaded = await openIndexFromDirectory(fixture.dir);
  const out: Comparable[] = [];
  for (const r of REQUESTS) {
    try {
      const value =
        r.kind === 'search'
          ? await loaded.index.search(r.request)
          : await loaded.index.suggest(r.request);
      // Through JSON: the page returns plain data, so compare plain data.
      out.push({ ok: true, value: JSON.parse(JSON.stringify(value)) as unknown });
    } catch (error) {
      const e = error as { name: string; code: unknown; message: string };
      out.push({ ok: false, error: { name: e.name, code: e.code, message: e.message } });
    }
  }
  return out;
}

const comparable = (outcome: Outcome): Comparable =>
  outcome.ok
    ? { ok: true, value: JSON.parse(JSON.stringify(outcome.value)) as unknown }
    : {
        ok: false,
        error: {
          name: outcome.error.name,
          code: outcome.error.code,
          message: outcome.error.message,
        },
      };

test('T-P2, T-P3, T-W13: Node = main thread = Worker, and core errors share one class', async ({
  harness,
}) => {
  const expected = await expectedResponses();
  const values = expected.flatMap((e) => (e.ok ? [e.value as ResponseShape] : []));
  // The request set exercises every response kind.
  expect(values.some((v) => (v.results?.length ?? 0) > 1)).toBe(true);
  expect(values.some((v) => v.facets !== undefined)).toBe(true);
  expect(values.some((v) => v.query?.truncated === true)).toBe(true);
  expect(values.some((v) => (v.suggestions?.length ?? 0) > 0)).toBe(true);
  expect(expected.filter((e) => !e.ok)).toHaveLength(3);
  for (const v of values) expect(v.buildId).toBe(fixture.manifest.buildId);

  const coreClassIds = new Set<number>();
  for (const mode of MODES) {
    const id = await harness.create(mode.spec);
    await harness.preload(id);
    expect(await harness.state(id)).toMatchObject({ status: 'ready', execution: mode.name });
    for (const [i, r] of REQUESTS.entries()) {
      const outcome = await harness.run(id, r.kind, r.request);
      expect(comparable(outcome), `${mode.name}: ${JSON.stringify(r)}`).toEqual(expected[i]);
      if (!outcome.ok) {
        expect(outcome.error.kind).toBe('core');
        coreClassIds.add(outcome.error.classId);
      }
    }
  }
  // One YourSearchError class for both modes, distinct from SearchClientError.
  expect(coreClassIds.size).toBe(1);
  expect(coreClassIds.has(await harness.clientErrorClassId())).toBe(false);
});
