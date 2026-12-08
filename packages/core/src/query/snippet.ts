import type { InternalAnalyzer } from '../analysis/analyzer.ts';
import type { HighlightRange, Snippet } from './contracts.ts';
import type { TermMatcher } from './matching.ts';

/** Target snippet length in UTF-16 code units, and context kept before the first match. */
export const SNIPPET_LENGTH = 160;
const LEAD = 40;
const BOUNDARY_SLACK = 20;
const ELLIPSIS = '…';

interface TextHit {
  readonly start: number;
  readonly end: number;
  readonly spans: readonly HighlightRange[];
  readonly queries: readonly number[];
}

/**
 * Tokens of `text` that match the query. A token whose whole compound term matched is
 * highlighted entirely; otherwise only its matching parts are (`use|Effect`).
 */
export function findHits(
  text: string,
  analyzer: InternalAnalyzer,
  matcher: TermMatcher,
): TextHit[] {
  const hits: TextHit[] = [];
  const wantParts = (compound: string, ascii: boolean): boolean =>
    matcher.match(compound).queries.length === 0 && matcher.couldMatchPart(compound, ascii);
  for (const token of analyzer.scan(text, wantParts)) {
    if (token.compound !== null) {
      const match = matcher.match(token.compound);
      if (match.queries.length > 0) {
        hits.push({
          start: token.start,
          end: token.end,
          spans: [[token.start, token.end]],
          queries: match.queries,
        });
        continue;
      }
    }
    const spans: HighlightRange[] = [];
    const queries = new Set<number>();
    for (const part of token.parts) {
      const match = matcher.match(part.term);
      if (match.queries.length === 0) continue;
      spans.push([part.start, part.end]);
      match.queries.forEach((q) => queries.add(q));
    }
    if (spans.length > 0)
      hits.push({
        start: token.start,
        end: token.end,
        spans,
        queries: [...queries].sort((a, b) => a - b),
      });
  }
  return hits;
}

export function highlightRanges(
  text: string,
  analyzer: InternalAnalyzer,
  matcher: TermMatcher,
): HighlightRange[] {
  return mergeRanges(findHits(text, analyzer, matcher).flatMap((hit) => hit.spans));
}

/**
 * Pick the window of `SNIPPET_LENGTH` that covers the most distinct query terms, then
 * the most matches, then the earliest position. Falls back to the description, and
 * then to the start of the text, when nothing in the content matches.
 */
export function makeSnippet(
  content: string | undefined,
  description: string | undefined,
  analyzer: InternalAnalyzer,
  matcher: TermMatcher,
): Snippet {
  for (const text of [content, description]) {
    if (text === undefined || text.length === 0) continue;
    const hits = findHits(text, analyzer, matcher);
    if (hits.length > 0) return windowAround(text, hits);
  }
  const fallback =
    description !== undefined && description.length > 0 ? description : (content ?? '');
  return leadingWindow(fallback);
}

function windowAround(text: string, hits: readonly TextHit[]): Snippet {
  // Two-pointer sweep: window i starts at hits[i].start and contains hits[i..j).
  const counts = new Map<number, number>();
  let distinct = 0;
  let j = 0;
  let best = { i: 0, distinct: -1, matches: -1 };
  for (let i = 0; i < hits.length; i++) {
    const anchor = (hits[i] as TextHit).start;
    // The anchor hit is always in its own window, even if it is longer than the window.
    while (j < hits.length && (j <= i || (hits[j] as TextHit).end <= anchor + SNIPPET_LENGTH)) {
      for (const q of (hits[j] as TextHit).queries) {
        const count = counts.get(q) ?? 0;
        if (count === 0) distinct++;
        counts.set(q, count + 1);
      }
      j++;
    }
    const matches = j - i;
    if (distinct > best.distinct || (distinct === best.distinct && matches > best.matches)) {
      best = { i, distinct, matches };
    }
    for (const q of (hits[i] as TextHit).queries) {
      const count = (counts.get(q) ?? 0) - 1;
      counts.set(q, count);
      if (count === 0) distinct--;
    }
  }

  const anchorHit = hits[best.i] as TextHit;
  let start = Math.max(0, anchorHit.start - LEAD);
  if (start > 0) {
    const boundary = nextWhitespace(text, start, Math.min(anchorHit.start, start + BOUNDARY_SLACK));
    if (boundary >= 0) start = boundary + 1;
  }
  let end = Math.min(text.length, Math.max(start + SNIPPET_LENGTH, anchorHit.end));
  if (end < text.length) {
    const lastIncluded = hits
      .filter((h) => h.start >= start && h.end <= end)
      .reduce((m, h) => Math.max(m, h.end), anchorHit.end);
    const boundary = previousWhitespace(text, end, Math.max(lastIncluded, end - BOUNDARY_SLACK));
    if (boundary >= 0) end = boundary;
  }
  ({ start, end } = avoidSurrogateSplit(text, start, end));

  const prefix = start > 0 ? ELLIPSIS : '';
  const suffix = end < text.length ? ELLIPSIS : '';
  const shift = prefix.length - start;
  const highlights = mergeRanges(
    hits.flatMap((h) => h.spans).filter(([s, e]) => s >= start && e <= end),
  ).map(([s, e]): HighlightRange => [s + shift, e + shift]);
  return { text: prefix + flatten(text.slice(start, end)) + suffix, highlights };
}

function leadingWindow(text: string): Snippet {
  if (text.length <= SNIPPET_LENGTH) return { text: flatten(text), highlights: [] };
  let end = SNIPPET_LENGTH;
  const boundary = previousWhitespace(text, end, end - BOUNDARY_SLACK);
  if (boundary >= 0) end = boundary;
  ({ end } = avoidSurrogateSplit(text, 0, end));
  return { text: flatten(text.slice(0, end)) + ELLIPSIS, highlights: [] };
}

const WHITESPACE = /\s/;

function nextWhitespace(text: string, from: number, limit: number): number {
  for (let i = from; i < limit; i++) if (WHITESPACE.test(text.charAt(i))) return i;
  return -1;
}

function previousWhitespace(text: string, from: number, limit: number): number {
  for (let i = from; i > limit; i--) if (WHITESPACE.test(text.charAt(i))) return i;
  return -1;
}

function avoidSurrogateSplit(
  text: string,
  start: number,
  end: number,
): { start: number; end: number } {
  const isLow = (i: number): boolean => {
    const c = text.charCodeAt(i);
    return c >= 0xdc00 && c <= 0xdfff;
  };
  return {
    start: start > 0 && isLow(start) ? start + 1 : start,
    end: end < text.length && isLow(end) ? end - 1 : end,
  };
}

/** Replace line breaks and tabs one-for-one so highlight offsets stay valid. */
function flatten(text: string): string {
  return text.replace(/[\n\r\t]/g, ' ');
}

export function mergeRanges(ranges: readonly HighlightRange[]): HighlightRange[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && start < last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
