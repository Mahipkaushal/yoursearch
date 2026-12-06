import type { SearchDocument, SearchRequest } from '@yoursearch/core';

import { createRandom } from '../../fixtures/lib/random.ts';
import type { Vocabulary } from './synthetic.ts';

/** Query categories reported separately (SECURITY_AND_PERFORMANCE section 5.3). */
export type QueryCategory =
  | 'common-single'
  | 'rare-single'
  | 'multi-term'
  | 'type-ahead'
  | 'typo'
  | 'code-identifier'
  | 'filter-heavy'
  | 'broad-facets'
  | 'broad-no-facets'
  | 'zero-result';

export interface BenchQuery {
  readonly category: QueryCategory;
  readonly request: SearchRequest;
}

const PER_CATEGORY = 40;

export function buildQueries(
  documents: readonly SearchDocument[],
  vocabulary: Vocabulary,
  seed = 0x9e3779b9,
): BenchQuery[] {
  const random = createRandom(seed);
  const queries: BenchQuery[] = [];
  const add = (category: QueryCategory, request: SearchRequest): void => {
    queries.push({ category, request });
  };
  const words = vocabulary.words;
  const tags = vocabulary.tags;
  const contentWords = (doc: SearchDocument): string[] =>
    doc.content.split(/[^a-z]+/).filter((w) => w.length > 3);

  for (let i = 0; i < PER_CATEGORY; i++) {
    add('common-single', { q: words[i % 50] ?? 'x' });
    add('rare-single', { q: words[5_000 + random.int(10_000)] ?? 'x' });
    const doc = random.pick(documents);
    const inDoc = contentWords(doc);
    add('multi-term', { q: random.sample(inDoc, 2).join(' ') });
    add('code-identifier', { q: vocabulary.identifiers[random.int(300)] ?? 'x' });
    const target = random.pick(inDoc.length > 0 ? inDoc : ['missing']);
    const position = 1 + random.int(Math.max(1, target.length - 2));
    add('typo', { q: `${target.slice(0, position)}${target.slice(position + 1)}`, prefix: false });
    add('filter-heavy', {
      q: words[random.int(200)] ?? 'x',
      filters: { type: [random.pick(['doc', 'post'])], tags: random.sample(tags, 2) },
    });
    // AND finds nothing for an unknown second term, so the query relaxes to OR over a
    // very common word: the linear worst case of ARCHITECTURE section 7.2.
    add('broad-facets', { q: `${words[i % 5] ?? 'x'} zzqqxx${i}` });
    add('broad-no-facets', { q: `${words[i % 5] ?? 'x'} zzqqxx${i}`, facets: false });
    add('zero-result', { q: `zzqq${i} xxyy${i}` });
  }
  // Type-ahead: every prefix of 10 mid-frequency words, as a user types them.
  for (let i = 0; i < 10; i++) {
    const word = words[200 + random.int(2_000)] ?? 'x';
    for (let length = 2; length <= word.length; length++)
      add('type-ahead', { q: word.slice(0, length) });
  }
  return queries;
}
