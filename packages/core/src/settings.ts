import { resolveAnalyzerOptions, type AnalyzerOptions } from './analysis/analyzer.ts';
import { YourSearchError } from './errors.ts';
import { SEARCHABLE_FIELDS, type FilterField, type SearchableField } from './types.ts';
import { compareCodePoints } from './util/text.ts';

export interface Bm25Settings {
  readonly k: number;
  readonly b: number;
  readonly d: number;
}

export interface RecencySettings {
  readonly field: 'publishedAt' | 'modifiedAt';
  readonly halfLifeDays: number;
  readonly weight: number;
}

/** Relevance settings, fixed at build time and stored in the manifest (invariant I2). */
export interface RankingSettings {
  readonly bm25: Bm25Settings;
  readonly typeBoost: Readonly<Record<string, number>>;
  readonly exactTitleBoost: number;
  readonly recency: RecencySettings | null;
}

/** Query defaults and caps, stored in the manifest (TD-08, SECURITY section 3.3). */
export interface QuerySettings {
  readonly combineWith: 'AND' | 'OR';
  readonly relaxToOr: boolean;
  readonly prefix: boolean;
  readonly prefixMinLength: number;
  readonly fuzzy: boolean;
  readonly fuzziness: number;
  readonly fuzzyMinLength: number;
  readonly maxFuzzy: number;
  readonly weights: { readonly fuzzy: number; readonly prefix: number };
  readonly maxQueryChars: number;
  readonly maxQueryTerms: number;
  readonly defaultLimit: number;
  readonly maxLimit: number;
  readonly maxOffset: number;
  readonly maxFacetValues: number;
  readonly maxFilterValues: number;
  readonly defaultSuggestLimit: number;
  readonly maxSuggestLimit: number;
}

export interface StoreSettings {
  readonly content: 'excerpt' | 'full' | 'none';
  readonly excerptChars: number;
  /** Metadata keys published in stored documents. */
  readonly metadata: readonly string[];
}

export interface DocStoreSettings {
  readonly chunkTargetBytes: number;
  readonly maxChunkBytes: number;
}

/** Input to `buildIndex`; every part is optional and validated. */
export interface IndexSettings {
  readonly analyzer?: Partial<AnalyzerOptions>;
  readonly fields?: Partial<Record<SearchableField, number>>;
  readonly ranking?: {
    readonly bm25?: Partial<Bm25Settings>;
    readonly typeBoost?: Readonly<Record<string, number>>;
    readonly exactTitleBoost?: number;
    readonly recency?: RecencySettings | null;
  };
  readonly query?: Partial<Omit<QuerySettings, 'weights'>> & {
    readonly weights?: Partial<QuerySettings['weights']>;
  };
  readonly filters?: readonly FilterField[];
  readonly store?: Partial<StoreSettings>;
  readonly docStore?: Partial<DocStoreSettings>;
}

export interface ResolvedSettings {
  readonly analyzer: AnalyzerOptions;
  readonly fields: Readonly<Partial<Record<SearchableField, number>>>;
  readonly ranking: RankingSettings;
  readonly query: QuerySettings;
  readonly filters: readonly FilterField[];
  readonly store: StoreSettings;
  readonly docStore: DocStoreSettings;
}

export const DEFAULT_FIELD_WEIGHTS: Readonly<Record<SearchableField, number>> = {
  title: 4,
  headings: 2.5,
  tags: 2,
  description: 1.5,
  authors: 1,
  content: 1,
  code: 0.5,
};

export const DEFAULT_QUERY_SETTINGS: QuerySettings = {
  combineWith: 'AND',
  relaxToOr: true,
  prefix: true,
  // Prefix expansion starts at 3 characters (approved at the M1 review, TD-25).
  prefixMinLength: 3,
  fuzzy: true,
  fuzziness: 0.2,
  fuzzyMinLength: 4,
  maxFuzzy: 2,
  weights: { fuzzy: 0.45, prefix: 0.375 },
  maxQueryChars: 256,
  maxQueryTerms: 12,
  defaultLimit: 10,
  maxLimit: 50,
  maxOffset: 500,
  maxFacetValues: 50,
  maxFilterValues: 50,
  defaultSuggestLimit: 5,
  maxSuggestLimit: 10,
};

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  content: 'excerpt',
  excerptChars: 20_000,
  metadata: [],
};
export const DEFAULT_DOCSTORE_SETTINGS: DocStoreSettings = {
  chunkTargetBytes: 256 * 1024,
  maxChunkBytes: 1024 * 1024,
};
const DEFAULT_BM25: Bm25Settings = { k: 1.2, b: 0.7, d: 0.5 };

const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FIXED_FILTER_FIELDS = new Set(['type', 'tags', 'source', 'language', 'authors']);

function fail(message: string): never {
  throw new YourSearchError('INVALID_SETTINGS', message);
}

export function isMetadataKey(key: string): boolean {
  return KEY_PATTERN.test(key) && !FORBIDDEN_KEYS.has(key);
}

export function isFilterField(value: unknown): value is FilterField {
  if (typeof value !== 'string') return false;
  if (FIXED_FILTER_FIELDS.has(value)) return true;
  return value.startsWith('metadata.') && isMetadataKey(value.slice('metadata.'.length));
}

function positive(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    fail(`${path} must be a positive number`);
  return value;
}

function numberIn(value: unknown, min: number, max: number, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(`${path} must be a number in [${min}, ${max}]`);
  }
  return value;
}

function intIn(value: unknown, min: number, max: number, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(`${path} must be an integer in [${min}, ${max}]`);
  }
  return value;
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(`${path} must be a boolean`);
  return value;
}

function plainObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    fail(`${path} must be an object`);
  return value as Record<string, unknown>;
}

export function resolveFields(input: unknown): Partial<Record<SearchableField, number>> {
  if (input === undefined) return { ...DEFAULT_FIELD_WEIGHTS };
  const record = plainObject(input, 'fields');
  for (const key of Object.keys(record)) {
    if (!(SEARCHABLE_FIELDS as readonly string[]).includes(key))
      fail(`fields.${key} is not a searchable field`);
  }
  const fields: Partial<Record<SearchableField, number>> = {};
  for (const field of SEARCHABLE_FIELDS) {
    if (record[field] !== undefined) fields[field] = positive(record[field], `fields.${field}`);
  }
  if (Object.keys(fields).length === 0) fail('fields must enable at least one searchable field');
  return fields;
}

export function resolveRanking(input: unknown): RankingSettings {
  const record = input === undefined ? {} : plainObject(input, 'ranking');
  const bm25Input = record.bm25 === undefined ? {} : plainObject(record.bm25, 'ranking.bm25');
  const bm25 = { ...DEFAULT_BM25, ...bm25Input };
  const typeBoostInput =
    record.typeBoost === undefined ? {} : plainObject(record.typeBoost, 'ranking.typeBoost');
  const typeBoost: Record<string, number> = {};
  for (const type of Object.keys(typeBoostInput).sort(compareCodePoints)) {
    if (FORBIDDEN_KEYS.has(type) || type.length === 0)
      fail(`ranking.typeBoost has an invalid type name`);
    typeBoost[type] = positive(typeBoostInput[type], `ranking.typeBoost.${type}`);
  }
  let recency: RecencySettings | null = null;
  if (record.recency !== undefined && record.recency !== null) {
    const r = plainObject(record.recency, 'ranking.recency');
    if (r.field !== 'publishedAt' && r.field !== 'modifiedAt') {
      fail("ranking.recency.field must be 'publishedAt' or 'modifiedAt'");
    }
    recency = {
      field: r.field,
      halfLifeDays: positive(r.halfLifeDays, 'ranking.recency.halfLifeDays'),
      weight: numberIn(r.weight, 0, 10, 'ranking.recency.weight'),
    };
  }
  return {
    bm25: {
      k: numberIn(bm25.k, 0, 10, 'ranking.bm25.k'),
      b: numberIn(bm25.b, 0, 1, 'ranking.bm25.b'),
      d: numberIn(bm25.d, 0, 10, 'ranking.bm25.d'),
    },
    typeBoost,
    exactTitleBoost: numberIn(record.exactTitleBoost ?? 1.5, 1, 100, 'ranking.exactTitleBoost'),
    recency,
  };
}

export function resolveQuery(input: unknown): QuerySettings {
  const record = input === undefined ? {} : plainObject(input, 'query');
  // Untrusted input (manifest or caller): treat merged values as unknown until checked.
  const merged: Record<string, unknown> = { ...DEFAULT_QUERY_SETTINGS, ...record };
  const weightsInput =
    record.weights === undefined ? {} : plainObject(record.weights, 'query.weights');
  const weights: Record<string, unknown> = { ...DEFAULT_QUERY_SETTINGS.weights, ...weightsInput };
  const combineWith = merged.combineWith;
  if (combineWith !== 'AND' && combineWith !== 'OR')
    fail("query.combineWith must be 'AND' or 'OR'");
  const maxLimit = intIn(merged.maxLimit, 1, 1000, 'query.maxLimit');
  const maxSuggestLimit = intIn(merged.maxSuggestLimit, 1, 100, 'query.maxSuggestLimit');
  return {
    combineWith,
    relaxToOr: bool(merged.relaxToOr, 'query.relaxToOr'),
    prefix: bool(merged.prefix, 'query.prefix'),
    prefixMinLength: intIn(merged.prefixMinLength, 1, 16, 'query.prefixMinLength'),
    fuzzy: bool(merged.fuzzy, 'query.fuzzy'),
    fuzziness: numberIn(merged.fuzziness, 0, 0.5, 'query.fuzziness'),
    fuzzyMinLength: intIn(merged.fuzzyMinLength, 1, 32, 'query.fuzzyMinLength'),
    maxFuzzy: intIn(merged.maxFuzzy, 0, 3, 'query.maxFuzzy'),
    weights: {
      fuzzy: numberIn(weights.fuzzy, 0, 1, 'query.weights.fuzzy'),
      prefix: numberIn(weights.prefix, 0, 1, 'query.weights.prefix'),
    },
    maxQueryChars: intIn(merged.maxQueryChars, 1, 4096, 'query.maxQueryChars'),
    maxQueryTerms: intIn(merged.maxQueryTerms, 1, 64, 'query.maxQueryTerms'),
    defaultLimit: intIn(merged.defaultLimit, 1, maxLimit, 'query.defaultLimit'),
    maxLimit,
    maxOffset: intIn(merged.maxOffset, 0, 100_000, 'query.maxOffset'),
    maxFacetValues: intIn(merged.maxFacetValues, 1, 1000, 'query.maxFacetValues'),
    maxFilterValues: intIn(merged.maxFilterValues, 1, 1000, 'query.maxFilterValues'),
    defaultSuggestLimit: intIn(
      merged.defaultSuggestLimit,
      1,
      maxSuggestLimit,
      'query.defaultSuggestLimit',
    ),
    maxSuggestLimit,
  };
}

export function resolveFilters(input: unknown): FilterField[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) fail('filters must be an array');
  const seen = new Set<string>();
  for (const field of input as unknown[]) {
    if (!isFilterField(field))
      fail(`filters: ${JSON.stringify(field)} is not a valid filter field`);
    if (seen.has(field)) fail(`filters: duplicate field ${field}`);
    seen.add(field);
  }
  return [...(input as FilterField[])];
}

export function resolveStore(input: unknown): StoreSettings {
  const record = input === undefined ? {} : plainObject(input, 'store');
  const merged: Record<string, unknown> = { ...DEFAULT_STORE_SETTINGS, ...record };
  const content = merged.content;
  if (content !== 'excerpt' && content !== 'full' && content !== 'none') {
    fail("store.content must be 'excerpt', 'full', or 'none'");
  }
  if (!Array.isArray(merged.metadata)) fail('store.metadata must be an array of keys');
  const metadata = new Set<string>();
  for (const key of merged.metadata as unknown[]) {
    if (typeof key !== 'string' || !isMetadataKey(key))
      fail(`store.metadata: invalid key ${JSON.stringify(key)}`);
    metadata.add(key);
  }
  return {
    content,
    excerptChars: intIn(merged.excerptChars, 1, 10_000_000, 'store.excerptChars'),
    metadata: [...metadata].sort(compareCodePoints),
  };
}

export function resolveDocStore(input: unknown): DocStoreSettings {
  const record = input === undefined ? {} : plainObject(input, 'docStore');
  const merged = { ...DEFAULT_DOCSTORE_SETTINGS, ...record };
  const chunkTargetBytes = intIn(
    merged.chunkTargetBytes,
    1024,
    64 * 1024 * 1024,
    'docStore.chunkTargetBytes',
  );
  return {
    chunkTargetBytes,
    maxChunkBytes: intIn(
      merged.maxChunkBytes,
      chunkTargetBytes,
      256 * 1024 * 1024,
      'docStore.maxChunkBytes',
    ),
  };
}

export function resolveSettings(input: IndexSettings = {}): ResolvedSettings {
  const record = plainObject(input, 'settings');
  return {
    analyzer: resolveAnalyzerOptions(
      record.analyzer === undefined ? {} : plainObject(record.analyzer, 'analyzer'),
    ),
    fields: resolveFields(record.fields),
    ranking: resolveRanking(record.ranking),
    query: resolveQuery(record.query),
    filters: resolveFilters(record.filters),
    store: resolveStore(record.store),
    docStore: resolveDocStore(record.docStore),
  };
}
