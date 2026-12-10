import { createHash } from 'node:crypto';

import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  type FileRef,
  type IndexManifest,
  type SearchDocument,
} from '@yoursearch/core';

import type { FetchLike } from '../src/host/http.ts';

export const SITE = 'https://site.test';
export const MANIFEST_URL = new URL(`${SITE}/search/manifest.json`);

export const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

export function doc(id: string, overrides: Partial<SearchDocument> = {}): SearchDocument {
  return {
    id,
    type: 'doc',
    title: `Title ${id}`,
    content: `Content of document ${id} about search.`,
    url: `/docs/${id}`,
    tags: [],
    headings: [],
    authors: [],
    source: {
      sourceId: 'docs',
      adapter: 'markdown',
      format: 'markdown',
      location: `${id}.md`,
      contentHash: '0'.repeat(64),
    },
    ...overrides,
  };
}

export interface Artifacts {
  readonly manifest: IndexManifest;
  readonly manifestText: string;
  /** Artifact file name -> text. */
  readonly files: ReadonlyMap<string, string>;
}

/** Build real artifacts with core's public API, hashed and named like `yoursearch build`. */
export function buildArtifacts(docs: readonly SearchDocument[] = [doc('a'), doc('b')]): Artifacts {
  const built = buildIndex(docs, { filters: ['type'] });
  const files = new Map<string, string>();
  const ref = (name: string, text: string): FileRef => {
    const hash = sha256(text);
    const path = `${name}.${hash.slice(0, 16)}.json`;
    files.set(path, text);
    return { path, bytes: Buffer.byteLength(text, 'utf8'), sha256: hash };
  };
  const refs = new Map(
    built.partitions.map((p) => [
      p.id,
      {
        index: ref(`${p.id}.index`, p.index),
        chunks: p.docStoreChunks.map((c, i) =>
          ref(`${p.id}.docs.${String(i).padStart(4, '0')}`, c),
        ),
      },
    ]),
  );
  const unidentified = assembleManifest(
    built.manifest,
    { name: 'yoursearch', version: '0.0.0-test', adapters: [] },
    refs,
  );
  const manifest: IndexManifest = {
    ...unidentified,
    buildId: sha256(serializeManifest(unidentified)),
  };
  return { manifest, manifestText: serializeManifest(manifest), files };
}

/** Mutable JSON copy of a manifest, for tampering in tests. */
export const manifestJson = (artifacts: Artifacts): Record<string, any> =>
  JSON.parse(artifacts.manifestText) as Record<string, any>;

/** A Response whose final URL can be set, as a real fetch after redirects would report it. */
export function respond(
  body: BodyInit | null,
  init: ResponseInit & { readonly url?: string } = {},
): Response {
  const { url, ...rest } = init;
  const response = new Response(body, rest);
  if (url !== undefined) Object.defineProperty(response, 'url', { value: url });
  return response;
}

export interface FetchCall {
  readonly url: string;
  readonly init: RequestInit;
}

/** A recording fetch whose responses come from `handler`. */
export function fakeFetch(handler: (url: URL, init: RequestInit) => Response | Promise<Response>): {
  readonly fetch: FetchLike;
  readonly calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url: url.href, init });
    return Promise.resolve(handler(url, init));
  };
  return { fetch, calls };
}

/** Unwrap a value the test requires to be present. */
export function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}
