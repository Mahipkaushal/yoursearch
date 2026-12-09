import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  openIndex,
  parseManifest,
  parseSerializedPartition,
  type FileRef,
  type IndexManifest,
  type SearchIndex,
  type SerializedPartition,
  type StoredDocument,
} from '@yoursearch/core';

import { sha256 } from '../pipeline/canonical.ts';

export class ArtifactError extends Error {
  readonly code: 'MANIFEST_MISSING' | 'ARTIFACT_INVALID' | 'ARTIFACT_INTEGRITY_FAILED';
  constructor(code: ArtifactError['code'], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}

/** Artifact file names are bare names: no separators, no parent segments. */
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;

export interface LoadedIndex {
  readonly manifest: IndexManifest;
  /** Exact text of `manifest.json`. */
  readonly manifestText: string;
  readonly index: SearchIndex;
  /** Read and verify one document-store chunk. */
  readChunk(partition: string, chunk: number): Promise<readonly StoredDocument[]>;
}

/** Read one referenced artifact and verify its size and SHA-256 against the manifest. */
export async function readVerified(dir: string, ref: FileRef): Promise<Buffer> {
  if (!FILE_NAME.test(ref.path) || ref.path.includes('..')) {
    throw new ArtifactError(
      'ARTIFACT_INVALID',
      `manifest references an unsafe path ${JSON.stringify(ref.path)}`,
    );
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(join(dir, ref.path));
  } catch (cause) {
    throw new ArtifactError('ARTIFACT_INVALID', `missing artifact ${ref.path}`, { cause });
  }
  if (bytes.length !== ref.bytes || sha256(bytes) !== ref.sha256) {
    throw new ArtifactError(
      'ARTIFACT_INTEGRITY_FAILED',
      `artifact ${ref.path} does not match its manifest hash`,
    );
  }
  return bytes;
}

/**
 * Open published artifacts from a directory (ARCHITECTURE section 6.5): parse and validate
 * the manifest, verify every file it references against its SHA-256, and open the index
 * with `@yoursearch/core`. Document-store chunks are read and verified on demand.
 */
export async function openIndexFromDirectory(
  dir: string,
  manifestName = 'manifest.json',
): Promise<LoadedIndex> {
  const manifestPath = join(dir, manifestName);
  let manifestText: string;
  try {
    const info = await stat(manifestPath);
    if (info.size > MAX_MANIFEST_BYTES)
      throw new ArtifactError('ARTIFACT_INVALID', 'manifest.json is too large');
    manifestText = await readFile(manifestPath, 'utf8');
  } catch (cause) {
    if (cause instanceof ArtifactError) throw cause;
    throw new ArtifactError(
      'MANIFEST_MISSING',
      `no ${manifestName} in ${dir}; run \`yoursearch build\` first`,
      {
        cause,
      },
    );
  }
  let manifest: IndexManifest;
  try {
    manifest = parseManifest(JSON.parse(manifestText));
  } catch (cause) {
    throw new ArtifactError(
      'ARTIFACT_INVALID',
      `invalid manifest: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }
  const partitions = new Map<string, SerializedPartition>();
  for (const partition of manifest.partitions) {
    const bytes = await readVerified(dir, partition.index);
    partitions.set(partition.id, parseSerializedPartition(bytes.toString('utf8')));
  }
  const readChunk = async (
    partitionId: string,
    chunk: number,
  ): Promise<readonly StoredDocument[]> => {
    const ref = manifest.partitions.find((p) => p.id === partitionId)?.docStore.chunks[chunk];
    if (ref === undefined)
      throw new ArtifactError('ARTIFACT_INVALID', `no chunk ${chunk} in partition ${partitionId}`);
    const parsed: unknown = JSON.parse((await readVerified(dir, ref)).toString('utf8'));
    if (!Array.isArray(parsed))
      throw new ArtifactError('ARTIFACT_INVALID', `chunk ${ref.path} is not an array`);
    return parsed as StoredDocument[];
  };
  const index = openIndex({ manifest, partitions, docStore: { getChunk: readChunk } });
  return { manifest, manifestText, index, readChunk };
}
