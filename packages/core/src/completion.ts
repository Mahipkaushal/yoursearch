import { YourSearchError } from './errors.ts';
import { selectTop } from './query/select.ts';
import type { SearchableField } from './types.ts';
import { codePointLength, compareCodePoints } from './util/text.ts';

/**
 * Build-time completion dictionary for suggestions (TD-25). It is independent of the
 * search engine: it is built from the analyzer's index terms, stored in the partition
 * file next to (not inside) the engine index, and read without engine access.
 *
 * For every index term it records:
 * - `docFrequency`: the number of documents containing the term in any searchable field
 * - `weight`: field-weighted document frequency, the sum over documents of the field
 *   weights of every field that contains the term (each field counted once per
 *   document). A term in many titles outweighs a term in many code blocks.
 */
export const COMPLETION_VERSION = 1;

/** Serialized form, stored in the partition data. Terms are unique and sorted by code point. */
export interface CompletionData {
  readonly version: number;
  readonly terms: string[];
  readonly docFrequency: number[];
  readonly weight: number[];
}

export interface CompletionCandidate {
  readonly term: string;
  /** Length of `term` in code points. */
  readonly length: number;
  readonly docFrequency: number;
  readonly weight: number;
}

/** Field text of one document, in canonical field order. */
export type FieldTexts = ReadonlyArray<readonly [SearchableField, string]>;

/**
 * Build the dictionary. Documents must be in id order and fields in canonical order:
 * the floating-point weight sums then happen in a fixed order on every platform, and
 * weights are rounded to 6 decimal places before serialization.
 */
export function buildCompletionData(
  documents: readonly FieldTexts[],
  fieldWeights: Readonly<Partial<Record<SearchableField, number>>>,
  analyze: (text: string) => readonly string[],
): CompletionData {
  const stats = new Map<string, { docFrequency: number; weight: number }>();
  for (const fields of documents) {
    const docWeights = new Map<string, number>();
    for (const [field, text] of fields) {
      const fieldWeight = fieldWeights[field] ?? 0;
      for (const term of new Set(analyze(text))) {
        docWeights.set(term, (docWeights.get(term) ?? 0) + fieldWeight);
      }
    }
    for (const [term, weight] of docWeights) {
      const entry = stats.get(term);
      if (entry === undefined) stats.set(term, { docFrequency: 1, weight });
      else {
        entry.docFrequency += 1;
        entry.weight += weight;
      }
    }
  }
  const terms = [...stats.keys()].sort(compareCodePoints);
  return {
    version: COMPLETION_VERSION,
    terms,
    docFrequency: terms.map((t) => stats.get(t)?.docFrequency ?? 0),
    weight: terms.map((t) => Math.round((stats.get(t)?.weight ?? 0) * 1e6) / 1e6),
  };
}

/**
 * Suggestion order (TD-25): weight (the relevance score of an unconstrained suggestion),
 * then, only between equal weights, the completion needing fewer additional characters
 * beyond the typed prefix, then document frequency, then term by code point. All
 * candidates share the typed prefix, so fewer additional characters means a shorter term.
 */
const byWeight = (a: CompletionCandidate, b: CompletionCandidate): number =>
  b.weight - a.weight ||
  a.length - b.length ||
  b.docFrequency - a.docFrequency ||
  compareCodePoints(a.term, b.term);

export class CompletionDictionary {
  private readonly terms: readonly string[];
  private readonly docFrequency: readonly number[];
  private readonly weight: readonly number[];

  constructor(data: CompletionData) {
    this.terms = data.terms;
    this.docFrequency = data.docFrequency;
    this.weight = data.weight;
  }

  get size(): number {
    return this.terms.length;
  }

  /**
   * Candidate completions of `term`: every dictionary term starting with it when
   * `expand` is true, otherwise only the term itself. Returns the best `max` by
   * weight, then fewer additional characters, then document frequency, then term
   * (code point), so ties are stable.
   * Cost: a binary search plus the size of the prefix range.
   */
  candidates(term: string, expand: boolean, max: number): CompletionCandidate[] {
    const start = this.lowerBound(term);
    const found: CompletionCandidate[] = [];
    for (let i = start; i < this.terms.length; i++) {
      const candidate = this.terms[i] ?? '';
      if (expand ? !candidate.startsWith(term) : candidate !== term) break;
      found.push({
        term: candidate,
        length: codePointLength(candidate),
        docFrequency: this.docFrequency[i] ?? 0,
        weight: this.weight[i] ?? 0,
      });
    }
    return selectTop(found, max, byWeight);
  }

  private lowerBound(term: string): number {
    let lo = 0;
    let hi = this.terms.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compareCodePoints(this.terms[mid] ?? '', term) < 0) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

/** Validate untrusted serialized dictionary data. Throws `INDEX_FORMAT_UNSUPPORTED`. */
export function loadCompletionDictionary(value: unknown): CompletionDictionary {
  const bad = (message: string): never => {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', `completion dictionary: ${message}`);
  };
  if (typeof value !== 'object' || value === null) return bad('missing');
  const data = value as Partial<CompletionData>;
  if (data.version !== COMPLETION_VERSION)
    return bad(`version ${String(data.version)} is not supported`);
  const { terms, docFrequency, weight } = data;
  if (!Array.isArray(terms) || !Array.isArray(docFrequency) || !Array.isArray(weight))
    return bad('malformed');
  if (docFrequency.length !== terms.length || weight.length !== terms.length)
    return bad('length mismatch');
  for (let i = 0; i < terms.length; i++) {
    const term: unknown = terms[i];
    const df: unknown = docFrequency[i];
    const w: unknown = weight[i];
    if (typeof term !== 'string' || term.length === 0) bad('invalid term');
    if (i > 0 && compareCodePoints(terms[i - 1] as string, term as string) >= 0)
      bad('terms are not sorted and unique');
    if (typeof df !== 'number' || !Number.isInteger(df) || df < 1)
      bad('invalid document frequency');
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) bad('invalid weight');
  }
  return new CompletionDictionary({ version: COMPLETION_VERSION, terms, docFrequency, weight });
}
