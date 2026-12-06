import type { Analyzer } from '../analysis/analyzer.ts';
import type { EngineTerm } from '../engine/engine.ts';
import { YourSearchError } from '../errors.ts';
import type { IndexManifest } from '../manifest.ts';
import type { QuerySettings } from '../settings.ts';
import type { FilterField } from '../types.ts';
import { codePointLength, filterKey, truncateCodePoints, uniqueInOrder } from '../util/text.ts';
import type { SearchFilters } from './contracts.ts';
import type { QueryTermSpec } from './matching.ts';

function invalid(message: string): never {
  throw new YourSearchError('QUERY_INVALID', message);
}

export interface NormalizedText {
  readonly q: string;
  readonly terms: string[];
  readonly truncated: boolean;
}

export function normalizeQueryText(
  q: unknown,
  analyzer: Analyzer,
  settings: QuerySettings,
): NormalizedText {
  if (typeof q !== 'string') invalid('q must be a string');
  const cut = truncateCodePoints(q.normalize('NFC').trim(), settings.maxQueryChars);
  const allTerms = uniqueInOrder(analyzer.queryTerms(cut.text));
  const terms = allTerms.slice(0, settings.maxQueryTerms);
  return { q: cut.text, terms, truncated: cut.truncated || terms.length < allTerms.length };
}

export function intOption(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    invalid(`${name} must be an integer in [${min}, ${max}]`);
  }
  return value;
}

export function boolOption(value: unknown, fallback: boolean, name: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') invalid(`${name} must be a boolean`);
  return value;
}

/** Per manifest filter field: the selected filter keys, or null when the field is unfiltered. */
export interface NormalizedFilters {
  readonly selected: ReadonlyArray<ReadonlySet<string> | null>;
  /** Original spellings by key, for reporting selected values that have no matches. */
  readonly requested: ReadonlyArray<ReadonlyMap<string, string>>;
}

export function normalizeFilters(input: unknown, manifest: IndexManifest): NormalizedFilters {
  const fields = manifest.filters;
  const selected: Array<Set<string> | null> = fields.map(() => null);
  const requested = fields.map(() => new Map<string, string>());
  if (input === undefined) return { selected, requested };
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    invalid('filters must be an object');
  for (const [field, values] of Object.entries(input as SearchFilters)) {
    const index = fields.indexOf(field as FilterField);
    if (index < 0) invalid(`filters.${field} is not a filter field of this index`);
    if (values === undefined) continue;
    if (!Array.isArray(values) || values.some((v) => typeof v !== 'string')) {
      invalid(`filters.${field} must be an array of strings`);
    }
    const list = values as readonly string[];
    if (list.length > manifest.query.maxFilterValues) {
      invalid(`filters.${field} has more than ${manifest.query.maxFilterValues} values`);
    }
    if (list.length === 0) continue;
    const keys = new Set<string>();
    for (const value of list) {
      const key = filterKey(value);
      keys.add(key);
      if (!requested[index]?.has(key)) requested[index]?.set(key, value);
    }
    selected[index] = keys;
  }
  return { selected, requested };
}

/** Engine terms plus the matching rules the core uses to map index terms back to query terms. */
export function planTerms(
  terms: readonly string[],
  settings: QuerySettings,
  prefix: boolean,
  fuzzy: boolean,
): { engineTerms: EngineTerm[]; specs: QueryTermSpec[] } {
  const last = terms.length - 1;
  const engineTerms: EngineTerm[] = [];
  const specs: QueryTermSpec[] = [];
  terms.forEach((term, i) => {
    const usePrefix = prefix && i === last && codePointLength(term) >= settings.prefixMinLength;
    const useFuzzy =
      fuzzy &&
      settings.fuzziness > 0 &&
      settings.maxFuzzy > 0 &&
      codePointLength(term) >= settings.fuzzyMinLength;
    // Same distance rule as the engine: relative fuzziness over UTF-16 length, capped.
    const maxDistance = useFuzzy
      ? Math.min(settings.maxFuzzy, Math.round(term.length * settings.fuzziness))
      : 0;
    engineTerms.push({
      term,
      prefix: usePrefix,
      fuzzy: maxDistance > 0 ? settings.fuzziness : false,
    });
    specs.push({ term, prefix: usePrefix, maxDistance });
  });
  return { engineTerms, specs };
}
