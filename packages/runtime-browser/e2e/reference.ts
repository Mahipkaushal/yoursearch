/**
 * The Node reference for the browser suites: what `openIndexFromDirectory` (the M2 loader)
 * returns for the fixture build, in the plain-data form the page returns, and which
 * document-store chunks a search hydrates (from the chunk files themselves).
 */
import type { SearchRequest, SuggestRequest } from '@yoursearch/core';
import { openIndexFromDirectory } from '@yoursearch/indexing';

import { artifactBytes, fixture, type Fixture, type Outcome } from './fixtures.ts';

export type Request =
  | { readonly kind: 'search'; readonly request: SearchRequest }
  | { readonly kind: 'suggest'; readonly request: SuggestRequest };

/** An outcome reduced to what must be equal across Node, the main thread, and the Worker. */
export type Comparable =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: { name: string; code: unknown; message: string } };

/** Through JSON: the page returns plain data, so compare plain data. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown;

export const comparable = (outcome: Outcome): Comparable =>
  outcome.ok
    ? { ok: true, value: plain(outcome.value) }
    : {
        ok: false,
        error: {
          name: outcome.error.name,
          code: outcome.error.code,
          message: outcome.error.message,
        },
      };

type Loaded = Awaited<ReturnType<typeof openIndexFromDirectory>>;
const loaded = new Map<Fixture, Promise<Loaded>>();
const open = (build: Fixture): Promise<Loaded> => {
  let index = loaded.get(build);
  if (index === undefined) {
    index = openIndexFromDirectory(build.dir);
    loaded.set(build, index);
  }
  return index;
};

/** What the Node loader returns for each request, in order. */
export async function expected(
  requests: readonly Request[],
  build: Fixture = fixture,
): Promise<Comparable[]> {
  const { index } = await open(build);
  const out: Comparable[] = [];
  for (const r of requests) {
    try {
      const value =
        r.kind === 'search' ? await index.search(r.request) : await index.suggest(r.request);
      out.push({ ok: true, value: plain(value) });
    } catch (error) {
      const e = error as { name: string; code: unknown; message: string };
      out.push({ ok: false, error: { name: e.name, code: e.code, message: e.message } });
    }
  }
  return out;
}

/** URL paths of the chunks holding the results of `request` (what hydrating it fetches). */
export async function chunksFor(
  request: SearchRequest,
  build: Fixture = fixture,
): Promise<string[]> {
  const chunkOf = new Map<string, string>();
  for (const path of build.chunkPaths) {
    const docs = JSON.parse(new TextDecoder().decode(artifactBytes(build, path))) as Array<{
      id: string;
    }>;
    for (const doc of docs) chunkOf.set(doc.id, path);
  }
  const { index } = await open(build);
  const { results } = await index.search(request);
  return [...new Set(results.map((r) => chunkOf.get(r.id) ?? `missing:${r.id}`))].sort();
}
