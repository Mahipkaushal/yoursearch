import { describe, expect, it } from 'vitest';

import {
  buildIndex,
  openIndex,
  parseManifest,
  parseSerializedPartition,
  YourSearchError,
  type SearchIndex,
} from '../src/index.ts';
import { buildAndOpen, doc, ids, publish } from './helpers.ts';

const corpus = [
  doc({
    id: 'hooks',
    title: 'React hooks overview',
    content: 'Hooks let components use state. useState and useEffect are the core hooks.',
    tags: ['react'],
  }),
  doc({
    id: 'effect',
    title: 'Using useEffect',
    content: 'useEffect synchronizes a component with an external system.',
    tags: ['react'],
  }),
  doc({
    id: 'streams',
    title: 'Node.js streams',
    content: 'Readable and writable streams in node:fs handle backpressure.',
    tags: ['node'],
    type: 'post',
  }),
  doc({
    id: 'config',
    title: 'Configuration',
    content: 'Configure the build with vite.config.ts and tsconfig.json.',
    tags: ['tooling'],
  }),
];

describe('search: matching', () => {
  const index = buildAndOpen(corpus, { filters: ['type', 'tags'] });

  it('matches camelCase identifiers exactly and through their parts', async () => {
    expect(ids(await index.search({ q: 'useEffect' }))).toEqual(['effect', 'hooks']);
    expect(ids(await index.search({ q: 'use effect' }))).toEqual(['effect', 'hooks']);
  });

  it('applies prefix matching to the last term only', async () => {
    expect(ids(await index.search({ q: 'strea' }))).toEqual(['streams']);
    expect(ids(await index.search({ q: 'strea node', prefix: true }))).toEqual(['streams']); // relaxed: 'strea' is not last
    expect((await index.search({ q: 'strea node' })).query.relaxed).toBe(true);
    expect((await index.search({ q: 'strea', prefix: false })).total).toBe(0);
  });

  it('applies fuzzy matching only to terms of at least 4 characters', async () => {
    expect(ids(await index.search({ q: 'backpresure' }))).toEqual(['streams']);
    expect((await index.search({ q: 'backpresure', fuzzy: false })).total).toBe(0);
    expect((await index.search({ q: 'nod', prefix: false })).total).toBe(0); // 3 chars: no fuzzy
  });

  it('combines terms with AND and relaxes to OR only when AND finds nothing', async () => {
    const and = await index.search({ q: 'react hooks' });
    expect(and.query.relaxed).toBe(false);
    expect(ids(and)).toEqual(['hooks']);
    const relaxed = await index.search({ q: 'react streams' });
    expect(relaxed.query.relaxed).toBe(true);
    expect([...ids(relaxed)].sort()).toEqual(['effect', 'hooks', 'streams']);
  });

  it('treats quoted text as ordinary terms (no phrase search, Q6)', async () => {
    const quoted = await index.search({ q: '"external system"' });
    expect(quoted.query.terms).toEqual(['external', 'system']);
    expect(ids(quoted)).toEqual(['effect']);
  });

  it('matches file names and package-like identifiers', async () => {
    expect(ids(await index.search({ q: 'vite.config.ts' }))).toEqual(['config']);
    expect(ids(await index.search({ q: 'tsconfig' }))).toEqual(['config']);
    expect(ids(await index.search({ q: 'node:fs' }))).toEqual(['streams']);
  });

  it('returns an empty response for queries without terms', async () => {
    const response = await index.search({ q: '  ?! ' });
    expect(response.total).toBe(0);
    expect(response.results).toEqual([]);
    expect(response.query.terms).toEqual([]);
  });
});

describe('search: ranking and ordering', () => {
  it('weights title matches above content matches', async () => {
    const index = buildAndOpen([
      doc({ id: 'a', title: 'Notes', content: 'Something about caching here.' }),
      doc({ id: 'b', title: 'Caching', content: 'Notes.' }),
    ]);
    expect(ids(await index.search({ q: 'caching' }))).toEqual(['b', 'a']);
  });

  it('applies the exact-title boost', async () => {
    const docs = [
      doc({ id: 'a', title: 'Getting started guide', content: 'x' }),
      doc({ id: 'b', title: 'Getting started', content: 'x' }),
    ];
    const boosted = await buildAndOpen(docs, { ranking: { exactTitleBoost: 3 } }).search(
      { q: 'getting started' },
      { explain: true },
    );
    expect(boosted.results[0]?.id).toBe('b');
    expect(boosted.results[0]?.explain?.multipliers.exactTitle).toBe(3);
    expect(boosted.results[1]?.explain?.multipliers.exactTitle).toBe(1);
  });

  it('applies type boosts', async () => {
    const docs = [
      doc({ id: 'a', type: 'post', title: 'Caching' }),
      doc({ id: 'b', type: 'doc', title: 'Caching' }),
    ];
    expect(ids(await buildAndOpen(docs).search({ q: 'caching' }))).toEqual(['a', 'b']); // tie -> id order
    expect(
      ids(
        await buildAndOpen(docs, { ranking: { typeBoost: { doc: 2 } } }).search({ q: 'caching' }),
      ),
    ).toEqual(['b', 'a']);
  });

  it('applies recency relative to the newest document, never the clock', async () => {
    const docs = [
      doc({ id: 'old', title: 'Release notes', publishedAt: '2020-01-01T00:00:00.000Z' }),
      doc({ id: 'new', title: 'Release notes', publishedAt: '2024-01-01T00:00:00.000Z' }),
    ];
    const index = buildAndOpen(docs, {
      ranking: { recency: { field: 'publishedAt', halfLifeDays: 365, weight: 1 } },
    });
    const response = await index.search({ q: 'release notes' }, { explain: true });
    expect(ids(response)).toEqual(['new', 'old']);
    expect(response.results[0]?.explain?.multipliers.recency).toBe(2); // age 0 -> 1 + 1 * 0.5^0
  });

  it('breaks exact score ties by id in code-point order', async () => {
    const docs = ['b', 'a', 'é', 'c'].map((id) =>
      doc({ id, title: 'Same title', content: 'same' }),
    );
    const response = await buildAndOpen(docs).search({ q: 'same' });
    expect(new Set(response.results.map((r) => r.score)).size).toBe(1);
    expect(ids(response)).toEqual(['a', 'b', 'c', 'é']);
  });

  it('rounds scores to 6 decimal places', async () => {
    const response = await buildAndOpen(corpus).search({ q: 'hooks' });
    for (const r of response.results) expect(Math.round(r.score * 1e6) / 1e6).toBe(r.score);
  });
});

describe('search: request validation and limits', () => {
  const index = buildAndOpen(corpus, { filters: ['type'] });
  const code = async (fn: () => Promise<unknown>): Promise<string | undefined> => {
    try {
      await fn();
    } catch (error) {
      return error instanceof YourSearchError ? error.code : 'OTHER';
    }
    return undefined;
  };

  it.each([
    [{ q: 'x', limit: 0 }],
    [{ q: 'x', limit: 51 }],
    [{ q: 'x', limit: 1.5 }],
    [{ q: 'x', offset: 501 }],
    [{ q: 'x', filters: { tags: ['react'] } }],
    [{ q: 'x', filters: { type: 'doc' } }],
    [{ q: 'x', filters: { type: Array.from({ length: 51 }, (_, i) => `t${i}`) } }],
    [{ q: 42 }],
    [{ q: 'x', prefix: 'yes' }],
  ])('rejects %j with QUERY_INVALID', async (request) => {
    expect(await code(() => index.search(request as never))).toBe('QUERY_INVALID');
  });

  it('truncates long queries and excess terms', async () => {
    const long = await index.search({ q: 'a'.repeat(300) });
    expect(long.query.truncated).toBe(true);
    expect(long.query.q).toHaveLength(256);
    const many = await index.search({
      q: Array.from({ length: 20 }, (_, i) => `term${i}`).join(' '),
    });
    expect(many.query.terms).toHaveLength(12);
    expect(many.query.truncated).toBe(true);
  });

  it('honours an aborted signal', async () => {
    expect(await code(() => index.search({ q: 'react' }, { signal: { aborted: true } }))).toBe(
      'ABORTED',
    );
  });
});

describe('search: results', () => {
  it('hydrates stored documents and explains scores on request', async () => {
    const index = buildAndOpen(corpus);
    const response = await index.search({ q: 'useeffect' }, { explain: true });
    const top = response.results[0];
    expect(top?.document.title).toBe('Using useEffect');
    expect(top?.matchedTerms).toEqual(['useeffect']);
    expect(top?.explain?.fieldMatches).toEqual({ useeffect: ['title', 'content'] });
    expect(response.buildId).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reports a missing document in a chunk as DOCSTORE_INVALID', async () => {
    const artifacts = publish(corpus);
    const manifest = parseManifest(JSON.parse(artifacts.manifestText));
    const descriptor = manifest.partitions[0];
    const indexText =
      descriptor === undefined ? '' : (artifacts.files.get(descriptor.index.path) ?? '');
    const broken: SearchIndex = openIndex({
      manifest,
      partitions: new Map([['default', parseSerializedPartition(indexText)]]),
      docStore: { getChunk: () => Promise.resolve([]) },
    });
    await expect(broken.search({ q: 'react' })).rejects.toThrow(/DOCSTORE_INVALID/);
  });
});

describe('prefix expansion starts at 3 characters (M1 review)', () => {
  const docs = [
    doc({ id: 'go', title: 'Go basics', content: 'Write Go programs.' }),
    doc({ id: 'golang', title: 'Golang notes', content: 'The golang toolchain.' }),
    doc({ id: 'digits', title: 'Versions', content: 'Release 3 of the tool.' }),
  ];
  const index = buildAndOpen(docs);

  it('two-character queries match whole tokens exactly', async () => {
    expect(ids(await index.search({ q: 'go' }))).toEqual(['go']);
  });

  it('two-character partial prefixes do not expand', async () => {
    expect((await index.search({ q: 'go' })).results.map((r) => r.id)).not.toContain('golang');
    expect((await index.search({ q: 'gl' })).total).toBe(0);
  });

  it('an explicit prefix: true does not lower the minimum', async () => {
    expect(ids(await index.search({ q: 'go', prefix: true }))).toEqual(['go']);
  });

  it('three-character prefixes expand', async () => {
    expect(ids(await index.search({ q: 'gol' }))).toEqual(['golang']);
  });

  it('one-character digit tokens still match exactly', async () => {
    expect(ids(await index.search({ q: '3' }))).toEqual(['digits']);
  });

  it('the minimum is an index setting recorded in the manifest', async () => {
    const legacy = buildAndOpen(docs, { query: { prefixMinLength: 2 } });
    expect(legacy.manifest.query.prefixMinLength).toBe(2);
    expect([...ids(await legacy.search({ q: 'go' }))].sort()).toEqual(['go', 'golang']);
    expect(index.manifest.query.prefixMinLength).toBe(3);
  });
});

describe('suggest', () => {
  const index = buildAndOpen(corpus, { filters: ['type'] });

  it('completes the last term among documents matching the earlier terms', async () => {
    const response = await index.suggest({ q: 'react hoo' });
    expect(response.suggestions.map((s) => s.text)).toEqual(['react hooks']);
  });

  it('ranks single-term suggestions by field-weighted document frequency', async () => {
    const response = await index.suggest({ q: 'use' });
    const texts = response.suggestions.map((s) => s.text);
    expect(texts).toContain('useeffect');
    expect(texts).toContain('usestate');
    const scores = response.suggestions.map((s) => s.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('does not expand a two-character last term', async () => {
    expect((await index.suggest({ q: 'us' })).suggestions).toEqual([]);
    const exact = buildAndOpen([doc({ id: 'a', title: 'Go', content: 'go go' })]);
    expect((await exact.suggest({ q: 'go' })).suggestions.map((s) => s.text)).toEqual(['go']);
  });

  it('respects filters and limits', async () => {
    expect((await index.suggest({ q: 'stre', filters: { type: ['doc'] } })).suggestions).toEqual(
      [],
    );
    expect(
      (await index.suggest({ q: 'stre', filters: { type: ['post'] } })).suggestions.length,
    ).toBeGreaterThan(0);
    expect((await index.suggest({ q: 'e', limit: 1 })).suggestions.length).toBeLessThanOrEqual(1);
    await expect(index.suggest({ q: 'x', limit: 11 })).rejects.toThrow(/QUERY_INVALID/);
  });

  it('orders equal weights by fewer additional characters, then document frequency, then term', async () => {
    const tied = buildAndOpen(
      [
        doc({ id: 'a', title: 'zebu', content: 'zebrafish zebrawood' }),
        doc({ id: 'b', title: 'zebroid', content: 'zebra zebrine zebrafish zebrawood' }),
        doc({ id: 'c', title: 'x', content: 'zebra zebrine' }),
        doc({ id: 'd', title: 'x', content: 'zebra zebrine' }),
        doc({ id: 'e', title: 'x', content: 'zebra zebrine zebs' }),
      ],
      { fields: { title: 4, content: 1 } },
    );
    // Weight 4: zebu (1 document), zebra (4), zebrine (4), zebroid (1).
    // - zebu before zebra: fewer additional characters wins over document frequency.
    // - zebrine before zebroid: same length, so document frequency decides.
    // Weight 2: zebrafish and zebrawood, same length and frequency, so code point order.
    // Weight 1: zebs is the shortest completion but has the lowest weight, so it is last.
    expect((await tied.suggest({ q: 'zeb', limit: 10 })).suggestions).toEqual([
      { text: 'zebu', score: 4 },
      { text: 'zebra', score: 4 },
      { text: 'zebrine', score: 4 },
      { text: 'zebroid', score: 4 },
      { text: 'zebrafish', score: 2 },
      { text: 'zebrawood', score: 2 },
      { text: 'zebs', score: 1 },
    ]);
  });

  it('breaks equal constrained scores by fewer additional characters, then text (SG03)', async () => {
    const single = buildAndOpen([
      doc({ id: 'rq', title: 'React Query', content: 'Queries, a query queue, and queryFn.' }),
      doc({ id: 'other', title: 'Vue', content: 'queries query' }),
    ]);
    const response = await single.suggest({ q: 'react que', limit: 10 });
    // One matching document, so every candidate has that document's score.
    const scores = new Set(response.suggestions.map((s) => s.score));
    expect(scores.size).toBe(1);
    // query and queue need 2 more characters (code point order between them), then
    // queries and queryfn need 4 (code point order between them).
    expect(response.suggestions.map((s) => s.text)).toEqual([
      'react query',
      'react queue',
      'react queries',
      'react queryfn',
    ]);
  });

  it('never lets completion length override a different relevance score', async () => {
    const weighted = buildAndOpen([
      doc({ id: 'a', title: 'React queries', content: 'query' }),
      doc({ id: 'b', title: 'React queries', content: 'more about queries' }),
      doc({ id: 'c', title: 'Vue query', content: 'query' }),
    ]);
    const suggestions = (await weighted.suggest({ q: 'react que' })).suggestions;
    // queries is in two react documents, query in one: queries scores higher and stays first.
    expect(suggestions.map((s) => s.text)).toEqual(['react queries', 'react query']);
    expect(suggestions[0]?.score).toBeGreaterThan(suggestions[1]?.score ?? Infinity);
  });

  it('uses only dictionary candidates when constrained, ranked by relevance', async () => {
    const response = await index.suggest({ q: 'node stre' });
    expect(response.suggestions.map((s) => s.text)).toEqual(['node streams']);
    expect(response.suggestions[0]?.score).toBeGreaterThan(0);
  });
});

describe('completion dictionary', () => {
  it('records field-weighted document frequency per index term, sorted by code point', () => {
    const built = buildIndex(
      [
        doc({ id: 'a', title: 'Kafka', content: 'kafka kafka streams' }),
        doc({ id: 'b', title: 'Notes', content: 'Kafka' }),
      ],
      { fields: { title: 4, content: 1 } },
    );
    const data = (
      JSON.parse(built.partitions[0]?.index ?? '{}') as {
        data: {
          completions: {
            version: number;
            terms: string[];
            docFrequency: number[];
            weight: number[];
          };
        };
      }
    ).data.completions;
    expect(data.version).toBe(1);
    expect(data.terms).toEqual([...data.terms].sort());
    const at = (term: string) => data.terms.indexOf(term);
    // kafka: doc a title (4) + content (1), doc b content (1) -> weight 6, in 2 documents.
    expect(data.weight[at('kafka')]).toBe(6);
    expect(data.docFrequency[at('kafka')]).toBe(2);
    // notes: doc b title only.
    expect(data.weight[at('notes')]).toBe(4);
    expect(data.weight[at('streams')]).toBe(1);
  });

  it('is identical across repeated builds and input orders', () => {
    const docs = [
      doc({ id: 'a', title: 'Kafka streams', content: 'kafka kafka streams useEffect' }),
      doc({ id: 'b', title: 'Notes', content: 'Kafka, Crème brûlée, 東京, C++' }),
      doc({ id: 'c', title: 'Streams', content: 'stream streams streaming', tags: ['kafka'] }),
    ];
    const completions = (documents: typeof docs): string => {
      const text = buildIndex(documents, { fields: { title: 4, content: 1, tags: 2 } })
        .partitions[0]?.index;
      return JSON.stringify(
        (JSON.parse(text ?? '{}') as { data: { completions: unknown } }).data.completions,
      );
    };
    const first = completions(docs);
    expect(completions(docs)).toBe(first);
    expect(completions([...docs].reverse())).toBe(first);
    expect(first.length).toBeGreaterThan(2);
  });

  it('rejects a tampered dictionary when the index is opened', () => {
    const artifacts = publish([doc({ id: 'a', content: 'alpha beta' })]);
    const manifest = parseManifest(JSON.parse(artifacts.manifestText));
    const descriptor = manifest.partitions[0];
    const text = descriptor === undefined ? '' : (artifacts.files.get(descriptor.index.path) ?? '');
    const raw = JSON.parse(text) as { data: { completions: { terms: string[] } } };
    raw.data.completions.terms.reverse();
    expect(() =>
      openIndex({
        manifest,
        partitions: new Map([['default', parseSerializedPartition(JSON.stringify(raw))]]),
        docStore: { getChunk: () => Promise.resolve([]) },
      }),
    ).toThrow(/completion dictionary: terms are not sorted/);
  });

  it('is part of the versioned partition format', () => {
    const artifacts = publish([doc({ id: 'a', content: 'alpha' })]);
    const manifest = parseManifest(JSON.parse(artifacts.manifestText));
    const path = manifest.partitions[0]?.index.path ?? '';
    const raw = JSON.parse(artifacts.files.get(path) ?? '{}') as { version: number };
    expect(raw.version).toBe(2);
    expect(() => parseSerializedPartition(JSON.stringify({ ...raw, version: 1 }))).toThrow(
      /INDEX_FORMAT_UNSUPPORTED/,
    );
  });
});

describe('engine result cache', () => {
  const settings = { filters: ['type' as const, 'tags' as const] };

  it('returns identical responses whether or not the engine result was cached', async () => {
    const requests = [
      { q: 'use' },
      { q: 'use', offset: 1, limit: 1 },
      { q: 'use', filters: { type: ['post'] } },
      { q: 'react' },
      { q: 'use' },
    ];
    const cached = buildAndOpen(corpus, settings);
    for (const request of requests) {
      const fresh = buildAndOpen(corpus, settings);
      const expected = await fresh.search(request);
      expect(await cached.search(request)).toEqual(expected);
      expect(await cached.suggest({ q: request.q })).toEqual(await fresh.suggest({ q: request.q }));
    }
  });

  it('is invalidated when the query text or a matching option changes', async () => {
    const cached = buildAndOpen(corpus, settings);
    const fresh = () => buildAndOpen(corpus, settings);
    const sequence = [
      { q: 'stream' },
      { q: 'stream', prefix: false },
      { q: 'stream', prefix: true },
      { q: 'backpresure', fuzzy: true },
      { q: 'backpresure', fuzzy: false },
      { q: 'react streams' },
      { q: 'react hooks' },
    ];
    for (const request of sequence) {
      expect(await cached.search(request)).toEqual(await fresh().search(request));
    }
  });

  it('never returns results for stale filters', async () => {
    const cached = buildAndOpen(corpus, settings);
    const fresh = () => buildAndOpen(corpus, settings);
    for (const filters of [{}, { type: ['post'] }, { type: ['doc'] }, { tags: ['react'] }, {}]) {
      const request = { q: 'use', filters };
      const response = await cached.search(request);
      expect(response).toEqual(await fresh().search(request));
      for (const result of response.results) {
        if (filters.type !== undefined) expect(filters.type).toContain(result.document.type);
      }
    }
  });

  it("is per index: an index built with other settings never sees another index's cache", async () => {
    const strict = buildAndOpen(corpus, { ...settings, query: { prefix: false } });
    const loose = buildAndOpen(corpus, settings);
    expect((await loose.search({ q: 'strea' })).total).toBe(1);
    expect((await strict.search({ q: 'strea' })).total).toBe(0);
    expect((await loose.search({ q: 'strea' })).total).toBe(1);
  });
});
