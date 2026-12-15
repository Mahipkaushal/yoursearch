import type { SearchDocument } from '@yoursearch/core';

import { createRandom, type Random } from '../../fixtures/lib/random.ts';

/**
 * Seeded synthetic corpus (SECURITY_AND_PERFORMANCE section 5.2). Uses only integer
 * arithmetic, multiplication, and division, so the generated corpus is identical on
 * every platform and JS engine. Sizes are measurement points, not capacities.
 */
export const GENERATOR_VERSION = 1;

const SYLLABLES = [
  'ka',
  'lo',
  'mi',
  'ne',
  'ru',
  'sa',
  'ti',
  'vo',
  'zen',
  'dar',
  'pel',
  'quo',
  'ber',
  'fin',
  'gal',
  'hor',
  'jun',
  'lex',
  'mor',
  'nix',
  'pra',
  'sil',
  'tor',
  'ulm',
  'vex',
  'wid',
  'yar',
  'bri',
  'clo',
  'dra',
];
const TYPES = ['doc', 'doc', 'doc', 'post', 'post', 'project', 'page'];
const SOURCES = ['docs', 'blog', 'projects', 'notes'];

export interface Vocabulary {
  /** Words by frequency rank (index 0 = most frequent). */
  readonly words: readonly string[];
  /** Code identifiers (camelCase, snake_case, dotted) by rank. */
  readonly identifiers: readonly string[];
  readonly tags: readonly string[];
}

/** Zipf(s = 1) sampler over `size` ranks: weight 1/rank, cumulative, binary search. */
function zipf(size: number): (random: Random) => number {
  const cumulative: number[] = [];
  let total = 0;
  for (let rank = 1; rank <= size; rank++) {
    total += 1 / rank;
    cumulative.push(total);
  }
  return (random) => {
    const target = random.next() * total;
    let lo = 0;
    let hi = cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((cumulative[mid] ?? 0) < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

export function createVocabulary(seed: number, size = 20_000): Vocabulary {
  const random = createRandom(seed);
  const seen = new Set<string>();
  const words: string[] = [];
  while (words.length < size) {
    const word = Array.from({ length: 2 + random.int(3) }, () => random.pick(SYLLABLES)).join('');
    if (!seen.has(word)) {
      seen.add(word);
      words.push(word);
    }
  }
  const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);
  const identifiers: string[] = [];
  for (let i = 0; i < 2_000; i++) {
    const a = words[random.int(2_000)] ?? 'x';
    const b = words[random.int(2_000)] ?? 'y';
    const style = random.int(4);
    identifiers.push(
      style === 0
        ? `${a}${cap(b)}`
        : style === 1
          ? `${a}_${b}`
          : style === 2
            ? `${a}.${b}`
            : `${cap(a)}${cap(b)}`,
    );
  }
  return { words, identifiers, tags: words.slice(100, 160) };
}

export function generateCorpus(
  count: number,
  seed = 0xbe7c4,
): { documents: SearchDocument[]; vocabulary: Vocabulary } {
  const vocabulary = createVocabulary(seed);
  const random = createRandom(seed + count);
  const wordRank = zipf(vocabulary.words.length);
  const identifierRank = zipf(vocabulary.identifiers.length);
  const word = (): string => vocabulary.words[wordRank(random)] ?? 'x';
  const sentence = (length: number): string =>
    Array.from({ length }, () =>
      random.chance(0.08) ? (vocabulary.identifiers[identifierRank(random)] ?? 'id') : word(),
    ).join(' ');
  const documents: SearchDocument[] = [];
  for (let i = 0; i < count; i++) {
    // Skewed length distribution from a product of uniforms: mean about 330 words, long tail.
    const length = 30 + Math.floor(random.next() * random.next() * 1_200);
    const sentences: string[] = [];
    for (let remaining = length; remaining > 0; remaining -= 12)
      sentences.push(`${sentence(Math.min(12, remaining))}.`);
    const id = `${random.pick(SOURCES)}:${String(i).padStart(6, '0')}`;
    const headingCount = random.int(8);
    const year = 2019 + random.int(7);
    const month = String(1 + random.int(12)).padStart(2, '0');
    documents.push({
      id,
      type: random.pick(TYPES),
      title: sentence(3 + random.int(6)),
      description: sentence(12),
      content: sentences.join(' '),
      ...(random.chance(0.4) ? { code: sentence(10) } : {}),
      url: `/${id.replace(':', '/')}`,
      tags: random.sample(vocabulary.tags, 1 + random.int(4)),
      headings: Array.from({ length: headingCount }, (_, h) => ({
        depth: 2 as const,
        text: sentence(2 + random.int(4)),
        anchor: `h-${h}`,
      })),
      authors: [{ name: `Author ${random.int(20)}` }],
      publishedAt: `${year}-${month}-01T00:00:00.000Z`,
      language: 'en',
      source: {
        sourceId: id.split(':')[0] ?? 'docs',
        adapter: 'synthetic',
        format: 'markdown',
        location: `${id}.md`,
        contentHash: id,
      },
    });
  }
  return { documents, vocabulary };
}
