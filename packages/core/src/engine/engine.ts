import type { SearchableField } from '../types.ts';

/**
 * Internal engine abstraction (TD-04). Not exported from the package: snippets,
 * filters, facets, ranking signals, and heading selection live outside the engine so
 * that a future engine only has to implement this interface.
 */

/** The record handed to the engine: one string per enabled searchable field. */
export type IndexableRecord = { readonly id: string } & Partial<Record<SearchableField, string>>;

export interface EngineTerm {
  /** An already-analyzed query term. The engine must not re-analyze it. */
  readonly term: string;
  readonly prefix: boolean;
  /** Relative fuzziness (0 < f < 1), or `false`. */
  readonly fuzzy: number | false;
  /**
   * When present, the term matches any of these exact index terms (OR), instead of
   * `term` with prefix or fuzzy expansion. Used by suggestions to restrict the last
   * term to dictionary candidates.
   */
  readonly alternatives?: readonly string[];
}

export interface EngineQuery {
  readonly terms: readonly EngineTerm[];
  readonly combineWith: 'AND' | 'OR';
}

export interface EngineHit {
  readonly id: string;
  /** Engine relevance score before YourSearch ranking signals. */
  readonly score: number;
  /** Matched index terms, mapped to the fields they matched in. */
  readonly match: Readonly<Record<string, readonly string[]>>;
}

export interface EngineConfig {
  readonly fields: readonly SearchableField[];
  readonly boosts: Readonly<Partial<Record<SearchableField, number>>>;
  readonly bm25: { readonly k: number; readonly b: number; readonly d: number };
  readonly maxFuzzy: number;
  readonly weights: { readonly fuzzy: number; readonly prefix: number };
}

export interface EngineBuilder {
  addAll(records: readonly IndexableRecord[]): void;
  /** JSON-safe serialization; written in the engine's own deterministic order. */
  toJSON(): unknown;
}

export interface SearchEngine {
  readonly documentCount: number;
  /**
   * Returns the COMPLETE match set: every document satisfying the query, unsorted
   * and unfiltered, with no limit or early termination (ARCHITECTURE section 7.2).
   */
  query(query: EngineQuery): EngineHit[];
}
