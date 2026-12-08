import { describe, expect, it } from 'vitest';

import { createAnalyzer, YourSearchError } from '../src/index.ts';

const analyzer = createAnalyzer();
const terms = (text: string): string[] => analyzer.indexTerms(text);

// Developer-tokenization matrix (TECHNICAL_DECISIONS TD-07). Expected sets are exact.
const MATRIX: ReadonlyArray<[category: string, input: string, expected: string[]]> = [
  ['camelCase', 'useEffect', ['useeffect', 'use', 'effect']],
  ['PascalCase + acronym', 'XMLHttpRequest', ['xmlhttprequest', 'xml', 'http', 'request']],
  ['acronym boundary', 'HTTPServer', ['httpserver', 'http', 'server']],
  ['acronym + digits', 'getHTTP2Client', ['gethttp2client', 'get', 'http2', 'client']],
  ['digits stay attached', 'utf8Decoder es2022', ['utf8decoder', 'utf8', 'decoder', 'es2022']],
  ['snake_case', 'snake_case_name', ['snake_case_name', 'snake', 'case', 'name']],
  ['SCREAMING_CASE', 'MAX_RETRY_COUNT', ['max_retry_count', 'max', 'retry', 'count']],
  ['dunder', '__init__', ['__init__', 'init']],
  ['kebab / package', 'react-dom', ['react-dom', 'react', 'dom']],
  ['scoped package', '@tanstack/react-query', ['tanstack', 'react-query', 'react', 'query']],
  ['dotted package', 'lodash.debounce', ['lodash.debounce', 'lodash', 'debounce']],
  ['member chain', 'Array.prototype.map()', ['array.prototype.map', 'array', 'prototype', 'map']],
  [
    'file path',
    'src/utils/parse-args.ts',
    ['src', 'utils', 'parse-args.ts', 'parse', 'args', 'ts'],
  ],
  ['config file name', 'vite.config.ts', ['vite.config.ts', 'vite', 'config', 'ts']],
  ['dotfile', '.eslintrc.json', ['eslintrc.json', 'eslintrc', 'json']],
  ['Node built-in', 'node:fs', ['node:fs', 'node', 'fs']],
  ['preserved short tokens', 'C++ C# F# .NET', ['c++', 'c#', 'f#', '.net']],
  ['preserved inside prose', 'Learn C++, then .NET.', ['learn', 'c++', 'then', '.net']],
  ['scope operator', 'std::vector', ['std', 'vector']],
  ['CLI flags', '--save-dev', ['save-dev', 'save', 'dev']],
  ['sigils', '$ref @media #include', ['ref', 'media', 'include']],
  ['versions', '1.2.3', ['1.2.3', '1', '2', '3']],
  ['apostrophe', "don't", ["don't", 'don']],
  ['diacritics', 'Crème brûlée naïve', ['creme', 'brulee', 'naive']],
  ['compatibility forms', 'ＡＢＣ ﬁle', ['abc', 'file']],
  ['special casing', 'İstanbul', ['istanbul']],
  ['no language folding', 'straße', ['straße']],
  ['emoji and symbols', '🚀 launch → done', ['launch', 'done']],
  ['single letters dropped', 'a b x y', []],
  ['CJK (known limitation, Q7)', '東京タワー', ['東京タワー']],
];

describe('analyzer: developer tokenization matrix', () => {
  it.each(MATRIX)('%s: %s', (_category, input, expected) => {
    expect(terms(input)).toEqual(expected);
  });

  it('drops terms longer than maxTokenLength but keeps short parts', () => {
    const hex = 'a3f9c2'.repeat(14); // 84 characters
    expect(terms(hex)).toEqual([]);
    expect(terms(`${'x'.repeat(70)}-short`)).toEqual(['short']);
  });

  it('keeps combining marks of non-Latin scripts (Devanagari)', () => {
    expect(terms('हिन्दी')).toEqual(['हिन्दी']);
  });

  it('never joins tokens across newlines', () => {
    expect(terms('Install\nUsage')).toEqual(['install', 'usage']);
  });
});

describe('analyzer: query terms', () => {
  it('emits primary terms only (no index-time expansion)', () => {
    expect(analyzer.queryTerms('useEffect @tanstack/react-query')).toEqual([
      'useeffect',
      'tanstack',
      'react-query',
    ]);
  });

  it('treats quotes as separators: no phrase search (Q6)', () => {
    expect(analyzer.queryTerms('"react hooks"')).toEqual(['react', 'hooks']);
  });

  it('normalizes queries exactly like documents', () => {
    expect(analyzer.queryTerms('NAÏVE ＡＢＣ')).toEqual(['naive', 'abc']);
  });
});

describe('analyzer: offsets', () => {
  it('reports UTF-16 spans of tokens and parts in the original text', () => {
    const text = 'Call useEffect now';
    const token = analyzer.tokenize(text).find((t) => t.compound === 'useeffect');
    expect(token).toBeDefined();
    expect(text.slice(token?.start, token?.end)).toBe('useEffect');
    expect(token?.parts.map((p) => text.slice(p.start, p.end))).toEqual(['use', 'Effect']);
  });

  it('keeps offsets correct after astral characters', () => {
    const text = '𝒳 useState';
    const token = analyzer.tokenize(text).find((t) => t.compound === 'usestate');
    expect(text.slice(token?.start, token?.end)).toBe('useState');
  });
});

describe('analyzer: options', () => {
  it('can disable compound splitting and diacritic folding', () => {
    const plain = createAnalyzer({ splitCompounds: false, foldDiacritics: false });
    expect(plain.indexTerms('useEffect crème')).toEqual(['useeffect', 'crème']);
  });

  it('canonicalizes options, so equivalent configurations share a fingerprint', () => {
    const a = createAnalyzer({ preserve: ['C++', '.NET'] });
    const b = createAnalyzer({ preserve: ['.net', 'c++', 'c++'] });
    expect(a.options.preserve).toEqual(['.net', 'c++']);
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toBe(createAnalyzer().fingerprint);
  });

  it('rejects invalid options', () => {
    expect(() => createAnalyzer({ minTokenLength: 0 })).toThrow(YourSearchError);
    expect(() => createAnalyzer({ maxTokenLength: 1, minTokenLength: 2 })).toThrow(
      /maxTokenLength/,
    );
    expect(() => createAnalyzer({ preserve: ['has space'] })).toThrow(/preserve/);
    expect(() => createAnalyzer({ preserve: ['+++'] })).toThrow(/letter or digit/);
  });

  it('has a stable default fingerprint (changing it requires an analyzer version bump)', () => {
    expect(createAnalyzer().fingerprint).toMatchInlineSnapshot(`"f06281e28994c737"`);
  });
});
