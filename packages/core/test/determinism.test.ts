import { describe, expect, it } from 'vitest';

import { generateFacetCorpus, toSearchDocument } from '../../../fixtures/corpus-facets/generate.ts';
import { documents } from '../../../fixtures/corpus-dev/documents.ts';
import { DEV_CORPUS_SETTINGS } from '../../../fixtures/corpus-dev/settings.ts';
import { createRandom } from '../../../fixtures/lib/random.ts';
import type { SearchDocument } from '../src/index.ts';
import { buildAndOpen, publish, sha256, type Artifacts } from './helpers.ts';

const fingerprintOf = (a: Artifacts) => ({
  buildId: (JSON.parse(a.manifestText) as { buildId: string }).buildId,
  files: [...a.files].map(([path, text]) => [path, sha256(text)]).sort(),
});

function shuffled<T>(items: readonly T[], seed: number): T[] {
  const random = createRandom(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = random.int(i + 1);
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** Same data, different property insertion order (as different adapters might produce). */
function reordered(doc: SearchDocument): SearchDocument {
  return Object.fromEntries(Object.entries(doc).reverse()) as unknown as SearchDocument;
}

describe('determinism', () => {
  const baseline = publish(documents, DEV_CORPUS_SETTINGS);

  it('repeated builds produce byte-identical artifacts', () => {
    const again = publish(documents, DEV_CORPUS_SETTINGS);
    expect(again.manifestText).toBe(baseline.manifestText);
    expect([...again.files]).toEqual([...baseline.files]);
  });

  it.each([1, 2, 3])('input order does not matter (shuffle seed %i)', (seed) => {
    expect(publish(shuffled(documents, seed), DEV_CORPUS_SETTINGS).manifestText).toBe(
      baseline.manifestText,
    );
  });

  it('property insertion order does not matter', () => {
    expect(publish(documents.map(reordered), DEV_CORPUS_SETTINGS).manifestText).toBe(
      baseline.manifestText,
    );
  });

  it('settings key order does not matter', () => {
    const settings = Object.fromEntries(
      Object.entries({ ...DEV_CORPUS_SETTINGS, fields: { code: 0.5, title: 4 } }).reverse(),
    );
    const a = publish(documents, settings);
    const b = publish(documents, {
      fields: { title: 4, code: 0.5 },
      filters: DEV_CORPUS_SETTINGS.filters ?? [],
    });
    expect(a.manifestText).toBe(b.manifestText);
  });

  it('NFC and NFD input give identical search results (storage normalization is the pipeline’s job, M2)', async () => {
    const accented = [
      { id: 'a', title: 'Café menu', content: 'Crème brûlée and naïve résumé.' },
      { id: 'b', title: 'Cafe notes', content: 'Plain text.' },
    ];
    const make = (form: 'NFC' | 'NFD') =>
      accented.map((d) => ({
        type: 'doc',
        url: `/${d.id}`,
        tags: [],
        headings: [],
        authors: [],
        source: {
          sourceId: 's',
          adapter: 't',
          format: 'text' as const,
          location: d.id,
          contentHash: d.id,
        },
        id: d.id,
        title: d.title.normalize(form),
        content: d.content.normalize(form),
      }));
    const nfc = buildAndOpen(make('NFC'));
    const nfd = buildAndOpen(make('NFD'));
    for (const q of ['café', 'cafe', 'creme brulee', 'résumé']) {
      const [x, y] = await Promise.all([nfc.search({ q }), nfd.search({ q })]);
      expect(y.results.map((r) => [r.id, r.score])).toEqual(x.results.map((r) => [r.id, r.score]));
    }
  });

  // Cross-platform check: CI on Linux, macOS, and Windows must reproduce these hashes.
  it('dev corpus artifacts match the committed hashes', () => {
    expect(fingerprintOf(baseline)).toMatchSnapshot();
  });

  it('facet corpus artifacts match the committed hashes', () => {
    const facets = publish(generateFacetCorpus().map(toSearchDocument), {
      filters: ['type', 'tags', 'source', 'language', 'metadata.category'],
      store: { metadata: ['category'] },
    });
    expect(fingerprintOf(facets)).toMatchSnapshot();
  });
});
