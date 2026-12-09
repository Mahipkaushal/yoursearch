/**
 * Character classes for storage normalization, written as code points so the source holds
 * no invisible characters (CONTENT_MODEL section 4.3).
 */

/** Zero-width characters, word joiner, BOM, and bidi embeddings, overrides, and isolates. */
const INVISIBLE = new Set([
  0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067,
  0x2068, 0x2069,
]);

/** C0 and C1 control characters, including tab and line feed. */
export function isControl(code: number): boolean {
  return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
}

/** Remove controls (except tab and line feed) and invisible formatting characters. */
export function stripInvisible(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if ((isControl(code) && code !== 0x09 && code !== 0x0a) || INVISIBLE.has(code)) continue;
    out += char;
  }
  return out;
}

export function hasControl(value: string): boolean {
  for (let i = 0; i < value.length; i++) if (isControl(value.charCodeAt(i))) return true;
  return false;
}

/** True when the text contains a control character or an ASCII space. */
export function hasControlOrSpace(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0x20 || isControl(code)) return true;
  }
  return false;
}
