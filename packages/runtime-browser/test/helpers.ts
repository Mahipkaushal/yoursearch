import { createHash } from 'node:crypto';

import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  type FileRef,
  type IndexManifest,
  type IndexSettings,
  type SearchDocument,
  type UnidentifiedManifest,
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
  /** Artifact file name -> raw bytes, served instead of `files` (non-UTF-8 test content). */
  readonly binary?: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}

/** Build real artifacts with core's public API, hashed and named like `yoursearch build`. */
export function buildArtifacts(
  docs: readonly SearchDocument[] = [doc('a'), doc('b')],
  settings: IndexSettings = { filters: ['type'] },
): Artifacts {
  const built = buildIndex(docs, settings);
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

/** The URL an artifact is served at, next to the manifest. */
export const artifactHref = (path: string): string => new URL(path, MANIFEST_URL).href;

/** Artifact file name of a URL (the last path segment). */
export const fileName = (url: URL): string => url.pathname.split('/').at(-1) ?? '';

/**
 * A recording fetch serving `artifacts` like a static host: the manifest at `MANIFEST_URL`,
 * files next to it, 404 otherwise. `intercept` may answer a request first (return a Response
 * or a promise of one) or pass it on (return `undefined`).
 */
export function serveSite(
  artifacts: Artifacts,
  intercept?: (url: URL, init: RequestInit) => Response | Promise<Response> | undefined,
): { readonly fetch: FetchLike; readonly calls: FetchCall[] } {
  return fakeFetch((url, init) => {
    const custom = intercept?.(url, init);
    if (custom !== undefined) return custom;
    if (url.href === MANIFEST_URL.href) return respond(artifacts.manifestText, { url: url.href });
    const body = artifacts.binary?.get(fileName(url)) ?? artifacts.files.get(fileName(url));
    return body === undefined
      ? respond('not found', { status: 404, url: url.href })
      : respond(body, { url: url.href });
  });
}

/**
 * Replace the content of one artifact and re-declare its size and SHA-256 in the manifest
 * (new `buildId`), as a build that wrote that content would. The path stays the same.
 */
export function replaceFile(
  artifacts: Artifacts,
  path: string,
  content: string | Uint8Array<ArrayBuffer>,
): Artifacts {
  const bytes =
    typeof content === 'string' ? Buffer.byteLength(content, 'utf8') : content.byteLength;
  const update = (ref: FileRef): FileRef =>
    ref.path === path ? { path, bytes, sha256: sha256(content) } : ref;
  const { buildId: _old, ...rest } = artifacts.manifest;
  const unidentified: UnidentifiedManifest = {
    ...rest,
    partitions: rest.partitions.map((p) => ({
      ...p,
      index: update(p.index),
      docStore: { ...p.docStore, chunks: p.docStore.chunks.map(update) },
    })),
  };
  const manifest: IndexManifest = {
    ...unidentified,
    buildId: sha256(serializeManifest(unidentified)),
  };
  const files = new Map(artifacts.files);
  const binary = new Map(artifacts.binary);
  if (typeof content === 'string') {
    files.set(path, content);
    binary.delete(path);
  } else {
    binary.set(path, content);
  }
  return { manifest, manifestText: serializeManifest(manifest), files, binary };
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: Error): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Let pending promise reactions and stream reads run. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Default bound of `waitFor`: far above any real wait, so only a hang reaches it. */
export const WAIT_FOR_TIMEOUT_MS = 5_000;

/**
 * Wait until `condition()` holds, letting timers, promise reactions, message ports, and
 * stream reads run between checks. Rejects once `timeoutMs` has passed without it. The
 * bound exists only in tests: the runtime itself has no startup or loading timeout (T3).
 */
export async function waitFor(
  condition: () => boolean,
  what: string,
  timeoutMs: number = WAIT_FOR_TIMEOUT_MS,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() >= deadline) {
      throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
    }
    await settle();
  }
}
