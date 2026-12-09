import { stripInvisible } from './chars.ts';

/**
 * Storage normalization shared by every text field (CONTENT_MODEL section 4.3). Search
 * normalization (case and diacritic folding, tokenization) belongs to the core analyzer.
 */

/** CRLF and CR to LF, NFC, then controls and invisible formatting characters removed. */
function clean(value: string): string {
  return stripInvisible(value.replace(/\r\n?/g, '\n').normalize('NFC'));
}

/** One line: cleaned, every whitespace run to one space, trimmed. */
export function normalizeLine(value: string): string {
  return clean(value).replace(/\s+/g, ' ').trim();
}

/** Multi-line text: as `normalizeLine`, but a whitespace run containing a newline becomes `\n`. */
export function normalizeBlock(value: string): string {
  return clean(value)
    .replace(/\s+/g, (run) => (run.includes('\n') ? '\n' : ' '))
    .trim();
}

export function codePointLength(value: string): number {
  let count = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return count;
}

/**
 * Truncate to at most `max` code points, preferring the last whitespace in the second half
 * of the kept text (a word boundary). Never splits a surrogate pair.
 */
export function truncateAtWord(value: string, max: number): { text: string; truncated: boolean } {
  if (codePointLength(value) <= max) return { text: value, truncated: false };
  const kept = Array.from(value).slice(0, max).join('');
  const boundary = kept.search(/\s\S*$/);
  const text = boundary > kept.length / 2 ? kept.slice(0, boundary) : kept;
  return { text: text.trimEnd(), truncated: true };
}

/** Code-point comparison (UTF-16 order with surrogates after the BMP), like core. */
export function compareCodePoints(a: string, b: string): number {
  if (a === b) return 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(i);
    if (ca === cb) continue;
    const sa = ca >= 0xd800 && ca <= 0xdfff;
    const sb = cb >= 0xd800 && cb <= 0xdfff;
    if (sa !== sb) return sa ? 1 : -1;
    return ca - cb;
  }
  return a.length - b.length;
}
