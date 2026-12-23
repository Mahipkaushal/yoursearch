/** C-U1: splitHighlights (M4 planning review sections 5.13 and 11.1). */
import type { HighlightRange } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import { splitHighlights, type HighlightSegment } from '../src/controller/highlight.ts';

const plain = (text: string): HighlightSegment => ({ text, highlighted: false });
const mark = (text: string): HighlightSegment => ({ text, highlighted: true });
const joined = (segments: readonly HighlightSegment[]): string =>
  segments.map((s) => s.text).join('');

/** String.prototype.isWellFormed is ES2024; the repository targets ES2022. */
function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe('splitHighlights (C-U1)', () => {
  it('splits text at sorted, separate ranges', () => {
    expect(
      splitHighlights('web worker runtime', [
        [0, 3],
        [4, 10],
      ]),
    ).toEqual([mark('web'), plain(' '), mark('worker'), plain(' runtime')]);
  });

  it('returns the whole text as one plain segment without ranges', () => {
    expect(splitHighlights('no matches', [])).toEqual([plain('no matches')]);
  });

  it('returns no segments for empty text', () => {
    expect(splitHighlights('', [])).toEqual([]);
    expect(splitHighlights('', [[0, 3]])).toEqual([]);
  });

  it('sorts unsorted ranges', () => {
    expect(
      splitHighlights('alpha beta gamma', [
        [11, 16],
        [0, 5],
      ]),
    ).toEqual([mark('alpha'), plain(' beta '), mark('gamma')]);
  });

  it('merges overlapping, nested, and touching ranges', () => {
    expect(
      splitHighlights('abcdefghij', [
        [0, 4],
        [2, 6],
      ]),
    ).toEqual([mark('abcdef'), plain('ghij')]);
    expect(
      splitHighlights('abcdefghij', [
        [1, 8],
        [2, 3],
      ]),
    ).toEqual([plain('a'), mark('bcdefgh'), plain('ij')]);
    expect(
      splitHighlights('abcdefghij', [
        [0, 3],
        [3, 5],
      ]),
    ).toEqual([mark('abcde'), plain('fghij')]);
  });

  it('clamps ranges that extend past the text and drops ranges outside it', () => {
    expect(splitHighlights('short', [[2, 99]])).toEqual([plain('sh'), mark('ort')]);
    expect(splitHighlights('short', [[-5, 2]])).toEqual([mark('sh'), plain('ort')]);
    expect(splitHighlights('short', [[10, 20]])).toEqual([plain('short')]);
  });

  it('drops empty, inverted, and non-finite ranges', () => {
    const ranges: HighlightRange[] = [
      [2, 2],
      [4, 1],
      [Number.NaN, 3],
      [0, Number.POSITIVE_INFINITY],
    ];
    expect(splitHighlights('abcdef', ranges)).toEqual([plain('abcdef')]);
  });

  it('truncates non-integer offsets', () => {
    expect(splitHighlights('abcdef', [[1.9, 3.2]])).toEqual([plain('a'), mark('bc'), plain('def')]);
  });

  it('never splits a surrogate pair', () => {
    const emoji = String.fromCodePoint(0x1f50d); // two UTF-16 code units
    const text = `a${emoji}b`;
    // Offsets: a = 0, the pair = 1 and 2, b = 3.
    // A start inside the pair moves left to the pair's start.
    expect(splitHighlights(text, [[2, 3]])).toEqual([plain('a'), mark(emoji), plain('b')]);
    // An end inside the pair moves right to the pair's end.
    expect(splitHighlights(text, [[0, 2]])).toEqual([mark(`a${emoji}`), plain('b')]);
    // An empty range inside the pair stays empty: it is dropped, not widened.
    expect(splitHighlights(text, [[2, 2]])).toEqual([plain(text)]);
    for (const segment of splitHighlights(text, [
      [2, 2],
      [1, 2],
      [2, 4],
    ])) {
      expect(hasLoneSurrogate(segment.text)).toBe(false);
    }
  });

  it('always reproduces the original text', () => {
    const text = `Highlights ${String.fromCodePoint(0x1f50d)} keep every character`;
    const cases: HighlightRange[][] = [
      [],
      [[0, 4]],
      [
        [3, 1],
        [7, 30],
        [12, 13],
      ],
      [[-1, 99]],
    ];
    for (const ranges of cases) expect(joined(splitHighlights(text, ranges))).toBe(text);
  });

  it('treats text that looks like markup as text', () => {
    const text = '<script>alert(1)</script>';
    expect(splitHighlights(text, [[1, 7]])).toEqual([
      plain('<'),
      mark('script'),
      plain('>alert(1)</script>'),
    ]);
  });
});
