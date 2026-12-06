import { describe, expect, it } from 'vitest';

import {
  generateFacetCorpus,
  toSearchDocument,
  type FacetDocument,
  type QueryWord,
} from '../../../fixtures/corpus-facets/generate.ts';
import type { FilterField, SearchFilters, SearchResponse } from '../src/index.ts';
import { buildAndOpen } from './helpers.ts';

// Brute-force oracle for totals, pagination, and disjunctive facets (ARCHITECTURE 7.2).
const FIELDS: FilterField[] = ['type', 'tags', 'source', 'language', 'metadata.category'];
const corpus = generateFacetCorpus();
const index = buildAndOpen(corpus.map(toSearchDocument), { filters: FIELDS });

function valuesOf(doc: FacetDocument, field: FilterField): string[] {
  switch (field) {
    case 'type':
      return [doc.type];
    case 'tags':
      return [...doc.tags];
    case 'source':
      return [doc.source.sourceId];
    case 'language':
      return doc.language === undefined ? [] : [doc.language];
    default:
      return [String(doc.metadata?.category)];
  }
}

const key = (v: string): string => v.toLowerCase();

function oracle(words: readonly QueryWord[], filters: SearchFilters) {
  let matched = corpus.filter((d) => words.every((w) => d.words.has(w)));
  let relaxed = false;
  if (matched.length === 0 && words.length > 1) {
    matched = corpus.filter((d) => words.some((w) => d.words.has(w)));
    relaxed = true;
  }
  const passes = (d: FacetDocument, field: FilterField): boolean => {
    const selected = filters[field];
    if (selected === undefined || selected.length === 0) return true;
    const keys = new Set(selected.map(key));
    return valuesOf(d, field).some((v) => keys.has(key(v)));
  };
  const results = matched.filter((d) => FIELDS.every((f) => passes(d, f)));
  // Display value: first spelling in id order across the whole corpus (build-time table).
  const display = new Map<string, Map<string, string>>();
  for (const field of FIELDS) {
    const m = new Map<string, string>();
    for (const d of [...corpus].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      for (const v of valuesOf(d, field)) if (!m.has(key(v))) m.set(key(v), v);
    }
    display.set(field, m);
  }
  const facets: Record<string, Map<string, number>> = {};
  for (const field of FIELDS) {
    const counts = new Map<string, number>();
    for (const d of matched) {
      if (!FIELDS.every((f) => f === field || passes(d, f))) continue;
      for (const k of new Set(valuesOf(d, field).map(key))) {
        const label = display.get(field)?.get(k) ?? k;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    facets[field] = counts;
  }
  return { results, relaxed, facets };
}

async function allPages(
  q: string,
  filters: SearchFilters,
  limit: number,
): Promise<{ ids: string[]; scores: number[]; first: SearchResponse }> {
  const ids: string[] = [];
  const scores: number[] = [];
  let first: SearchResponse | undefined;
  for (let offset = 0; offset <= 500; offset += limit) {
    const page = await index.search({ q, filters, limit, offset, prefix: false, fuzzy: false });
    first ??= page;
    expect(page.total).toBe(first.total); // total is independent of the page
    ids.push(...page.results.map((r) => r.id));
    scores.push(...page.results.map((r) => r.score));
    if (offset + limit >= page.total) break;
  }
  if (first === undefined) throw new Error('no pages');
  return { ids, scores, first };
}

const CASES: ReadonlyArray<[name: string, words: QueryWord[], filters: SearchFilters]> = [
  ['no filters', ['config'], {}],
  ['one field', ['config'], { type: ['doc'] }],
  ['OR within a field', ['config'], { type: ['doc', 'post'] }],
  ['two fields', ['config'], { type: ['doc'], tags: ['react'] }],
  [
    'three fields, mixed case values',
    ['config'],
    { type: ['post', 'project'], tags: ['REACT', 'node'], 'metadata.category': ['guide'] },
  ],
  ['multi-term AND', ['config', 'deploy'], { source: ['docs', 'blog'] }],
  ['language filter (some documents have none)', ['config'], { language: ['de'] }],
  ['unknown filter value', ['config'], { tags: ['nonexistent'] }],
  ['relaxed OR query', ['alpha', 'omega'], { type: ['doc'] }],
];

describe('facets oracle: corpus sanity', () => {
  it('has match sets far larger than the maximum page size', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(300);
    expect(corpus.filter((d) => d.words.has('config')).length).toBeGreaterThanOrEqual(250);
  });
});

describe.each(CASES)('facets oracle: %s', (_name, words, filters) => {
  const q = words.join(' ');
  const expected = oracle(words, filters);

  it('total equals the oracle, and relaxation matches', async () => {
    const response = await index.search({ q, filters, prefix: false, fuzzy: false });
    expect(response.total).toBe(expected.results.length);
    expect(response.query.relaxed).toBe(expected.relaxed);
  });

  it.each([1, 10, 50])(
    'pages of %i cover the result set exactly once, in rank order',
    async (limit) => {
      const { ids, scores } = await allPages(q, filters, limit);
      const expectedIds = expected.results.map((d) => d.id).sort();
      expect(expected.results.length).toBeLessThan(500); // every result is reachable within maxOffset
      expect(new Set(ids).size).toBe(ids.length); // no duplicates
      expect([...ids].sort()).toEqual(expectedIds); // no gaps, nothing extra
      for (let i = 1; i < ids.length; i++) {
        const prev = scores[i - 1] ?? 0;
        const cur = scores[i] ?? 0;
        expect(prev > cur || (prev === cur && (ids[i - 1] ?? '') < (ids[i] ?? ''))).toBe(true);
      }
    },
  );

  it('pages are identical regardless of page size', async () => {
    const one = await allPages(q, filters, 1);
    const fifty = await allPages(q, filters, 50);
    expect(one.ids).toEqual(fifty.ids);
  });

  it('disjunctive facet counts equal the oracle, sorted by count then value', async () => {
    const response = await index.search({ q, filters, prefix: false, fuzzy: false });
    for (const field of FIELDS) {
      const facet = response.facets?.[field] ?? [];
      const expectedCounts = expected.facets[field] ?? new Map<string, number>();
      const positive = facet.filter((f) => f.count > 0);
      expect(new Map(positive.map((f) => [f.value, f.count]))).toEqual(expectedCounts);
      for (let i = 1; i < positive.length; i++) {
        const a = positive[i - 1];
        const b = positive[i];
        if (a === undefined || b === undefined) continue;
        expect(a.count > b.count || (a.count === b.count && a.value < b.value)).toBe(true);
      }
      // Every selected value is reported, even with a zero count.
      for (const selected of filters[field] ?? []) {
        expect(facet.some((f) => key(f.value) === key(selected))).toBe(true);
      }
    }
  });

  it('facets: false changes neither total nor page', async () => {
    const withFacets = await index.search({ q, filters, prefix: false, fuzzy: false, limit: 20 });
    const without = await index.search({
      q,
      filters,
      prefix: false,
      fuzzy: false,
      limit: 20,
      facets: false,
    });
    expect(without.facets).toBeUndefined();
    expect(without.total).toBe(withFacets.total);
    expect(without.results.map((r) => r.id)).toEqual(withFacets.results.map((r) => r.id));
  });
});

describe('facets oracle: edges', () => {
  it('an offset beyond the total returns an empty page with the correct total', async () => {
    const response = await index.search({
      q: 'cache',
      filters: { type: ['page'] },
      offset: 500,
      prefix: false,
      fuzzy: false,
    });
    expect(response.results).toEqual([]);
    expect(response.total).toBe(oracle(['cache'], { type: ['page'] }).results.length);
  });

  it('reports an unknown selected value with count 0 using the requested spelling', async () => {
    const response = await index.search({
      q: 'config',
      filters: { tags: ['Nonexistent'] },
      prefix: false,
      fuzzy: false,
    });
    expect(response.total).toBe(0);
    expect(response.facets?.tags).toContainEqual({ value: 'Nonexistent', count: 0 });
  });
});
