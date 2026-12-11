/** examples/basic: highlight ranges to text segments (src/highlight.ts). */
import { describe, expect, it } from 'vitest';

import { segments } from '../src/highlight.ts';

const plain = (text: string) => ({ text, highlighted: false });
const marked = (text: string) => ({ text, highlighted: true });

describe('segments', () => {
  it('returns the whole text as one plain segment without ranges', () => {
    expect(segments('static search', [])).toEqual([plain('static search')]);
    expect(segments('', [])).toEqual([]);
  });

  it('splits at the range offsets', () => {
    expect(
      segments('search in a web worker', [
        [0, 6],
        [16, 22],
      ]),
    ).toEqual([marked('search'), plain(' in a web '), marked('worker')]);
  });

  it('sorts, merges overlapping and touching ranges, and clamps them to the text', () => {
    expect(
      segments('abcdefgh', [
        [5, 99],
        [1, 3],
        [2, 4],
        [4, 5],
        [-3, 0],
        [7, 7],
      ]),
    ).toEqual([plain('a'), marked('bcdefgh')]);
  });

  it('keeps markup-like text as text', () => {
    const text = 'Rendering <b>untrusted</b> text';
    expect(segments(text, [[13, 22]])).toEqual([
      plain('Rendering <b>'),
      marked('untrusted'),
      plain('</b> text'),
    ]);
  });

  it('uses UTF-16 offsets, as core reports them', () => {
    const rocket = String.fromCodePoint(0x1f680);
    const text = `${rocket} launch`;
    expect(segments(text, [[3, 9]])).toEqual([plain(`${rocket} `), marked('launch')]);
  });
});
