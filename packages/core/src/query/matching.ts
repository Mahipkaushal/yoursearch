/** How one query term may match index terms; mirrors the engine's matching rules. */
export interface QueryTermSpec {
  readonly term: string;
  readonly prefix: boolean;
  /** Maximum edit distance for fuzzy matching (0 = no fuzzy). */
  readonly maxDistance: number;
}

export type MatchKind = 'exact' | 'prefix' | 'fuzzy';

export function matchKind(indexTerm: string, spec: QueryTermSpec): MatchKind | null {
  if (indexTerm === spec.term) return 'exact';
  if (spec.prefix && indexTerm.startsWith(spec.term)) return 'prefix';
  if (spec.maxDistance > 0 && withinDistance(indexTerm, spec.term, spec.maxDistance))
    return 'fuzzy';
  return null;
}

export interface TermMatch {
  /** Indexes of the query terms this index term satisfies. */
  readonly queries: readonly number[];
  /** Indexes of the query terms it equals exactly. */
  readonly exact: readonly number[];
}

const NO_MATCH: TermMatch = { queries: [], exact: [] };

/**
 * Maps matched index terms back to query terms. Only terms the engine reported as
 * matched for this document can map to anything; everything else is a non-match.
 */
export class TermMatcher {
  private readonly cache = new Map<string, TermMatch>();
  private readonly specs: readonly QueryTermSpec[];
  private readonly matched: ReadonlySet<string>;

  constructor(specs: readonly QueryTermSpec[], matched: ReadonlySet<string>) {
    this.specs = specs;
    this.matched = matched;
  }

  /**
   * Exact pre-filter for sub-term computation. An ASCII token's sub-terms are
   * substrings of its lowercased compound, so they can only match if some matched
   * term is a shorter substring of it. Non-ASCII tokens are always split.
   */
  couldMatchPart(compound: string, ascii: boolean): boolean {
    if (!ascii || this.matched.size > 64) return true;
    for (const term of this.matched) {
      if (term.length < compound.length && compound.includes(term)) return true;
    }
    return false;
  }

  match(term: string): TermMatch {
    if (!this.matched.has(term)) return NO_MATCH;
    let result = this.cache.get(term);
    if (result === undefined) {
      const queries: number[] = [];
      const exact: number[] = [];
      this.specs.forEach((spec, i) => {
        const kind = matchKind(term, spec);
        if (kind !== null) queries.push(i);
        if (kind === 'exact') exact.push(i);
      });
      result = { queries, exact };
      this.cache.set(term, result);
    }
    return result;
  }
}

/** Levenshtein distance over UTF-16 code units, bounded by `max` (the engine's unit). */
export function withinDistance(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      const value = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      current.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return false;
    previous = current;
  }
  return (previous[b.length] ?? Infinity) <= max;
}
