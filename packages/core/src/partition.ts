import {
  loadCompletionDictionary,
  type CompletionData,
  type CompletionDictionary,
} from './completion.ts';
import type { EngineConfig, SearchEngine } from './engine/engine.ts';
import { loadMiniSearch } from './engine/minisearch.ts';
import { YourSearchError } from './errors.ts';
import type { IndexManifest, PartitionDescriptor } from './manifest.ts';
import { SEARCHABLE_FIELDS } from './types.ts';
import { canonicalJson } from './util/canonical-json.ts';
import { filterKey } from './util/text.ts';

/**
 * The partition index file format is internal and opaque (ARCHITECTURE section 3.2).
 * Only `buildIndex` writes it and only `openIndex` reads it.
 */
const PARTITION_FORMAT = 'yoursearch-partition';
/** Version 2 (M1 review) adds the completion dictionary. */
const PARTITION_VERSION = 2;

/** Opaque, branded type for a parsed partition index file. Its structure is not public API. */
export interface SerializedPartition {
  readonly __brand: 'SerializedPartition';
}

/** [id, chunk, typeIndex, titleKey, epochDay or null, filter value indexes per filter field] */
export type DocTuple = [string, number, number, string, number | null, number[][]];

export interface PartitionData {
  /** Distinct document types, sorted by code point. */
  readonly types: string[];
  /** Per manifest filter field: display values, sorted by filter key. */
  readonly filterValues: string[][];
  /** One tuple per document, in id order. */
  readonly docs: DocTuple[];
  /** Build-time completion dictionary for suggestions (completion.ts). */
  readonly completions: CompletionData;
}

interface RawPartition {
  readonly format: string;
  readonly version: number;
  readonly engine: unknown;
  readonly data: PartitionData;
}

export function serializePartition(engineJson: unknown, data: PartitionData): string {
  // Engine output is written as the engine produced it (deterministic for sorted input);
  // YourSearch-owned data goes through the canonical writer.
  return `{"format":${JSON.stringify(PARTITION_FORMAT)},"version":${PARTITION_VERSION},"engine":${JSON.stringify(engineJson)},"data":${canonicalJson(data)}}`;
}

/** Parse the text of a partition index file. Throws `INDEX_FORMAT_UNSUPPORTED`. */
export function parseSerializedPartition(text: string): SerializedPartition {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', 'partition file is not valid JSON', {
      cause: error,
    });
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', 'not a supported partition file');
  }
  const record = parsed as Partial<RawPartition>;
  if (
    record.format !== PARTITION_FORMAT ||
    record.version !== PARTITION_VERSION ||
    typeof record.engine !== 'object' ||
    typeof record.data !== 'object'
  ) {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', 'not a supported partition file');
  }
  return parsed as SerializedPartition;
}

export interface DocRecord {
  readonly id: string;
  readonly chunk: number;
  readonly type: string;
  readonly titleKey: string;
  /** Days since 1970-01-01 (UTC) of the recency field, or null. */
  readonly day: number | null;
  /** Per manifest filter field: indexes into that field's value table. */
  readonly filters: ReadonlyArray<readonly number[]>;
}

export interface LoadedPartition {
  readonly descriptor: PartitionDescriptor;
  readonly engine: SearchEngine;
  readonly records: ReadonlyMap<string, DocRecord>;
  /** Per filter field: display values. */
  readonly filterValues: ReadonlyArray<readonly string[]>;
  /** Per filter field: filter key -> value index. */
  readonly filterIndex: ReadonlyArray<ReadonlyMap<string, number>>;
  readonly completions: CompletionDictionary;
}

export function engineConfigFromManifest(manifest: IndexManifest): EngineConfig {
  const fields = SEARCHABLE_FIELDS.filter(
    (field) => manifest.fields.searchable[field] !== undefined,
  );
  return {
    fields,
    boosts: manifest.fields.searchable,
    bm25: manifest.ranking.bm25,
    maxFuzzy: manifest.query.maxFuzzy,
    weights: manifest.query.weights,
  };
}

export function loadPartition(
  manifest: IndexManifest,
  descriptor: PartitionDescriptor,
  serialized: SerializedPartition,
): LoadedPartition {
  const bad: (message: string) => never = (message) => {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', `partition ${descriptor.id}: ${message}`);
  };
  const raw = serialized as unknown as RawPartition;
  const data = raw.data as Partial<PartitionData>;
  if (
    !Array.isArray(data.types) ||
    !Array.isArray(data.filterValues) ||
    !Array.isArray(data.docs)
  ) {
    bad('data is malformed');
  }
  const types = data.types as unknown[];
  const filterValues = data.filterValues as unknown[];
  const docs = data.docs as unknown[];
  if (types.some((t) => typeof t !== 'string')) bad('types are malformed');
  if (filterValues.length !== manifest.filters.length)
    bad('filter tables do not match the manifest');
  const filterIndex = filterValues.map((values, field) => {
    if (!Array.isArray(values) || values.some((v) => typeof v !== 'string'))
      bad(`filter table ${field} is malformed`);
    return new Map((values as string[]).map((value, i) => [filterKey(value), i]));
  });
  if (docs.length !== descriptor.documentCount) bad('document count does not match the manifest');

  const chunkCount = descriptor.docStore.chunks.length;
  const records = new Map<string, DocRecord>();
  for (const tuple of docs) {
    if (!Array.isArray(tuple) || tuple.length !== 6) bad('document record is malformed');
    const [id, chunk, typeIndex, titleKey, day, filters] = tuple as unknown[];
    if (typeof id !== 'string' || records.has(id)) bad('document id is missing or duplicated');
    if (!isIndex(chunk, chunkCount)) bad(`document ${id} has an invalid chunk`);
    if (!isIndex(typeIndex, types.length)) bad(`document ${id} has an invalid type`);
    if (
      typeof titleKey !== 'string' ||
      (day !== null && (typeof day !== 'number' || !Number.isInteger(day)))
    ) {
      bad('document record is malformed');
    }
    if (!Array.isArray(filters) || filters.length !== manifest.filters.length)
      bad('document filters are malformed');
    const docFilters = (filters as unknown[]).map((values, field) => {
      const table = filterValues[field] as unknown[];
      if (!Array.isArray(values) || values.some((v) => !isIndex(v, table.length)))
        bad('document filter values are malformed');
      return values as number[];
    });
    records.set(id, {
      id: id,
      chunk: chunk as number,
      type: types[typeIndex as number] as string,
      titleKey: titleKey,
      day: day,
      filters: docFilters,
    });
  }

  const completions = loadCompletionDictionary(data.completions);
  const engine = loadMiniSearch(raw.engine, engineConfigFromManifest(manifest));
  if (engine.documentCount !== records.size) bad('engine document count does not match');
  return {
    descriptor,
    engine,
    records,
    filterValues: filterValues as string[][],
    filterIndex,
    completions,
  };
}

function isIndex(value: unknown, length: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;
}
