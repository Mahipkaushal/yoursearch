import { describe, expect, it } from 'vitest';

import {
  assembleManifest,
  buildIndex,
  parseManifest,
  serializeManifest,
  YourSearchError,
} from '../src/index.ts';
import { doc, publish } from './helpers.ts';

const valid = (): Record<string, unknown> =>
  JSON.parse(
    publish([doc({ id: 'a' }), doc({ id: 'b' })], { filters: ['type'] }).manifestText,
  ) as Record<string, unknown>;

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof YourSearchError ? error.code : 'OTHER';
  }
  return undefined;
};

describe('parseManifest', () => {
  it('accepts a valid manifest and returns a detached copy', () => {
    const input = valid();
    const parsed = parseManifest(input);
    expect(parsed).toEqual(input);
    expect(parsed).not.toBe(input);
  });

  const mutations: ReadonlyArray<[string, (m: Record<string, any>) => void]> = [
    ['wrong format', (m) => (m.format = 'other')],
    ['unsupported formatVersion', (m) => (m.formatVersion = 2)],
    ['bad buildId', (m) => (m.buildId = 'xyz')],
    ['unsupported engine serialization', (m) => (m.engine.serializationVersion = 3)],
    ['incomplete query settings', (m) => delete m.query.maxLimit],
    ['out-of-range query settings', (m) => (m.query.maxLimit = 0)],
    ['unknown extra settings key', (m) => (m.ranking.extra = 1)],
    ['non-canonical field weights', (m) => (m.fields.searchable.title = -1)],
    ['unknown stored field', (m) => m.fields.stored.push('secret')],
    ['invalid filter field', (m) => m.filters.push('metadata.__proto__')],
    ['path traversal in file ref', (m) => (m.partitions[0].index.path = '../etc/passwd')],
    ['slash in file ref', (m) => (m.partitions[0].index.path = 'a/b.json')],
    ['bad file hash', (m) => (m.partitions[0].index.sha256 = 'ABC')],
    ['empty partitions', (m) => (m.partitions = [])],
    ['inconsistent document count', (m) => (m.stats.documentCount = 99)],
    ['missing stats', (m) => delete m.stats],
    ['missing generator', (m) => delete m.generator],
  ];

  it.each(mutations)('rejects: %s', (_name, mutate) => {
    const m = valid();
    mutate(m as Record<string, any>);
    expect(codeOf(() => parseManifest(m))).toBe('INDEX_FORMAT_UNSUPPORTED');
  });

  it('rejects analyzer mismatches with ANALYZER_MISMATCH', () => {
    const versioned = valid() as Record<string, any>;
    versioned.analyzer.version = 99;
    expect(codeOf(() => parseManifest(versioned))).toBe('ANALYZER_MISMATCH');
    const tampered = valid() as Record<string, any>;
    tampered.analyzer.options.minTokenLength = 3; // fingerprint no longer matches
    expect(codeOf(() => parseManifest(tampered))).toBe('ANALYZER_MISMATCH');
  });

  // Forward-compatibility rule (TECHNICAL_DECISIONS TD-28, M3-D1b): readers ignore unknown
  // keys in file references and at the manifest top level, so a later optional field does
  // not break existing runtimes. Settings sections stay exact (see 'unknown extra settings
  // key' above). This pins existing behaviour; parseManifest is unchanged.
  it('accepts and keeps unknown keys in file references and at the top level', () => {
    const m = valid() as Record<string, any>;
    m.futureTopLevel = { note: 'added by a newer build' };
    m.partitions[0].index.futureField = 123;
    m.partitions[0].docStore.chunks[0].futureField = 'x';
    const parsed = parseManifest(m) as unknown as Record<string, any>;
    expect(parsed.futureTopLevel).toEqual({ note: 'added by a newer build' });
    expect(parsed.partitions[0].index.futureField).toBe(123);
    expect(parsed.partitions[0].docStore.chunks[0].futureField).toBe('x');
    // The known fields are still validated next to unknown ones.
    m.partitions[0].index.sha256 = 'not-a-hash';
    expect(codeOf(() => parseManifest(m))).toBe('INDEX_FORMAT_UNSUPPORTED');
  });
});

describe('serializeManifest and assembleManifest', () => {
  it('serializes canonically (key order independent of construction)', () => {
    const m = parseManifest(valid());
    const reordered = Object.fromEntries(Object.entries(m).reverse()) as typeof m;
    expect(serializeManifest(reordered)).toBe(serializeManifest(m));
    expect(serializeManifest(m)).not.toMatch(/\s/);
  });

  it('requires file references for every partition and chunk', () => {
    const built = buildIndex([doc({ id: 'a' })]);
    const generator = { name: 'yoursearch', version: '1', adapters: [] } as const;
    expect(() => assembleManifest(built.manifest, generator, new Map())).toThrow(/no files/);
    const index = { path: 'i.json', bytes: 1, sha256: '0'.repeat(64) };
    expect(() =>
      assembleManifest(built.manifest, generator, new Map([['default', { index, chunks: [] }]])),
    ).toThrow(/chunk count/);
  });

  it('sorts generator adapters for a deterministic manifest', () => {
    const built = buildIndex([]);
    const m = assembleManifest(
      built.manifest,
      {
        name: 'yoursearch',
        version: '1',
        adapters: [
          { name: 'mdx', version: '1' },
          { name: 'json', version: '1' },
        ],
      },
      new Map([
        ['default', { index: { path: 'i.json', bytes: 1, sha256: '0'.repeat(64) }, chunks: [] }],
      ]),
    );
    expect(m.generator.adapters.map((a) => a.name)).toEqual(['json', 'mdx']);
  });
});
