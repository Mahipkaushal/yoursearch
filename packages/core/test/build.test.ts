import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildIndex, YourSearchError, type StoredDocument } from '../src/index.ts';
import { ENGINE_VERSION } from '../src/engine/minisearch.ts';
import { doc, publish } from './helpers.ts';

const chunksOf = (built: ReturnType<typeof buildIndex>): StoredDocument[][] =>
  (built.partitions[0]?.docStoreChunks ?? []).map((c) => JSON.parse(c) as StoredDocument[]);

describe('buildIndex: validation', () => {
  it('rejects duplicate ids', () => {
    expect(() => buildIndex([doc({ id: 'a' }), doc({ id: 'a' })])).toThrow(/duplicate document id/);
  });

  it('rejects malformed documents with the offending id', () => {
    expect(() => buildIndex([doc({ id: 'x', publishedAt: '2024-01-01' })])).toThrow(
      /"x".*publishedAt/,
    );
    // JSON.parse creates an own "__proto__" property, as untrusted input would.
    const proto = JSON.parse('{"__proto__":1}') as Record<string, number>;
    expect(() => buildIndex([doc({ id: 'y', metadata: proto })])).toThrow(YourSearchError);
    expect(() => buildIndex([doc({ id: 'z', metadata: { nested: { a: 1 } } as never })])).toThrow(
      /metadata.nested/,
    );
    expect(() =>
      buildIndex([{ ...doc({ id: 'w' }), headings: [{ depth: 7, text: 'h' }] } as never]),
    ).toThrow(/headings/);
  });

  it('rejects invalid settings', () => {
    expect(() => buildIndex([], { fields: { title: 0 } })).toThrow(/fields.title/);
    expect(() => buildIndex([], { fields: { body: 1 } as never })).toThrow(
      /not a searchable field/,
    );
    expect(() => buildIndex([], { filters: ['metadata.__proto__'] })).toThrow(/filter field/);
    expect(() => buildIndex([], { docStore: { chunkTargetBytes: 10 } })).toThrow(
      /chunkTargetBytes/,
    );
    expect(() => buildIndex([], { query: { maxLimit: 0 } })).toThrow(/maxLimit/);
  });

  it('accepts an empty corpus', () => {
    const built = buildIndex([]);
    expect(built.manifest.stats.documentCount).toBe(0);
    expect(built.partitions[0]?.docStoreChunks).toEqual([]);
  });
});

describe('buildIndex: document store', () => {
  const big = (id: string, size: number) => doc({ id, content: 'x'.repeat(size) });

  it('cuts chunks by size in id order, and only a single large document exceeds the target', () => {
    const docs = [big('d', 600), big('a', 600), big('c', 3000), big('b', 600)];
    const built = buildIndex(docs, { docStore: { chunkTargetBytes: 2048 } });
    const chunks = chunksOf(built);
    expect(chunks.map((c) => c.map((d) => d.id))).toEqual([['a', 'b'], ['c'], ['d']]);
    for (const [i, text] of (built.partitions[0]?.docStoreChunks ?? []).entries()) {
      const bytes = Buffer.byteLength(text);
      expect(bytes <= 2048 || chunks[i]?.length === 1).toBe(true);
    }
  });

  it('fails when one document exceeds maxChunkBytes', () => {
    expect(() =>
      buildIndex([big('a', 5000)], {
        docStore: { chunkTargetBytes: 1024, maxChunkBytes: 2048 },
        store: { content: 'full' },
      }),
    ).toThrow(/CHUNK_TOO_LARGE/);
  });

  it("stores an excerpt by default, everything with 'full', and no content with 'none'", () => {
    const d = doc({ id: 'a', content: '😀'.repeat(30) });
    const stored = (content: 'excerpt' | 'full' | 'none') =>
      chunksOf(buildIndex([d], { store: { content, excerptChars: 10 } }))[0]?.[0];
    expect(stored('excerpt')?.content).toBe('😀'.repeat(10));
    expect(stored('full')?.content).toBe('😀'.repeat(30));
    expect(stored('none')?.content).toBeUndefined();
    expect(buildIndex([d], { store: { content: 'none' } }).manifest.fields.stored).not.toContain(
      'content',
    );
  });

  it('publishes only allowlisted metadata and never source locations', () => {
    const d = doc({ id: 'a', metadata: { category: 'guide', secret: 'internal', stars: 3 } });
    const stored = chunksOf(
      buildIndex([d], { store: { metadata: ['category', 'stars'] } }),
    )[0]?.[0];
    expect(stored?.metadata).toEqual({ category: 'guide', stars: 3 });
    expect(stored?.source).toBe('test');
    expect(JSON.stringify(stored)).not.toContain('a.md');
  });

  it('keeps the full ordered heading list with anchors regardless of store.content', () => {
    const headings = [
      { depth: 2, text: 'Usage', anchor: 'usage' },
      { depth: 3, text: 'Usage', anchor: 'usage-1' },
    ] as const;
    const stored = chunksOf(
      buildIndex([doc({ id: 'a', headings })], { store: { content: 'none' } }),
    )[0]?.[0];
    expect(stored?.headings).toEqual(headings);
  });
});

describe('buildIndex: manifest draft', () => {
  it('records engine, analyzer, settings, and stats', () => {
    const built = buildIndex(
      [
        doc({ id: 'a', type: 'post', publishedAt: '2024-05-01T00:00:00.000Z' }),
        doc({ id: 'b', type: 'doc', publishedAt: '2025-01-01T00:00:00.000Z' }),
      ],
      { ranking: { recency: { field: 'publishedAt', halfLifeDays: 365, weight: 0.5 } } },
    );
    const m = built.manifest;
    expect(m.engine).toEqual({
      id: 'minisearch',
      version: ENGINE_VERSION,
      serializationVersion: 2,
    });
    expect(m.stats).toEqual({
      documentCount: 2,
      byType: { doc: 1, post: 1 },
      referenceDate: '2025-01-01T00:00:00.000Z',
    });
    expect(m.partitions).toEqual([
      {
        id: 'default',
        selector: {},
        documentCount: 2,
        docStore: { chunkTargetBytes: 262144, chunkCount: 1 },
      },
    ]);
  });

  it('ENGINE_VERSION matches the installed MiniSearch version', () => {
    // minisearch's "exports" hides package.json, so walk up from the resolved entry point.
    let dir = dirname(createRequire(import.meta.url).resolve('minisearch'));
    let pkg: { name?: string; version?: string } = {};
    for (let i = 0; i < 6 && pkg.name !== 'minisearch'; i++, dir = dirname(dir)) {
      const candidate = join(dir, 'package.json');
      if (existsSync(candidate)) pkg = JSON.parse(readFileSync(candidate, 'utf8')) as typeof pkg;
    }
    expect(pkg.name).toBe('minisearch');
    expect(pkg.version).toBe(ENGINE_VERSION);
  });

  // TD-04 (amended in M5 S2): the dependency is pinned exactly, so every consumer installs the
  // version that manifests record as `engine.version`.
  it('ENGINE_VERSION equals the exact MiniSearch version pinned in package.json', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(manifest.dependencies.minisearch).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.dependencies.minisearch).toBe(ENGINE_VERSION);
  });

  it('produces a manifest that parseManifest accepts', () => {
    expect(() =>
      publish([doc({ id: 'a' })], { filters: ['type', 'tags', 'metadata.category'] }),
    ).not.toThrow();
  });
});
