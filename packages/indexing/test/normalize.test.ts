import type { DocumentDraft } from '@yoursearch/core';
import { DEFAULT_LIMITS } from '@yoursearch/config';
import { describe, expect, it } from 'vitest';

import { normalizeDraft, parseDate, type NormalizeContext } from '../src/pipeline/normalize.ts';
import { normalizeBlock, normalizeLine, truncateAtWord } from '../src/pipeline/text.ts';
import { canonicalUrl, checkUrl } from '../src/pipeline/url.ts';

function run(draft: Partial<DocumentDraft>, limits = DEFAULT_LIMITS) {
  const warnings: string[] = [];
  const ctx: NormalizeContext = {
    sourceId: 'docs',
    adapter: 'markdown',
    sourceType: 'doc',
    limits,
    allowHttp: false,
    warn: (code) => warnings.push(code),
  };
  const result = normalizeDraft(
    {
      title: 'Title',
      content: 'Body',
      url: '/docs/a',
      source: { location: 'docs/a.md', format: 'markdown' },
      ...draft,
    },
    ctx,
  );
  return { result, warnings };
}

describe('text normalization (CONTENT_MODEL 4.3)', () => {
  it('normalizes line endings, NFC, controls, zero-width and bidi characters, and whitespace', () => {
    expect(normalizeBlock('a\r\nb\rc\u0000\u200B\u202E d\n\n\n  e  ')).toBe('a\nb\nc d\ne');
    expect(normalizeLine('cafe\u0301 \t x\ny')).toBe('caf\u00e9 x y');
  });

  it('truncates at a word boundary without splitting surrogate pairs', () => {
    expect(truncateAtWord('alpha beta gamma', 12)).toEqual({ text: 'alpha beta', truncated: true });
    expect(truncateAtWord('😀😀😀', 2)).toEqual({ text: '😀😀', truncated: true });
    expect(truncateAtWord('short', 10)).toEqual({ text: 'short', truncated: false });
  });
});

describe('dates (CONTENT_MODEL 4.4)', () => {
  it.each([
    ['2026-03-14', '2026-03-14T00:00:00.000Z'],
    ['2026-03-14T10:00:00Z', '2026-03-14T10:00:00.000Z'],
    ['2026-03-14T10:00:00+02:00', '2026-03-14T08:00:00.000Z'],
    ['2026-03-14 10:00', '2026-03-14T10:00:00.000Z'],
    ['2026-03-14T10:00:00.123456-0130', '2026-03-14T11:30:00.123Z'],
  ])('%s -> %s (offset-free times are UTC, never local)', (input, expected) => {
    expect(parseDate(input)).toBe(expected);
  });

  it.each(['2026-02-30', '2026-13-01', 'yesterday', '2026-03-14T25:00:00Z', '14/03/2026'])(
    'rejects %s',
    (input) => {
      expect(parseDate(input)).toBeUndefined();
    },
  );

  it('accepts Date objects', () => {
    expect(parseDate(new Date(Date.UTC(2026, 0, 2)))).toBe('2026-01-02T00:00:00.000Z');
  });
});

describe('urls (CONTENT_MODEL 4.2, 4.9)', () => {
  it.each([
    ['/docs/intro#part', '/docs/intro'],
    ['https://Example.dev/a?b=1#c', 'https://example.dev/a?b=1'],
  ])('accepts %s', (input, expected) => {
    expect(checkUrl(input, false)).toEqual({ ok: true, url: expected });
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    'vbscript:x',
    '//evil.dev/x',
    '/\\evil.dev',
    'https://user:pw@example.dev',
    'http://example.dev',
    'relative/path',
    '/has space',
  ])('rejects %s', (input) => {
    expect(checkUrl(input, false).ok).toBe(false);
  });

  it('allows http only with allowHttp', () => {
    expect(checkUrl('http://example.dev/a', true)).toEqual({
      ok: true,
      url: 'http://example.dev/a',
    });
  });

  it('canonicalizes for duplicate detection', () => {
    expect(canonicalUrl('https://EXAMPLE.dev:443/a/?utm_source=x&b=2&a=1#f', undefined)).toBe(
      'https://example.dev/a?a=1&b=2',
    );
    expect(canonicalUrl('/docs/a/', 'https://example.dev/base')).toBe('https://example.dev/docs/a');
    expect(canonicalUrl('https://example.dev/docs/a', 'https://example.dev')).toBe(
      canonicalUrl('/docs/a', 'https://example.dev'),
    );
  });
});

describe('document lifecycle (CONTENT_MODEL 4)', () => {
  it('derives the id from the location and fills defaults', () => {
    const { result } = run({});
    expect(result.ok && result.document).toMatchObject({
      id: 'docs:docs/a',
      type: 'doc',
      tags: [],
      headings: [],
      authors: [],
      source: { sourceId: 'docs', adapter: 'markdown', location: 'docs/a.md' },
    });
    expect(result.ok && result.document.source.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('deduplicates tags case-insensitively, keeping the first spelling and order', () => {
    const { result } = run({ tags: [' React ', 'react', 'Hooks', '', 'REACT'] });
    expect(result.ok && result.document.tags).toEqual(['React', 'Hooks']);
  });

  it('keeps the first of duplicate explicit anchors and applies heading limits once', () => {
    const { result, warnings } = run({
      headings: [
        { depth: 2, text: 'Usage', anchor: 'usage' },
        { depth: 2, text: 'Usage again', anchor: '#usage' },
        { depth: 9, text: 'Bad depth' },
        { depth: 3, text: '   ' },
        ...Array.from({ length: 600 }, (_, i) => ({ depth: 3, text: `H${i}` })),
      ],
    });
    const headings = result.ok ? result.document.headings : [];
    expect(headings[0]).toEqual({ depth: 2, text: 'Usage', anchor: 'usage' });
    expect(headings[1]).toEqual({ depth: 2, text: 'Usage again' });
    expect(headings).toHaveLength(500);
    expect(warnings).toEqual(
      expect.arrayContaining(['ANCHOR_DUPLICATE', 'HEADING_DROPPED', 'HEADINGS_DROPPED']),
    );
  });

  it('truncates long text fields with warnings and records the truncation', () => {
    const { result, warnings } = run(
      { title: `${'word '.repeat(200)}end`, content: 'alpha '.repeat(100) },
      { ...DEFAULT_LIMITS, contentChars: 50 },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Array.from(result.document.title).length).toBeLessThanOrEqual(512);
    expect(result.document.content.length).toBeLessThanOrEqual(50);
    expect(result.truncation).toMatchObject({
      truncated: true,
      contentChars: { original: 599, indexed: 47 },
    });
    expect(warnings.filter((w) => w === 'FIELD_TRUNCATED')).toHaveLength(2);
  });

  it('cleans metadata: safe keys, primitives only, null prototype', () => {
    const { result, warnings } = run({
      metadata: {
        category: 'tools',
        stars: 42,
        flags: [true, 'x'],
        nested: { a: 1 },
        '1bad': 'x',
        constructor: 'x',
        nan: Number.NaN,
      },
    });
    expect(result.ok && result.document.metadata).toEqual({
      category: 'tools',
      stars: 42,
      flags: [true, 'x'],
    });
    expect(result.ok && Object.getPrototypeOf(result.document.metadata)).toBeNull();
    expect(warnings).toEqual(
      expect.arrayContaining(['METADATA_VALUE_INVALID', 'METADATA_KEY_INVALID']),
    );
  });

  it('drops invalid dates, languages, and author urls with warnings', () => {
    const { result, warnings } = run({
      publishedAt: 'not a date',
      language: 'english please',
      authors: ['Ada', { name: 'Lin', url: 'javascript:x' }, { name: '  ' }],
    });
    expect(result.ok && result.document).toMatchObject({
      authors: [{ name: 'Ada' }, { name: 'Lin' }],
    });
    expect(result.ok && result.document.publishedAt).toBeUndefined();
    expect([...warnings].sort()).toEqual([
      'AUTHOR_URL_INVALID',
      'DATE_INVALID',
      'LANGUAGE_INVALID',
    ]);
  });

  it.each([
    [{ title: '  ' }, 'TITLE_MISSING', 'INVALID'],
    [{ title: undefined }, 'TITLE_MISSING', 'INVALID'],
    [{ url: 'javascript:alert(1)' }, 'URL_INVALID', 'INVALID'],
    [{ url: undefined }, 'URL_MISSING', 'INVALID'],
    [{ id: 'x'.repeat(300) }, 'ID_TOO_LONG', 'LIMIT_EXCEEDED'],
    [{ id: 'bad\u0007id' }, 'ID_INVALID', 'INVALID'],
    [{ type: 't'.repeat(65) }, 'TYPE_TOO_LONG', 'LIMIT_EXCEEDED'],
    [{ title: { x: 1 } }, 'TITLE_INVALID', 'INVALID'],
    [{ tags: 'a,b' }, 'TAGS_INVALID', 'INVALID'],
    [
      { source: { location: '/abs/path.md', format: 'markdown' } },
      'SOURCE_LOCATION_INVALID',
      'INVALID',
    ],
    [
      { source: { location: 'C:\\x.md', format: 'markdown' } },
      'SOURCE_LOCATION_INVALID',
      'INVALID',
    ],
    [{ source: { location: 'a.md', format: 'exe' } }, 'SOURCE_FORMAT_INVALID', 'INVALID'],
  ])('rejects %j as %s', (draft, code, reason) => {
    const { result } = run(draft as Partial<DocumentDraft>);
    expect(result).toMatchObject({ ok: false, code, reason });
  });
});
