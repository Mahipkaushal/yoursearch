import { openIndexFromDirectory } from './io/loader.ts';
import { compareCodePoints } from './pipeline/text.ts';

export class SelfCheckError extends Error {
  readonly code = 'SELF_CHECK_FAILED';
}

const SMOKE_QUERIES = 3;

/**
 * Re-open written artifacts from disk and query them before they are published
 * (SECURITY_AND_PERFORMANCE section 2.7). Verifies every file hash, that the document store
 * holds exactly the expected documents, and that a few documents can be found by title.
 * Every failure is reported as `SELF_CHECK_FAILED`.
 */
export async function selfCheck(dir: string, expectedIds: readonly string[]): Promise<void> {
  try {
    await check(dir, expectedIds);
  } catch (error) {
    if (error instanceof SelfCheckError) throw error;
    throw new SelfCheckError(
      `the written artifacts failed verification: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

async function check(dir: string, expectedIds: readonly string[]): Promise<void> {
  const loaded = await openIndexFromDirectory(dir);
  const titles = new Map<string, string>();
  for (const partition of loaded.manifest.partitions) {
    for (let chunk = 0; chunk < partition.docStore.chunks.length; chunk++) {
      for (const doc of await loaded.readChunk(partition.id, chunk)) titles.set(doc.id, doc.title);
    }
  }
  const stored = [...titles.keys()].sort(compareCodePoints);
  const expected = [...expectedIds].sort(compareCodePoints);
  if (stored.length !== expected.length || stored.some((id, i) => id !== expected[i])) {
    throw new SelfCheckError(
      `the document store holds ${stored.length} documents, expected ${expected.length}`,
    );
  }
  if (expected.length === 0) return;
  const picks = new Set(
    [0, Math.floor((expected.length - 1) / 2), expected.length - 1].slice(0, SMOKE_QUERIES),
  );
  for (const i of picks) {
    const id = expected[i] as string;
    const response = await loaded.index.search({
      q: titles.get(id) ?? '',
      limit: Math.min(10, loaded.manifest.query.maxLimit),
      facets: false,
    });
    if (response.query.terms.length === 0) continue; // the title has no searchable terms
    if (response.total === 0 || response.results.length === 0) {
      throw new SelfCheckError(
        `smoke query for the title of ${JSON.stringify(id)} returned no results`,
      );
    }
  }
}
