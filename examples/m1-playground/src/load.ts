import { createHash } from 'node:crypto';

import {
  assembleManifest,
  buildIndex,
  openIndex,
  parseManifest,
  parseSerializedPartition,
  serializeManifest,
  type FileRef,
  type IndexSettings,
  type SearchDocument,
  type SearchIndex,
  type StoredDocument,
} from '@yoursearch/core';

export interface LoadedPlayground {
  readonly index: SearchIndex;
  readonly documents: readonly SearchDocument[];
  readonly stats: {
    readonly documents: number;
    readonly files: number;
    readonly bytes: number;
    readonly buildMs: number;
    readonly openMs: number;
  };
}

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * Build an index in memory and open it again from text, through the public API only:
 *
 *   buildIndex -> assembleManifest -> serializeManifest      (what a build step publishes)
 *   parseManifest -> parseSerializedPartition -> openIndex   (what a runtime loads)
 *
 * The "files" stay in a Map instead of on disk. Writing them out and serving them is
 * the M2 build pipeline's job; this example does not do that.
 */
export function loadPlayground(
  documents: readonly SearchDocument[],
  settings: IndexSettings = {},
): LoadedPlayground {
  const buildStart = performance.now();
  const built = buildIndex(documents, settings);

  // Publish: name each file by its content hash and describe it in the manifest.
  const files = new Map<string, string>();
  const ref = (name: string, text: string): FileRef => {
    const hash = sha256(text);
    const path = `${name}.${hash.slice(0, 16)}.json`;
    files.set(path, text);
    return { path, bytes: Buffer.byteLength(text, 'utf8'), sha256: hash };
  };
  const refs = new Map(
    built.partitions.map((partition) => [
      partition.id,
      {
        index: ref(`${partition.id}.index`, partition.index),
        chunks: partition.docStoreChunks.map((chunk, i) =>
          ref(`${partition.id}.docs.${String(i).padStart(4, '0')}`, chunk),
        ),
      },
    ]),
  );
  const unidentified = assembleManifest(
    built.manifest,
    { name: 'yoursearch', version: '0.0.0-playground', adapters: [] },
    refs,
  );
  // buildId = sha256 of the canonical manifest without buildId (ARCHITECTURE section 3.2.1).
  const manifestText = serializeManifest({
    ...unidentified,
    buildId: sha256(serializeManifest(unidentified)),
  });
  const buildMs = performance.now() - buildStart;

  // Open: only the published text is used from here on.
  const openStart = performance.now();
  const manifest = parseManifest(JSON.parse(manifestText));
  const read = (path: string): string => {
    const text = files.get(path);
    if (text === undefined) throw new Error(`missing file ${path}`);
    return text;
  };
  const index = openIndex({
    manifest,
    partitions: new Map(
      manifest.partitions.map((p) => [p.id, parseSerializedPartition(read(p.index.path))]),
    ),
    docStore: {
      getChunk(partitionId, chunk) {
        const descriptor = manifest.partitions.find((p) => p.id === partitionId);
        const chunkRef = descriptor?.docStore.chunks[chunk];
        if (chunkRef === undefined)
          return Promise.reject(new Error(`no chunk ${partitionId}/${chunk}`));
        return Promise.resolve(JSON.parse(read(chunkRef.path)) as StoredDocument[]);
      },
    },
  });
  const openMs = performance.now() - openStart;

  let bytes = Buffer.byteLength(manifestText, 'utf8');
  for (const text of files.values()) bytes += Buffer.byteLength(text, 'utf8');
  return {
    index,
    documents,
    stats: { documents: documents.length, files: files.size + 1, bytes, buildMs, openMs },
  };
}
