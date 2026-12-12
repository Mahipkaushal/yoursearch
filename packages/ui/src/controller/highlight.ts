/**
 * Highlight ranges to text segments (invariant I6; M4 planning review section 5.13).
 *
 * Core reports highlights as `[start, end)` UTF-16 offsets into the text it returns
 * (`snippet.highlights`, `titleHighlights`). A renderer turns the segments into text nodes and
 * `<mark>` elements, never into markup, so text from the index can never become HTML.
 */
import type { HighlightRange } from '@yoursearch/core';

export interface HighlightSegment {
  readonly text: string;
  readonly highlighted: boolean;
}

/**
 * Split `text` into plain and highlighted segments, in order. Concatenating the segments'
 * text gives `text` back exactly.
 *
 * Core merges and sorts its ranges, but they are treated defensively here: ranges may arrive
 * in any order, overlap, touch, extend past the text, be empty, or hold non-integer or
 * non-finite numbers. They are truncated to integers, clamped to the text, widened so they
 * never split a surrogate pair, sorted, and merged. Empty segments are omitted.
 */
export function splitHighlights(
  text: string,
  ranges: readonly HighlightRange[],
): HighlightSegment[] {
  const clamped: Array<[number, number]> = [];
  for (const [rawStart, rawEnd] of ranges) {
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;
    const start = clamp(Math.trunc(rawStart), text.length);
    const end = clamp(Math.trunc(rawEnd), text.length);
    // Empty and inverted ranges are dropped before widening, so they never grow into text.
    if (end <= start) continue;
    clamped.push([widenStart(text, start), widenEnd(text, end)]);
  }
  clamped.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: Array<[number, number]> = [];
  for (const [start, end] of clamped) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  const segments: HighlightSegment[] = [];
  let at = 0;
  for (const [start, end] of merged) {
    if (start > at) segments.push({ text: text.slice(at, start), highlighted: false });
    segments.push({ text: text.slice(start, end), highlighted: true });
    at = end;
  }
  if (at < text.length) segments.push({ text: text.slice(at), highlighted: false });
  return segments;
}

function clamp(value: number, length: number): number {
  return Math.max(0, Math.min(value, length));
}

/** A boundary between the two halves of a surrogate pair. */
function splitsPair(text: string, at: number): boolean {
  if (at <= 0 || at >= text.length) return false;
  return isHigh(text.charCodeAt(at - 1)) && isLow(text.charCodeAt(at));
}

/** Move a start boundary left so it does not split a surrogate pair. */
function widenStart(text: string, at: number): number {
  return splitsPair(text, at) ? at - 1 : at;
}

/** Move an end boundary right so it does not split a surrogate pair. */
function widenEnd(text: string, at: number): number {
  return splitsPair(text, at) ? at + 1 : at;
}

function isHigh(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

function isLow(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}
