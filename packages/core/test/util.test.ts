import { describe, expect, it } from 'vitest';

import { canonicalJson } from '../src/util/canonical-json.ts';
import { fingerprint } from '../src/util/fingerprint.ts';
import {
  codePointLength,
  compareCodePoints,
  truncateCodePoints,
  utf8ByteLength,
} from '../src/util/text.ts';

describe('compareCodePoints', () => {
  it('orders astral code points after the upper BMP (unlike UTF-16 comparison)', () => {
    const bmpHigh = String.fromCodePoint(0xff21);
    const astral = String.fromCodePoint(0x1f600); // surrogate pair D83D DE00
    expect(bmpHigh < astral).toBe(false); // UTF-16 order puts the surrogate first
    expect(compareCodePoints(bmpHigh, astral)).toBeLessThan(0);
    expect(['b', 'a', 'ab', 'B'].sort(compareCodePoints)).toEqual(['B', 'a', 'ab', 'b']);
  });

  it('never uses locale ordering', () => {
    expect(['é', 'f', 'e'].sort(compareCodePoints)).toEqual(['e', 'f', 'é']);
  });
});

describe('text measurement', () => {
  it('counts code points and UTF-8 bytes', () => {
    expect(codePointLength('a😀é')).toBe(3);
    expect(utf8ByteLength('a😀é')).toBe(1 + 4 + 2);
    expect(utf8ByteLength('€')).toBe(3);
  });

  it('truncates without splitting surrogate pairs', () => {
    expect(truncateCodePoints('ab😀cd', 3)).toEqual({ text: 'ab😀', truncated: true });
    expect(truncateCodePoints('abc', 3)).toEqual({ text: 'abc', truncated: false });
  });
});

describe('canonicalJson', () => {
  it('sorts keys by code point and omits undefined properties', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 'x'], c: null }, z: undefined })).toBe(
      '{"a":{"c":null,"d":[1,"x"]},"b":1}',
    );
  });

  it('writes numbers in shortest round-trip form and -0 as 0', () => {
    expect(canonicalJson([0.1 + 0.2, -0, 1e21, 2.5])).toBe('[0.30000000000000004,0,1e+21,2.5]');
  });

  it('escapes strings deterministically, including non-BMP and lone surrogates', () => {
    expect(canonicalJson(['😀', '\uD800', 'é\n"'])).toBe('["😀","\\ud800","é\\n\\""]');
  });

  it('rejects values that have no canonical form', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/non-finite/);
    expect(() => canonicalJson([undefined])).toThrow(/undefined/);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(/unsupported/);
  });
});

describe('fingerprint', () => {
  it('is a stable 64-bit FNV-1a hex digest', () => {
    expect(fingerprint('')).toBe('cbf29ce484222325');
    expect(fingerprint('a')).toBe('af63dc4c8601ec8c');
  });
});
