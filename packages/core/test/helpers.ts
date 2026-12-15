import { createHash } from 'node:crypto';

import {
  assembleManifest,
  buildIndex,
  openIndex,
  parseManifest,
  parseSerializedPartition,
  serializeManifest,
  type BuiltIndex,
  type FileRef,
  type IndexManifest,
  type IndexSettings,
  type SearchDocument,
  type SearchIndex,
  type StoredDocument,
} from '../src/index.ts';

export const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

export interface Artifacts {
  readonly built: BuiltIndex;
  /** File name -> file text, exactly as the M2 pipeline would publish them. */
  readonly files: ReadonlyMap<string, string>;
  readonly manifestText: string;
  readonly manifest: IndexManifest;
}

/**
 * Test stand-in for the M2 publication step: hash and name files, assemble the
 * manifest, and derive buildId from the manifest without buildId.
 */
export function publish(
  documents: readonly SearchDocument[],
  settings: IndexSettings = {},
): Artifacts {
  const built = buildIndex(documents, settings);
  const files = new Map<string, string>();
  const refs = new Map<string, { index: FileRef; chunks: FileRef[] }>();
  const ref = (name: string, text: string): FileRef => {
    const hash = sha256(text);
    const path = `${name}.${hash.slice(0, 16)}.json`;
    files.set(path, text);
    return { path, bytes: Buffer.byteLength(text, 'utf8'), sha256: hash };
  };
  for (const partition of built.partitions) {
    refs.set(partition.id, {
      index: ref(`${partition.id}.index`, partition.index),
      chunks: partition.docStoreChunks.map((chunk, i) =>
        ref(`${partition.id}.docs.${String(i).padStart(4, '0')}`, chunk),
      ),
    });
  }
  const unidentified = assembleManifest(
    built.manifest,
    { name: 'yoursearch', version: '0.0.0-test', adapters: [] },
    refs,
  );
  const manifestText = serializeManifest({
    ...unidentified,
    buildId: sha256(serializeManifest(unidentified)),
  });
  return { built, files, manifestText, manifest: parseManifest(JSON.parse(manifestText)) };
}

/** Open published artifacts the way a runtime would: from file text only. */
export function open(artifacts: Artifacts): SearchIndex {
  const manifest = parseManifest(JSON.parse(artifacts.manifestText));
  const text = (path: string): string => {
    const value = artifacts.files.get(path);
    if (value === undefined) throw new Error(`missing file ${path}`);
    return value;
  };
  const partitions = new Map(
    manifest.partitions.map((p) => [p.id, parseSerializedPartition(text(p.index.path))]),
  );
  return openIndex({
    manifest,
    partitions,
    docStore: {
      getChunk(partitionId, chunk) {
        const descriptor = manifest.partitions.find((p) => p.id === partitionId);
        const ref = descriptor?.docStore.chunks[chunk];
        if (ref === undefined) return Promise.reject(new Error(`no chunk ${chunk}`));
        return Promise.resolve(JSON.parse(text(ref.path)) as StoredDocument[]);
      },
    },
  });
}

export function buildAndOpen(
  documents: readonly SearchDocument[],
  settings: IndexSettings = {},
): SearchIndex {
  return open(publish(documents, settings));
}

let counter = 0;

/** A valid SearchDocument with sensible defaults for tests. */
export function doc(fields: Partial<SearchDocument> & { id: string }): SearchDocument {
  counter++;
  return {
    type: 'doc',
    title: `Untitled ${counter}`,
    content: '',
    url: `/${fields.id}`,
    tags: [],
    headings: [],
    authors: [],
    source: {
      sourceId: 'test',
      adapter: 'test',
      format: 'markdown',
      location: `${fields.id}.md`,
      contentHash: 'x',
    },
    ...fields,
  };
}

export function ids(response: { results: ReadonlyArray<{ id: string }> }): string[] {
  return response.results.map((r) => r.id);
}
