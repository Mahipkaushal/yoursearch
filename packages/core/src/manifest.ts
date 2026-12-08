import {
  ANALYZER_ID,
  ANALYZER_VERSION,
  analyzerFingerprint,
  resolveAnalyzerOptions,
  type AnalyzerOptions,
} from './analysis/analyzer.ts';
import { ENGINE_ID, ENGINE_SERIALIZATION_VERSION } from './engine/minisearch.ts';
import { YourSearchError } from './errors.ts';
import {
  resolveFields,
  resolveFilters,
  resolveQuery,
  resolveRanking,
  resolveStore,
  type QuerySettings,
  type RankingSettings,
  type StoreSettings,
} from './settings.ts';
import type { FilterField, SearchableField, StoredField } from './types.ts';
import { canonicalJson } from './util/canonical-json.ts';
import { compareCodePoints } from './util/text.ts';

export const FORMAT = 'yoursearch-index';
/** Container format version written by this core (ARCHITECTURE section 6.4). */
export const FORMAT_VERSION = 1;

export interface FileRef {
  /** File name relative to the manifest, e.g. `default.index.3f9a1c2b7d4e5f60.json`. */
  readonly path: string;
  readonly bytes: number;
  /** Lowercase hex SHA-256 of the file contents. */
  readonly sha256: string;
}

export interface PartitionSelector {
  readonly sources?: readonly string[];
  readonly types?: readonly string[];
  readonly language?: string;
}

export interface PartitionDescriptor {
  readonly id: string;
  readonly selector: PartitionSelector;
  readonly documentCount: number;
  readonly index: FileRef;
  readonly docStore: { readonly chunkTargetBytes: number; readonly chunks: readonly FileRef[] };
}

export interface GeneratorInfo {
  readonly name: 'yoursearch';
  readonly version: string;
  readonly adapters: ReadonlyArray<{ readonly name: string; readonly version: string }>;
}

export interface IndexStats {
  readonly documentCount: number;
  readonly byType: Readonly<Record<string, number>>;
  /** Latest value of the recency date field; never wall-clock time. */
  readonly referenceDate?: string;
}

export interface IndexManifest {
  readonly format: typeof FORMAT;
  readonly formatVersion: typeof FORMAT_VERSION;
  /** SHA-256 of the canonical manifest without this field (ARCHITECTURE section 6.3). */
  readonly buildId: string;
  readonly generator: GeneratorInfo;
  readonly engine: {
    readonly id: typeof ENGINE_ID;
    readonly version: string;
    readonly serializationVersion: number;
  };
  readonly analyzer: {
    readonly id: typeof ANALYZER_ID;
    readonly version: number;
    readonly options: AnalyzerOptions;
    readonly fingerprint: string;
  };
  readonly fields: {
    readonly searchable: Readonly<Partial<Record<SearchableField, number>>>;
    readonly stored: readonly StoredField[];
  };
  readonly ranking: RankingSettings;
  readonly store: StoreSettings;
  readonly query: QuerySettings;
  readonly filters: readonly FilterField[];
  readonly partitions: readonly PartitionDescriptor[];
  readonly stats: IndexStats;
}

/** Partition description produced by `buildIndex`, before files are hashed and named. */
export interface PartitionDraft {
  readonly id: string;
  readonly selector: PartitionSelector;
  readonly documentCount: number;
  readonly docStore: { readonly chunkTargetBytes: number; readonly chunkCount: number };
}

/** Manifest content produced by `buildIndex`; the build pipeline adds files, generator, and buildId. */
export type ManifestDraft = Omit<IndexManifest, 'buildId' | 'generator' | 'partitions'> & {
  readonly partitions: readonly PartitionDraft[];
};

export type UnidentifiedManifest = Omit<IndexManifest, 'buildId'>;

/**
 * Combine a draft with the generator and the hashed file references of each partition.
 * The caller computes `buildId` as SHA-256 of `serializeManifest(result)`.
 */
export function assembleManifest(
  draft: ManifestDraft,
  generator: GeneratorInfo,
  files: ReadonlyMap<string, { readonly index: FileRef; readonly chunks: readonly FileRef[] }>,
): UnidentifiedManifest {
  const partitions = draft.partitions.map((partition): PartitionDescriptor => {
    const refs = files.get(partition.id);
    if (refs === undefined) {
      throw new YourSearchError(
        'INDEX_FORMAT_UNSUPPORTED',
        `no files for partition ${partition.id}`,
      );
    }
    if (refs.chunks.length !== partition.docStore.chunkCount) {
      throw new YourSearchError(
        'INDEX_FORMAT_UNSUPPORTED',
        `chunk count mismatch for partition ${partition.id}`,
      );
    }
    return {
      id: partition.id,
      selector: partition.selector,
      documentCount: partition.documentCount,
      index: refs.index,
      docStore: { chunkTargetBytes: partition.docStore.chunkTargetBytes, chunks: refs.chunks },
    };
  });
  const generatorCopy: GeneratorInfo = {
    name: generator.name,
    version: generator.version,
    adapters: [...generator.adapters]
      .map((a) => ({ name: a.name, version: a.version }))
      .sort((a, b) => compareCodePoints(a.name, b.name) || compareCodePoints(a.version, b.version)),
  };
  return { ...draft, generator: generatorCopy, partitions };
}

/** Canonical JSON text of a manifest (with or without `buildId`). */
export function serializeManifest(manifest: IndexManifest | UnidentifiedManifest): string {
  return canonicalJson(manifest);
}

const HEX64 = /^[0-9a-f]{64}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const STORED_FIELDS: ReadonlySet<string> = new Set<StoredField>([
  'id',
  'type',
  'title',
  'description',
  'url',
  'tags',
  'headings',
  'authors',
  'publishedAt',
  'modifiedAt',
  'language',
  'source',
  'metadata',
  'content',
]);

/**
 * Validate an untrusted manifest (for example, freshly parsed JSON). Throws
 * `INDEX_FORMAT_UNSUPPORTED` for structural problems or unsupported versions, and
 * `ANALYZER_MISMATCH` when this runtime cannot reproduce the index analyzer.
 * Hand-written on purpose: no schema library in browser bundles (TD-05).
 */
export function parseManifest(input: unknown): IndexManifest {
  const bad: (message: string) => never = (message) => {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', `manifest: ${message}`);
  };
  const m = asRecord(input, 'manifest', bad);
  if (m.format !== FORMAT) bad(`format must be "${FORMAT}"`);
  if (m.formatVersion !== FORMAT_VERSION) {
    bad(`formatVersion ${String(m.formatVersion)} is not supported (supported: ${FORMAT_VERSION})`);
  }
  if (typeof m.buildId !== 'string' || !HEX64.test(m.buildId))
    bad('buildId must be 64 lowercase hex characters');

  const generator = asRecord(m.generator, 'generator', bad);
  if (generator.name !== 'yoursearch' || typeof generator.version !== 'string')
    bad('generator is invalid');
  if (!Array.isArray(generator.adapters)) bad('generator.adapters must be an array');
  for (const adapter of generator.adapters as unknown[]) {
    const a = asRecord(adapter, 'generator.adapters[]', bad);
    if (typeof a.name !== 'string' || typeof a.version !== 'string')
      bad('generator.adapters entries are invalid');
  }

  const engine = asRecord(m.engine, 'engine', bad);
  if (engine.id !== ENGINE_ID || typeof engine.version !== 'string')
    bad(`engine.id must be "${ENGINE_ID}"`);
  if (engine.serializationVersion !== ENGINE_SERIALIZATION_VERSION) {
    bad(`engine.serializationVersion ${String(engine.serializationVersion)} is not supported`);
  }

  const analyzer = asRecord(m.analyzer, 'analyzer', bad);
  if (analyzer.id !== ANALYZER_ID || analyzer.version !== ANALYZER_VERSION) {
    throw new YourSearchError(
      'ANALYZER_MISMATCH',
      `index analyzer ${String(analyzer.id)}@${String(analyzer.version)} differs from runtime ${ANALYZER_ID}@${ANALYZER_VERSION}`,
    );
  }
  const analyzerOptions = exact(
    analyzer.options,
    (v) => resolveAnalyzerOptions(v as Partial<AnalyzerOptions>),
    'analyzer.options',
    bad,
  );
  if (analyzer.fingerprint !== analyzerFingerprint(analyzerOptions)) {
    throw new YourSearchError(
      'ANALYZER_MISMATCH',
      'analyzer fingerprint does not match its options',
    );
  }

  const fields = asRecord(m.fields, 'fields', bad);
  exact(fields.searchable, resolveFields, 'fields.searchable', bad);
  if (
    !Array.isArray(fields.stored) ||
    fields.stored.some((f) => typeof f !== 'string' || !STORED_FIELDS.has(f))
  ) {
    bad('fields.stored is invalid');
  }
  exact(m.ranking, resolveRanking, 'ranking', bad);
  exact(m.store, resolveStore, 'store', bad);
  exact(m.query, resolveQuery, 'query', bad);
  exact(m.filters, resolveFilters, 'filters', bad);

  if (!Array.isArray(m.partitions) || m.partitions.length === 0)
    bad('partitions must be a non-empty array');
  const partitionIds = new Set<string>();
  let partitionDocs = 0;
  for (const value of m.partitions as unknown[]) {
    const p = asRecord(value, 'partitions[]', bad);
    if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(p.id))
      bad('partition id is invalid');
    if (partitionIds.has(p.id)) bad(`duplicate partition id ${p.id}`);
    partitionIds.add(p.id);
    asRecord(p.selector, 'partition.selector', bad);
    if (!isCount(p.documentCount)) bad('partition.documentCount is invalid');
    partitionDocs += p.documentCount;
    checkFileRef(p.index, bad);
    const docStore = asRecord(p.docStore, 'partition.docStore', bad);
    if (!isCount(docStore.chunkTargetBytes) || docStore.chunkTargetBytes < 1024)
      bad('docStore.chunkTargetBytes is invalid');
    if (!Array.isArray(docStore.chunks)) bad('docStore.chunks must be an array');
    for (const chunk of docStore.chunks as unknown[]) checkFileRef(chunk, bad);
  }

  const stats = asRecord(m.stats, 'stats', bad);
  if (!isCount(stats.documentCount) || stats.documentCount !== partitionDocs)
    bad('stats.documentCount is inconsistent');
  const byType = asRecord(stats.byType, 'stats.byType', bad);
  if (Object.values(byType).some((n) => !isCount(n))) bad('stats.byType is invalid');
  if (
    stats.referenceDate !== undefined &&
    (typeof stats.referenceDate !== 'string' || !ISO_DATE.test(stats.referenceDate))
  ) {
    bad('stats.referenceDate is invalid');
  }

  // The structure is validated; return a deep copy so callers cannot share mutable state.
  return JSON.parse(canonicalJson(m)) as IndexManifest;
}

function asRecord(
  value: unknown,
  path: string,
  bad: (message: string) => never,
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    bad(`${path} must be an object`);
  return value as Record<string, unknown>;
}

/** Require `value` to be exactly the canonical, fully resolved form of a settings object. */
function exact<T>(
  value: unknown,
  resolve: (v: unknown) => T,
  path: string,
  bad: (message: string) => never,
): T {
  let resolved: T;
  try {
    resolved = resolve(value);
  } catch (error) {
    return bad(`${path} is invalid (${error instanceof Error ? error.message : String(error)})`);
  }
  const same = (() => {
    try {
      return canonicalJson(resolved) === canonicalJson(value);
    } catch {
      return false;
    }
  })();
  if (!same) bad(`${path} is not in canonical, complete form`);
  return resolved;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function checkFileRef(value: unknown, bad: (message: string) => never): void {
  const ref = asRecord(value, 'file reference', bad);
  if (typeof ref.path !== 'string' || !FILE_NAME.test(ref.path) || ref.path.includes('..'))
    bad('file path is invalid');
  if (!isCount(ref.bytes)) bad('file bytes is invalid');
  if (typeof ref.sha256 !== 'string' || !HEX64.test(ref.sha256)) bad('file sha256 is invalid');
}
