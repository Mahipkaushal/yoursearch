import { describe, expect, it } from 'vitest';

import { documents } from '../../../fixtures/corpus-dev/documents.ts';
import {
  goldenQueries,
  goldenSuggestions,
  type GoldenQuery,
  type GoldenSuggestion,
} from '../../../fixtures/corpus-dev/golden.ts';
import { DEV_CORPUS_SETTINGS } from '../../../fixtures/corpus-dev/settings.ts';
import { buildAndOpen } from './helpers.ts';

const index = buildAndOpen(documents, DEV_CORPUS_SETTINGS);

async function check(golden: GoldenQuery): Promise<void> {
  const response = await index.search({
    q: golden.q,
    limit: 10,
    ...(golden.filters ? { filters: golden.filters } : {}),
  });
  const ranked = response.results.map((r) => r.id);
  const context = `${golden.id} "${golden.q}" -> ${JSON.stringify(ranked.slice(0, 5))}`;
  if (golden.expect.total !== undefined) expect(response.total, context).toBe(golden.expect.total);
  if (golden.expect.first !== undefined) expect(ranked[0], context).toBe(golden.expect.first);
  if (golden.expect.top !== undefined) {
    const topK = ranked.slice(0, golden.expect.top.k);
    for (const id of golden.expect.top.ids) expect(topK, context).toContain(id);
  }
  // Every returned result must satisfy the structured filters (OR within, AND across fields).
  for (const [field, values] of Object.entries(golden.filters ?? {})) {
    const wanted = new Set((values ?? []).map((v) => v.toLowerCase()));
    for (const result of response.results) {
      const doc = result.document;
      const actual =
        field === 'type'
          ? [doc.type]
          : field === 'tags'
            ? doc.tags
            : field === 'source'
              ? [doc.source]
              : doc.authors.map((a) => a.name);
      expect(
        actual.some((v) => wanted.has(v.toLowerCase())),
        `${context}: ${result.id} violates ${field}`,
      ).toBe(true);
    }
  }
  if (golden.expect.bestHeading !== undefined) {
    const { id, anchor } = golden.expect.bestHeading;
    const result = response.results.find((r) => r.id === id);
    expect(result?.bestHeading?.anchor, context).toBe(anchor);
  }
}

const passing = goldenQueries.filter((g) => g.knownLimitation === undefined);
const limitations = goldenQueries.filter((g) => g.knownLimitation !== undefined);

describe('golden relevance suite', () => {
  it('covers every required category with unique ids', () => {
    const categories = new Set(goldenQueries.map((g) => g.category));
    expect([...categories].sort()).toEqual(
      [
        'code-identifier',
        'exact-title',
        'filename',
        'filter',
        'heading',
        'natural-language',
        'package-name',
        'partial',
        'typo',
        'unicode',
      ].sort(),
    );
    expect(new Set(goldenQueries.map((g) => g.id)).size).toBe(goldenQueries.length);
  });

  it.each(passing.map((g) => [g.id, g.q, g] as const))('%s: %s', async (_id, _q, golden) => {
    await check(golden);
  });
});

describe('golden relevance suite: known limitations (expected to fail until fixed)', () => {
  it.fails.each(limitations.map((g) => [g.id, g.q, g] as const))(
    '%s: %s',
    async (_id, _q, golden) => {
      await check(golden);
    },
  );
});

async function checkSuggestion(golden: GoldenSuggestion): Promise<void> {
  const response = await index.suggest({
    q: golden.q,
    ...(golden.filters ? { filters: golden.filters } : {}),
  });
  const texts = response.suggestions.map((s) => s.text);
  const context = `${golden.id} "${golden.q}" -> ${JSON.stringify(texts)}`;
  if (golden.expect.exactly !== undefined) expect(texts, context).toEqual(golden.expect.exactly);
  if (golden.expect.first !== undefined) expect(texts[0], context).toBe(golden.expect.first);
  if (golden.expect.top !== undefined) {
    for (const text of golden.expect.top.texts) {
      expect(texts.slice(0, golden.expect.top.k), context).toContain(text);
    }
  }
}

describe('golden suggestions', () => {
  it.each(
    goldenSuggestions
      .filter((g) => g.knownLimitation === undefined)
      .map((g) => [g.id, g.q, g] as const),
  )('%s: %s', async (_id, _q, golden) => {
    await checkSuggestion(golden);
  });
});

const suggestionLimitations = goldenSuggestions.filter((g) => g.knownLimitation !== undefined);

describe.runIf(suggestionLimitations.length > 0)(
  'golden suggestions: known limitations (expected to fail until fixed)',
  () => {
    it.fails.each(suggestionLimitations.map((g) => [g.id, g.q, g] as const))(
      '%s: %s',
      async (_id, _q, golden) => {
        await checkSuggestion(golden);
      },
    );
  },
);

describe('golden suggestions: tie-breaker regression (TD-25)', () => {
  it('SG03: equal scores, so "query" (2 more characters) precedes "queries" (4 more)', async () => {
    const { suggestions } = await index.suggest({ q: 'react que', limit: 10 });
    const query = suggestions.find((s) => s.text === 'react query');
    const queries = suggestions.find((s) => s.text === 'react queries');
    expect(query).toBeDefined();
    expect(queries).toBeDefined();
    expect(query?.score).toBe(queries?.score);
    expect(suggestions.indexOf(query as (typeof suggestions)[number])).toBeLessThan(
      suggestions.indexOf(queries as (typeof suggestions)[number]),
    );
  });

  // SG12 and SG13 orders are decided by different weights; the tie-breaker must not
  // change them. These are the orders recorded before the tie-breaker was added.
  it.each([
    ['SG12', 'str', ['streams', 'strict', 'structured', 'structure', 'stream']],
    ['SG13', 'con', ['config', 'configuration', 'control', 'context', 'content']],
  ] as const)('%s: "%s" keeps its weight order', async (_id, q, expected) => {
    const { suggestions } = await index.suggest({ q, limit: 5 });
    expect(suggestions.map((s) => s.text)).toEqual(expected);
    const scores = suggestions.map((s) => s.score);
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i]).toBeLessThan(scores[i - 1] ?? Infinity);
    }
  });
});
