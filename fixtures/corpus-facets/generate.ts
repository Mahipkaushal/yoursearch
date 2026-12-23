import type { SearchDocument } from '@yoursearch/core';

import { createRandom } from '../lib/random.ts';

/**
 * Deterministic corpus for the filter/facet oracle tests (ARCHITECTURE section 7.2).
 * Each document records the query words it contains, so a brute-force oracle can
 * compute exact match sets without reimplementing the analyzer or the engine.
 */
export interface FacetDocument extends SearchDocument {
  readonly words: ReadonlySet<string>;
}

export const QUERY_WORDS = ['config', 'deploy', 'cache', 'alpha', 'omega'] as const;
export type QueryWord = (typeof QUERY_WORDS)[number];

const TYPES = ['doc', 'doc', 'doc', 'post', 'post', 'project', 'page'];
const SOURCES = ['docs', 'blog', 'projects'];
// Mixed spellings of the same tag test case-insensitive grouping with a stable display value.
const TAGS = [
  'React',
  'react',
  'node',
  'Node',
  'typescript',
  'testing',
  'css',
  'rust',
  'golang',
  'python',
  'devops',
  'security',
];
const CATEGORIES = ['guide', 'reference', 'tutorial'];
// Filler vocabulary chosen to avoid prefix or fuzzy collisions with the query words.
const FILLER = [
  'lorem',
  'ipsum',
  'dolor',
  'sit',
  'amet',
  'tempor',
  'magna',
  'veniam',
  'nostrud',
  'ullamco',
  'laboris',
  'nisi',
  'aliquip',
  'commodo',
  'irure',
  'velit',
];

export function generateFacetCorpus(count = 320, seed = 0x5eed): FacetDocument[] {
  const random = createRandom(seed);
  const docs: FacetDocument[] = [];
  for (let i = 0; i < count; i++) {
    const words = new Set<QueryWord>();
    if (random.chance(0.85)) words.add('config');
    if (random.chance(0.4)) words.add('deploy');
    if (random.chance(0.25)) words.add('cache');
    // alpha and omega never co-occur, which forces AND -> OR relaxation.
    if (i % 7 === 0) words.add('alpha');
    if (i % 7 === 3) words.add('omega');
    const filler = Array.from({ length: 6 + random.int(10) }, () => random.pick(FILLER));
    const content = [...filler, ...words].join(' ');
    const id = `f-${String(i).padStart(4, '0')}`;
    const language = random.chance(0.1) ? undefined : random.chance(0.8) ? 'en' : 'de';
    docs.push({
      id,
      type: random.pick(TYPES),
      title: `Entry ${i}`,
      content,
      url: `/f/${i}`,
      tags: dedupeCaseInsensitive(random.sample(TAGS, 1 + random.int(4))),
      headings: [],
      authors: [],
      ...(language === undefined ? {} : { language }),
      source: {
        sourceId: random.pick(SOURCES),
        adapter: 'test',
        format: 'markdown',
        location: `${id}.md`,
        contentHash: id,
      },
      metadata: { category: random.pick(CATEGORIES) },
      words,
    });
  }
  return docs;
}

function dedupeCaseInsensitive(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const key = v.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Strip the oracle-only `words` field. */
export function toSearchDocument(doc: FacetDocument): SearchDocument {
  const { words: _words, ...rest } = doc;
  return rest;
}
