// @yoursearch/core public API. Everything not exported here is internal.

import {
  createAnalyzer as createInternalAnalyzer,
  type Analyzer,
  type AnalyzerOptions,
} from './analysis/analyzer.ts';

/** Create the deterministic, code-aware analyzer used at index and query time (TD-07). */
export const createAnalyzer: (options?: Partial<AnalyzerOptions>) => Analyzer =
  createInternalAnalyzer;
export { ANALYZER_ID, ANALYZER_VERSION, DEFAULT_ANALYZER_OPTIONS } from './analysis/analyzer.ts';
export type { Analyzer, AnalyzerOptions, AnalyzedToken, TermSpan } from './analysis/analyzer.ts';

// Content adapter contract: type declarations only (M2, TECHNICAL_DECISIONS TD-26).
export type {
  AdapterCapability,
  AdapterContext,
  AdapterDiagnostic,
  ContentAdapter,
  DiagnosticLogger,
  DocumentDraft,
  IngestionLimits,
  SafeFileSystem,
  SkipReason,
} from './adapter.ts';

export { buildIndex } from './build.ts';
export type { BuiltIndex, BuiltPartition } from './build.ts';

export { YourSearchError } from './errors.ts';
export type { ErrorCode } from './errors.ts';

export { assembleManifest, parseManifest, serializeManifest, FORMAT_VERSION } from './manifest.ts';
export type {
  FileRef,
  GeneratorInfo,
  IndexManifest,
  IndexStats,
  ManifestDraft,
  PartitionDescriptor,
  PartitionDraft,
  PartitionSelector,
  UnidentifiedManifest,
} from './manifest.ts';

export { parseSerializedPartition } from './partition.ts';
export type { SerializedPartition } from './partition.ts';

export type {
  BestHeading,
  DocStoreReader,
  FacetValue,
  HeadingCandidate,
  HighlightRange,
  ResultExplanation,
  SearchFilters,
  SearchIndex,
  SearchOptions,
  SearchRequest,
  SearchResponse,
  SearchResult,
  Snippet,
  SuggestRequest,
  SuggestResponse,
  Suggestion,
} from './query/contracts.ts';

export { openIndex } from './search-index.ts';
export type { OpenIndexInput } from './search-index.ts';

export { DEFAULT_FIELD_WEIGHTS } from './settings.ts';
export type {
  Bm25Settings,
  DocStoreSettings,
  IndexSettings,
  QuerySettings,
  RankingSettings,
  RecencySettings,
  StoreSettings,
} from './settings.ts';

export { SEARCHABLE_FIELDS } from './types.ts';
export type {
  AbortSignalLike,
  Author,
  FilterField,
  Heading,
  MetadataValue,
  SearchableField,
  SearchDocument,
  SourceFormat,
  SourceInfo,
  StoredDocument,
  StoredField,
} from './types.ts';
