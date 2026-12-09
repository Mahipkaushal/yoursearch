import type { BuildBudgets } from '@yoursearch/config';
import { DEFAULT_BUDGETS } from '@yoursearch/config';
import type { IndexManifest } from '@yoursearch/core';

import { openIndexFromDirectory, readVerified } from './io/loader.ts';
import { canonicalJson } from './pipeline/canonical.ts';
import { compareCodePoints } from './pipeline/text.ts';
import { measure, type FileSize } from './report/publication.ts';

const MiB = 1024 * 1024;

export interface IndexInspection {
  readonly manifest: IndexManifest;
  readonly documentCount: number;
  readonly byType: Readonly<Record<string, number>>;
  readonly bySource: Readonly<Record<string, number>>;
  /** Every published file, including `manifest.json`, with raw, gzip, and brotli sizes. */
  readonly files: readonly FileSize[];
  readonly indexBytes: { readonly raw: number; readonly gzip: number; readonly brotli: number };
  /** Documents with the largest stored size, biggest first. */
  readonly largestDocuments: ReadonlyArray<{ readonly id: string; readonly storedBytes: number }>;
  /** Loading tier (SECURITY_AND_PERFORMANCE section 4.4, hypotheses until M5). */
  readonly tier: 'small' | 'medium' | 'over-budget';
  readonly recommendation: string;
}

const count = (map: Map<string, number>, key: string): void => {
  map.set(key, (map.get(key) ?? 0) + 1);
};
const sorted = (map: Map<string, number>): Record<string, number> =>
  Object.fromEntries([...map].sort(([a], [b]) => compareCodePoints(a, b)));

/** Statistics about published artifacts, for `yoursearch inspect`. Verifies every file. */
export async function inspectArtifacts(
  dir: string,
  budgets: BuildBudgets = DEFAULT_BUDGETS,
  largest = 10,
): Promise<IndexInspection> {
  const loaded = await openIndexFromDirectory(dir);
  const { manifest } = loaded;
  const byType = new Map<string, number>();
  const bySource = new Map<string, number>();
  const sizes: Array<{ id: string; storedBytes: number }> = [];
  const files: FileSize[] = [measure('manifest.json', Buffer.from(loaded.manifestText, 'utf8'))];
  const index = { raw: 0, gzip: 0, brotli: 0 };
  for (const partition of manifest.partitions) {
    const indexSize = measure(partition.index.path, await readVerified(dir, partition.index));
    files.push(indexSize);
    index.raw += indexSize.bytes;
    index.gzip += indexSize.gzipBytes;
    index.brotli += indexSize.brotliBytes;
    for (const [chunk, ref] of partition.docStore.chunks.entries()) {
      files.push(measure(ref.path, await readVerified(dir, ref)));
      for (const doc of await loaded.readChunk(partition.id, chunk)) {
        count(byType, doc.type);
        count(bySource, doc.source);
        sizes.push({ id: doc.id, storedBytes: Buffer.byteLength(canonicalJson(doc), 'utf8') });
      }
    }
  }
  sizes.sort((a, b) => b.storedBytes - a.storedBytes || compareCodePoints(a.id, b.id));

  let tier: IndexInspection['tier'];
  let recommendation: string;
  if (index.raw > budgets.maxIndexRawBytes || index.gzip > budgets.maxIndexTransferBytes) {
    tier = 'over-budget';
    recommendation =
      "The index is over the static budget. Set store.content to 'none', drop code (code: 'drop'), or narrow the sources.";
  } else if (index.raw <= 2 * MiB && index.gzip <= 0.5 * MiB) {
    tier = 'small';
    recommendation =
      'Small index: main-thread or Worker search both work; eager or intent preloading is fine.';
  } else {
    tier = 'medium';
    recommendation = 'Medium index: use Worker execution and intent or idle preloading.';
  }
  return {
    manifest,
    documentCount: sizes.length,
    byType: sorted(byType),
    bySource: sorted(bySource),
    files,
    indexBytes: index,
    largestDocuments: sizes.slice(0, largest),
    tier,
    recommendation,
  };
}
