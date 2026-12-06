import { analyzerFingerprint, createAnalyzer, type InternalAnalyzer } from './analysis/analyzer.ts';
import type { EngineHit, EngineQuery } from './engine/engine.ts';
import { YourSearchError } from './errors.ts';
import type { IndexManifest } from './manifest.ts';
import {
  loadPartition,
  type DocRecord,
  type LoadedPartition,
  type SerializedPartition,
} from './partition.ts';
import type {
  DocStoreReader,
  FacetValue,
  ResultExplanation,
  SearchIndex,
  SearchOptions,
  SearchRequest,
  SearchResponse,
  SearchResult,
  SuggestRequest,
  SuggestResponse,
  Suggestion,
} from './query/contracts.ts';
import { selectBestHeading } from './query/headings.ts';
import { TermMatcher, type QueryTermSpec } from './query/matching.ts';
import {
  boolOption,
  intOption,
  normalizeFilters,
  normalizeQueryText,
  planTerms,
  type NormalizedFilters,
} from './query/request.ts';
import { selectTop } from './query/select.ts';
import { highlightRanges, makeSnippet } from './query/snippet.ts';
import type { AbortSignalLike, FilterField, StoredDocument } from './types.ts';
import { codePointLength, compareCodePoints, uniqueInOrder } from './util/text.ts';

export interface OpenIndexInput {
  /** A manifest returned by `parseManifest`. */
  readonly manifest: IndexManifest;
  /** Parsed partition index files, keyed by partition id (see `parseSerializedPartition`). */
  readonly partitions: ReadonlyMap<string, SerializedPartition>;
  readonly docStore: DocStoreReader;
}

/** Round to 6 decimal places, so last-bit differences between JS engines cannot reorder results. */
export function roundScore(score: number): number {
  return Math.round(score * 1e6) / 1e6;
}

/** Open built artifacts for querying. Throws `INDEX_FORMAT_UNSUPPORTED` or `ANALYZER_MISMATCH`. */
export function openIndex(input: OpenIndexInput): SearchIndex {
  const { manifest, docStore } = input;
  if (analyzerFingerprint(manifest.analyzer.options) !== manifest.analyzer.fingerprint) {
    throw new YourSearchError(
      'ANALYZER_MISMATCH',
      'analyzer fingerprint does not match its options',
    );
  }
  if (manifest.partitions.length !== 1) {
    // Partitions are a later, benchmark-driven feature (M10); v0.1 artifacts have exactly one.
    throw new YourSearchError(
      'INDEX_FORMAT_UNSUPPORTED',
      'this runtime supports exactly one partition',
    );
  }
  const descriptor = manifest.partitions[0];
  const serialized = descriptor === undefined ? undefined : input.partitions.get(descriptor.id);
  if (descriptor === undefined || serialized === undefined) {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', 'missing partition data');
  }
  const partition = loadPartition(manifest, descriptor, serialized);
  const analyzer = createAnalyzer(manifest.analyzer.options);
  return new CoreSearchIndex(manifest, partition, analyzer, docStore);
}

interface Scored {
  readonly hit: EngineHit;
  readonly record: DocRecord;
  readonly score: number;
  readonly multipliers: ResultExplanation['multipliers'];
}

/**
 * One entry. search(q) followed by suggest(q) shares a plan for short last terms, and
 * paging or filter changes reuse the previous plan. Measured at M1: two entries cost
 * more in garbage collection (large retained match sets) than they saved.
 */
const ENGINE_CACHE_ENTRIES = 1;

/** Dictionary candidates considered per suggestion request (at least maxSuggestLimit). */
const SUGGEST_CANDIDATES = 32;

const byRank = (a: Scored, b: Scored): number =>
  b.score - a.score || compareCodePoints(a.record.id, b.record.id);

class CoreSearchIndex implements SearchIndex {
  readonly manifest: IndexManifest;
  private readonly partition: LoadedPartition;
  private readonly analyzer: InternalAnalyzer;
  private readonly docStore: DocStoreReader;
  private readonly referenceDay: number | null;
  /**
   * Most-recently-used engine results, keyed by the exact engine query. Type-ahead
   * UIs call search() and suggest() for the same text, and paging or toggling filters
   * repeats the same engine query; the engine is pure, so reuse is output-identical.
   */
  private readonly engineCache: Array<{ key: string; hits: readonly EngineHit[] }> = [];

  constructor(
    manifest: IndexManifest,
    partition: LoadedPartition,
    analyzer: InternalAnalyzer,
    docStore: DocStoreReader,
  ) {
    this.manifest = manifest;
    this.partition = partition;
    this.analyzer = analyzer;
    this.docStore = docStore;
    const reference = manifest.stats.referenceDate;
    this.referenceDay =
      reference === undefined ? null : Math.floor(Date.parse(reference) / 86_400_000);
  }

  async search(request: SearchRequest, options: SearchOptions = {}): Promise<SearchResponse> {
    checkAborted(options.signal);
    const settings = this.manifest.query;
    const req = asRequest(request);
    const text = normalizeQueryText(req.q, this.analyzer, settings);
    const limit = intOption(req.limit, settings.defaultLimit, 1, settings.maxLimit, 'limit');
    const offset = intOption(req.offset, 0, 0, settings.maxOffset, 'offset');
    const prefix = boolOption(req.prefix, settings.prefix, 'prefix');
    const fuzzy = boolOption(req.fuzzy, settings.fuzzy, 'fuzzy');
    const withFacets =
      boolOption(req.facets, this.manifest.filters.length > 0, 'facets') &&
      this.manifest.filters.length > 0;
    const filters = normalizeFilters(req.filters, this.manifest);
    const selection = toSelection(filters, this.partition);

    const { engineTerms, specs } = planTerms(text.terms, settings, prefix, fuzzy);
    let relaxed = false;
    let hits = this.queryEngine({ terms: engineTerms, combineWith: settings.combineWith });
    if (
      hits.length === 0 &&
      settings.combineWith === 'AND' &&
      settings.relaxToOr &&
      engineTerms.length > 1
    ) {
      hits = this.queryEngine({ terms: engineTerms, combineWith: 'OR' });
      relaxed = true;
    }

    // Signals over the complete match set, then one pass for filters, total, and facets.
    const queryKey = text.terms.join(' ');
    const counts = this.manifest.filters.map((_, f) =>
      new Array<number>(this.partition.filterValues[f]?.length ?? 0).fill(0),
    );
    const matches: Scored[] = [];
    for (const hit of hits) {
      const record = this.partition.records.get(hit.id);
      if (record === undefined)
        throw new YourSearchError(
          'INDEX_FORMAT_UNSUPPORTED',
          `engine returned unknown id ${hit.id}`,
        );
      const failing = failingFilter(record, selection);
      if (failing === FAILS_SEVERAL) continue;
      if (withFacets) countFacets(record, failing, counts);
      if (failing !== PASSES) continue;
      matches.push(this.score(hit, record, queryKey));
    }

    const page = selectTop(matches, offset + limit, byRank).slice(offset);
    checkAborted(options.signal);
    const documents = await this.hydrate(page.map((s) => s.record));
    checkAborted(options.signal);

    const results = page.map((scored, i) =>
      this.toResult(scored, documents[i] as StoredDocument, specs, options.explain === true),
    );
    return {
      buildId: this.manifest.buildId,
      query: { q: text.q, terms: text.terms, relaxed, truncated: text.truncated },
      total: matches.length,
      results,
      ...(withFacets ? { facets: this.facets(counts, filters) } : {}),
    };
  }

  suggest(
    request: SuggestRequest,
    options: Pick<SearchOptions, 'signal'> = {},
  ): Promise<SuggestResponse> {
    try {
      return Promise.resolve(this.suggestNow(request, options));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private suggestNow(
    request: SuggestRequest,
    options: Pick<SearchOptions, 'signal'>,
  ): SuggestResponse {
    checkAborted(options.signal);
    const settings = this.manifest.query;
    const req = asRequest(request);
    const text = normalizeQueryText(req.q, this.analyzer, settings);
    const limit = intOption(
      req.limit,
      settings.defaultSuggestLimit,
      1,
      settings.maxSuggestLimit,
      'limit',
    );
    const selection = toSelection(normalizeFilters(req.filters, this.manifest), this.partition);
    const response = (suggestions: Suggestion[]): SuggestResponse => ({
      buildId: this.manifest.buildId,
      query: { q: text.q, terms: text.terms, truncated: text.truncated },
      suggestions,
    });
    const last = text.terms.at(-1);
    if (last === undefined) return response([]);

    // Candidates come from the build-time completion dictionary (TD-25): completions of
    // the last term once it reaches prefixMinLength, otherwise the exact term only.
    const expand = codePointLength(last) >= settings.prefixMinLength;
    const candidates = this.partition.completions.candidates(
      last,
      expand,
      Math.max(SUGGEST_CANDIDATES, limit),
    );
    if (candidates.length === 0) return response([]);
    const head = text.terms.slice(0, -1);
    const constrained = head.length > 0 || selection.some((selected) => selected !== null);

    if (!constrained) {
      // Single term, no filters: rank by the dictionary's field-weighted document
      // frequency, equal weights by fewer additional characters (see CompletionDictionary).
      // No engine query is needed, so cost does not grow with the corpus.
      return response(
        candidates
          .slice(0, limit)
          .map((candidate) => ({ text: candidate.term, score: roundScore(candidate.weight) })),
      );
    }

    // Earlier terms or filters: rank candidates by the relevance of the documents that
    // match all earlier terms (exact), one candidate, and the filters, as before. Only
    // the candidates are queried, not every completion of the prefix.
    const { engineTerms } = planTerms(head, settings, false, false);
    const alternatives = candidates.map((candidate) => candidate.term);
    const wanted = new Set(alternatives);
    const scores = new Map<string, number>();
    const query: EngineQuery = {
      terms: [...engineTerms, { term: last, prefix: false, fuzzy: false, alternatives }],
      combineWith: 'AND',
    };
    for (const hit of this.queryEngine(query)) {
      const record = this.partition.records.get(hit.id);
      if (record === undefined || failingFilter(record, selection) !== PASSES) continue;
      for (const term of Object.keys(hit.match)) {
        if (wanted.has(term)) scores.set(term, (scores.get(term) ?? 0) + roundScore(hit.score));
      }
    }
    // Order: score; between equal scores, the completion needing fewer additional
    // characters (all candidates share the typed prefix and the earlier terms); then
    // text by code point. Length never reorders candidates whose scores differ.
    const lengths = new Map(candidates.map((candidate) => [candidate.term, candidate.length]));
    const suggestions = [...scores]
      .map(([term, score]) => ({
        text: [...head, term].join(' '),
        score: roundScore(score),
        length: lengths.get(term) ?? 0,
      }))
      .sort((a, b) => b.score - a.score || a.length - b.length || compareCodePoints(a.text, b.text))
      .slice(0, limit)
      .map(({ text, score }) => ({ text, score }));
    return response(suggestions);
  }

  private queryEngine(query: EngineQuery): readonly EngineHit[] {
    const key = JSON.stringify(query);
    const index = this.engineCache.findIndex((entry) => entry.key === key);
    if (index >= 0) {
      const [entry] = this.engineCache.splice(index, 1);
      if (entry !== undefined) {
        this.engineCache.unshift(entry);
        return entry.hits;
      }
    }
    const hits = this.partition.engine.query(query);
    this.engineCache.unshift({ key, hits });
    if (this.engineCache.length > ENGINE_CACHE_ENTRIES) this.engineCache.pop();
    return hits;
  }

  private score(hit: EngineHit, record: DocRecord, queryKey: string): Scored {
    const ranking = this.manifest.ranking;
    const type = ranking.typeBoost[record.type] ?? 1;
    const exactTitle =
      queryKey.length > 0 && queryKey === record.titleKey ? ranking.exactTitleBoost : 1;
    let recency = 1;
    if (ranking.recency !== null && record.day !== null && this.referenceDay !== null) {
      const ageDays = Math.max(0, this.referenceDay - record.day);
      recency = 1 + ranking.recency.weight * 0.5 ** (ageDays / ranking.recency.halfLifeDays);
    }
    return {
      hit,
      record,
      score: roundScore(hit.score * type * exactTitle * recency),
      multipliers: { type, exactTitle, recency },
    };
  }

  private async hydrate(records: readonly DocRecord[]): Promise<StoredDocument[]> {
    const partitionId = this.partition.descriptor.id;
    const chunkIds = uniqueInOrder(records.map((r) => r.chunk)).sort((a, b) => a - b);
    const chunks = await Promise.all(
      chunkIds.map((chunk) => this.docStore.getChunk(partitionId, chunk)),
    );
    const byId = new Map<string, StoredDocument>();
    for (const chunk of chunks) for (const doc of chunk) byId.set(doc.id, doc);
    return records.map((record) => {
      const doc = byId.get(record.id);
      if (doc === undefined) {
        throw new YourSearchError(
          'DOCSTORE_INVALID',
          `chunk ${record.chunk} does not contain document ${record.id}`,
        );
      }
      return doc;
    });
  }

  private toResult(
    scored: Scored,
    document: StoredDocument,
    specs: readonly QueryTermSpec[],
    explain: boolean,
  ): SearchResult {
    const matchedTerms = Object.keys(scored.hit.match).sort(compareCodePoints);
    const matcher = new TermMatcher(specs, new Set(matchedTerms));
    const headingTerms = new Set(
      matchedTerms.filter((term) => scored.hit.match[term]?.includes('headings') === true),
    );
    const heading = selectBestHeading(document, headingTerms, this.analyzer, matcher);
    const result: SearchResult = {
      id: document.id,
      score: scored.score,
      document,
      snippet: makeSnippet(document.content, document.description, this.analyzer, matcher),
      titleHighlights: highlightRanges(document.title, this.analyzer, matcher),
      ...(heading.best === undefined ? {} : { bestHeading: heading.best }),
      matchedTerms,
    };
    if (!explain) return result;
    const fieldMatches: Record<string, readonly string[]> = {};
    for (const term of matchedTerms) fieldMatches[term] = [...(scored.hit.match[term] ?? [])];
    return {
      ...result,
      explain: {
        engineScore: roundScore(scored.hit.score),
        multipliers: scored.multipliers,
        fieldMatches,
        headingCandidates: heading.candidates,
      },
    };
  }

  private facets(
    counts: readonly number[][],
    filters: NormalizedFilters,
  ): Partial<Record<FilterField, FacetValue[]>> {
    const result: Partial<Record<FilterField, FacetValue[]>> = {};
    const max = this.manifest.query.maxFacetValues;
    this.manifest.filters.forEach((field, f) => {
      const values = this.partition.filterValues[f] ?? [];
      const fieldCounts = counts[f] ?? [];
      const listed = fieldCounts
        .map((count, index) => ({ index, count }))
        .filter((e) => e.count > 0)
        .sort(
          (a, b) =>
            b.count - a.count || compareCodePoints(values[a.index] ?? '', values[b.index] ?? ''),
        )
        .slice(0, max);
      const out: FacetValue[] = listed.map((e) => ({
        value: values[e.index] ?? '',
        count: e.count,
      }));
      // Selected values are always reported, even with zero matches, so a UI can clear them.
      const shown = new Set(listed.map((e) => e.index));
      const extra: FacetValue[] = [];
      for (const key of filters.selected[f] ?? []) {
        const index = this.partition.filterIndex[f]?.get(key);
        if (index !== undefined && shown.has(index)) continue;
        extra.push(
          index === undefined
            ? { value: filters.requested[f]?.get(key) ?? key, count: 0 }
            : { value: values[index] ?? key, count: fieldCounts[index] ?? 0 },
        );
      }
      extra.sort((a, b) => compareCodePoints(a.value, b.value));
      result[field] = [...out, ...extra];
    });
    return result;
  }
}

const PASSES = -1;
const FAILS_SEVERAL = -2;

/** Per filter field: selected value indexes in this partition's tables, or null (unfiltered). */
type Selection = ReadonlyArray<ReadonlySet<number> | null>;

function toSelection(filters: NormalizedFilters, partition: LoadedPartition): Selection {
  return filters.selected.map((keys, f) => {
    if (keys === null) return null;
    const indexes = new Set<number>();
    for (const key of keys) {
      const index = partition.filterIndex[f]?.get(key);
      if (index !== undefined) indexes.add(index);
    }
    return indexes; // may be empty: a selection that matches nothing
  });
}

/** PASSES, FAILS_SEVERAL, or the index of the single filter field the record fails. */
function failingFilter(record: DocRecord, selection: Selection): number {
  let failing = PASSES;
  for (let f = 0; f < selection.length; f++) {
    const selected = selection[f];
    if (selected === null || selected === undefined) continue;
    if ((record.filters[f] ?? []).some((value) => selected.has(value))) continue;
    if (failing !== PASSES) return FAILS_SEVERAL;
    failing = f;
  }
  return failing;
}

function countFacets(record: DocRecord, failing: number, counts: number[][]): void {
  for (let f = 0; f < counts.length; f++) {
    if (failing !== PASSES && failing !== f) continue;
    const fieldCounts = counts[f];
    if (fieldCounts === undefined) continue;
    for (const value of record.filters[f] ?? []) fieldCounts[value] = (fieldCounts[value] ?? 0) + 1;
  }
}

function checkAborted(signal: AbortSignalLike | undefined): void {
  if (signal?.aborted === true) throw new YourSearchError('ABORTED', 'the operation was aborted');
}

function asRequest<T extends object>(request: T): T {
  if (typeof request !== 'object' || (request as unknown) === null) {
    throw new YourSearchError('QUERY_INVALID', 'request must be an object');
  }
  return request;
}
