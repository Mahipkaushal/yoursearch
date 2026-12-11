/**
 * Highlight ranges to text segments. Core reports highlights as `[start, end)` UTF-16
 * offsets into the text it returns (`snippet.highlights`, `titleHighlights`). The page turns
 * the segments into text nodes and `<mark>` elements, never into markup, so text from the
 * index can never become HTML.
 */

/** `[start, end)` UTF-16 offsets, as `HighlightRange` in @yoursearch/core. */
export type Range = readonly [number, number];

export interface Segment {
  readonly text: string;
  readonly highlighted: boolean;
}

/**
 * Split `text` into plain and highlighted segments. Ranges may arrive in any order and may
 * overlap or extend past the text: they are clamped, sorted, and merged first. Empty
 * segments are omitted.
 */
export function segments(text: string, ranges: readonly Range[]): Segment[] {
  const clamped = ranges
    .map(([start, end]): Range => [
      Math.max(0, Math.min(start, text.length)),
      Math.max(0, Math.min(end, text.length)),
    ])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: Array<[number, number]> = [];
  for (const [start, end] of clamped) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  const out: Segment[] = [];
  let at = 0;
  for (const [start, end] of merged) {
    if (start > at) out.push({ text: text.slice(at, start), highlighted: false });
    out.push({ text: text.slice(start, end), highlighted: true });
    at = end;
  }
  if (at < text.length) out.push({ text: text.slice(at), highlighted: false });
  return out;
}
