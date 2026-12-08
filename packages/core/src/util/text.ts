/**
 * Compare two strings by Unicode code point (not UTF-16 code unit, not locale).
 * Used for every ordering that affects output or ranking ties.
 */
export function compareCodePoints(a: string, b: string): number {
  if (a === b) return 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(i);
    if (ca === cb) continue;
    // Surrogates (0xD800-0xDFFF) encode code points above 0xFFFF, which must sort
    // after every BMP code point, including 0xE000-0xFFFF.
    const sa = ca >= 0xd800 && ca <= 0xdfff;
    const sb = cb >= 0xd800 && cb <= 0xdfff;
    if (sa !== sb) return sa ? 1 : -1;
    return ca - cb;
  }
  return a.length - b.length;
}

/** Number of Unicode code points in a string. */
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

/** Truncate to at most `max` code points without splitting a surrogate pair. */
export function truncateCodePoints(
  value: string,
  max: number,
): { text: string; truncated: boolean } {
  let count = 0;
  for (let i = 0; i < value.length; i++) {
    if (count === max) return { text: value.slice(0, i), truncated: true };
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return { text: value, truncated: false };
}

/** UTF-8 encoded byte length, without relying on TextEncoder. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3; // lone surrogate, encoded as U+FFFD by well-formed encoders
      }
    } else bytes += 3;
  }
  return bytes;
}

/** Key used to compare filter values: NFC + locale-independent lowercase. */
export function filterKey(value: string): string {
  return value.normalize('NFC').toLowerCase();
}

export function uniqueInOrder<T>(values: Iterable<T>): T[] {
  return [...new Set(values)];
}
