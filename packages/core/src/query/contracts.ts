import type { IndexManifest } from '../manifest.ts';
import type { AbortSignalLike, FilterField, StoredDocument } from '../types.ts';

/** Structured filters: OR within a field, AND across fields. No query language (Q12). */
export type SearchFilters = Readonly<Partial<Record<FilterField, readonly string[]>>>;

export interface SearchRequest {
  /** Free text. Quotes are ordinary separators: there is no phrase search (Q6). */
  readonly q: string;
  /** Default from the manifest (10); at most `query.maxLimit` (50). */
  readonly limit?: number;
  /** At most `query.maxOffset` (500). */
  readonly offset?: number;
  readonly filters?: SearchFilters;
  /**
   * Prefix matching on the last term. Default from the manifest. Applies only when the
   * last term has at least `query.prefixMinLength` code points (default 3); shorter
   * terms always match whole tokens exactly.
   */
  readonly prefix?: boolean;
  /** Fuzzy matching for longer terms. Default from the manifest. */
  readonly fuzzy?: boolean;
  /** Compute facet counts. Default: true when the index has filter fields. */
  readonly facets?: boolean;
}

/** `[start, end)` UTF-16 offsets into the accompanying text. */
export type HighlightRange = readonly [number, number];

export interface Snippet {
  readonly text: string;
  readonly highlights: readonly HighlightRange[];
}

export interface BestHeading {
  readonly text: string;
  readonly anchor?: string;
  /** Document URL plus `#anchor`, or the document URL when the heading has no anchor. */
  readonly url: string;
}

export interface HeadingCandidate {
  readonly position: number;
  readonly text: string;
  readonly anchor?: string;
  readonly coveredTerms: number;
  readonly exactTerms: number;
}

export interface ResultExplanation {
  readonly engineScore: number;
  readonly multipliers: {
    readonly type: number;
    readonly exactTitle: number;
    readonly recency: number;
  };
  /** Matched index terms and the fields they matched in. */
  readonly fieldMatches: Readonly<Record<string, readonly string[]>>;
  readonly headingCandidates: readonly HeadingCandidate[];
}

export interface SearchResult {
  readonly id: string;
  /** Final score, rounded to 6 decimal places (ARCHITECTURE section 9.1). */
  readonly score: number;
  readonly document: StoredDocument;
  readonly snippet: Snippet;
  readonly titleHighlights: readonly HighlightRange[];
  readonly bestHeading?: BestHeading;
  /** Matched index terms (after prefix and fuzzy expansion), sorted by code point. */
  readonly matchedTerms: readonly string[];
  /** Present only when requested with `{ explain: true }`. */
  readonly explain?: ResultExplanation;
}

export interface FacetValue {
  readonly value: string;
  readonly count: number;
}

export interface SearchResponse {
  readonly buildId: string;
  readonly query: {
    readonly q: string;
    readonly terms: readonly string[];
    /** True when AND matched nothing and the query was retried with OR. */
    readonly relaxed: boolean;
    /** True when the query text or term list was cut to the manifest limits. */
    readonly truncated: boolean;
  };
  /** Size of the complete filtered match set (ARCHITECTURE section 7.2). */
  readonly total: number;
  readonly results: readonly SearchResult[];
  readonly facets?: Readonly<Partial<Record<FilterField, readonly FacetValue[]>>>;
}

export interface SuggestRequest {
  readonly q: string;
  /** Default from the manifest (5); at most `query.maxSuggestLimit` (10). */
  readonly limit?: number;
  readonly filters?: SearchFilters;
}

export interface Suggestion {
  /** Normalized query text: the earlier query terms plus a completion of the last one. */
  readonly text: string;
  /**
   * Ranking score, comparable only within one response. A single term without filters
   * is ranked by the completion dictionary's field-weighted document frequency; with
   * earlier terms or filters, by the summed relevance of the matching documents.
   */
  readonly score: number;
}

export interface SuggestResponse {
  readonly buildId: string;
  readonly query: {
    readonly q: string;
    readonly terms: readonly string[];
    readonly truncated: boolean;
  };
  readonly suggestions: readonly Suggestion[];
}

export interface SearchOptions {
  readonly signal?: AbortSignalLike;
  /** Attach a `ResultExplanation` to each result (used by `yoursearch query --explain`). */
  readonly explain?: boolean;
}

/** Loads document-store chunks; supplied by the runtime (fetch, file system, memory). */
export interface DocStoreReader {
  getChunk(partitionId: string, chunk: number): Promise<readonly StoredDocument[]>;
}

export interface SearchIndex {
  readonly manifest: IndexManifest;
  search(request: SearchRequest, options?: SearchOptions): Promise<SearchResponse>;
  suggest(
    request: SuggestRequest,
    options?: Pick<SearchOptions, 'signal'>,
  ): Promise<SuggestResponse>;
}
