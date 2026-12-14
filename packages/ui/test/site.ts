/**
 * A real static site for integration tests: artifacts built with core's public API (named
 * and hashed like `yoursearch build`), served over HTTP by node:http on 127.0.0.1, with
 * per-path faults. Test code only.
 */
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  type FileRef,
  type IndexManifest,
  type IndexSettings,
  type SearchDocument,
} from '@yoursearch/core';

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

export function doc(
  id: string,
  content: string,
  overrides: Partial<SearchDocument> = {},
): SearchDocument {
  return {
    id,
    type: 'doc',
    title: `Title ${id}`,
    content,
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

export function buildArtifacts(
  docs: readonly SearchDocument[],
  settings: IndexSettings,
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

/** The document-store chunk file that holds document `id`. */
export function chunkOf(artifacts: Artifacts, id: string): string {
  for (const chunk of artifacts.manifest.partitions[0]?.docStore.chunks ?? []) {
    const docs = JSON.parse(artifacts.files.get(chunk.path) ?? '[]') as Array<{ id: string }>;
    if (docs.some((d) => d.id === id)) return chunk.path;
  }
  throw new Error(`no chunk holds ${id}`);
}

export interface Site {
  /** The manifest URL to give createSearchClient. */
  readonly manifestUrl: string;
  /** Answer `path` (a file name under /search/, or `manifest.json`) with this status. */
  fail(path: string, status: number): void;
  /** Stop failing every path. */
  heal(): void;
  /** Requests per path so far. */
  readonly requests: Map<string, number>;
  close(): Promise<void>;
}

export async function serveSite(artifacts: Artifacts): Promise<Site> {
  const faults = new Map<string, number>();
  const requests = new Map<string, number>();
  const server: Server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/').replace(
      /^\/search\//,
      '',
    );
    requests.set(path, (requests.get(path) ?? 0) + 1);
    const fault = faults.get(path);
    const body = path === 'manifest.json' ? artifacts.manifestText : artifacts.files.get(path);
    if (fault !== undefined || body === undefined) {
      res.writeHead(fault ?? 404, { 'content-type': 'text/plain' }).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    manifestUrl: `http://127.0.0.1:${String(port)}/search/manifest.json`,
    fail: (path, status) => faults.set(path, status),
    heal: () => {
      faults.clear();
    },
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => {
          if (error === undefined) resolve();
          else reject(error);
        });
      }),
  };
}

/** Poll `predicate` until it holds (real timers), or fail after `timeoutMs`. */
export async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor: condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
