import type {
  HighlightRange,
  SearchResponse,
  SearchResult,
  SuggestResponse,
} from '@yoursearch/core';

/** Terminal styling. Plain text markers are used when colour is off (pipes, NO_COLOR). */
export interface Style {
  readonly color: boolean;
}

const ansi = (code: string) => (style: Style, text: string) =>
  style.color ? `\x1b[${code}m${text}\x1b[0m` : text;
const bold = ansi('1');
const dim = ansi('2');
const cyan = ansi('36');
const yellow = ansi('33');

/**
 * Mark highlight ranges: bold yellow in colour, `**term**` otherwise. Touching ranges
 * (the parts of one compound, such as `use` + `Effect`) are drawn as one mark.
 */
export function highlight(style: Style, text: string, ranges: readonly HighlightRange[]): string {
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const last = merged.at(-1);
    if (last?.[1] === start) last[1] = end;
    else merged.push([start, end]);
  }
  let out = '';
  let at = 0;
  for (const [start, end] of merged) {
    out += text.slice(at, start);
    const hit = text.slice(start, end);
    out += style.color ? bold(style, yellow(style, hit)) : `**${hit}**`;
    at = end;
  }
  return out + text.slice(at);
}

export function formatSearch(
  style: Style,
  response: SearchResponse,
  elapsedMs: number,
  explain: boolean,
): string {
  const { query, total, results } = response;
  const lines: string[] = [];
  const mode = query.relaxed
    ? yellow(style, 'relaxed to OR (no document matched every term)')
    : 'all terms matched (AND)';
  lines.push(
    `${bold(style, `${total} ${total === 1 ? 'match' : 'matches'}`)}, showing ${results.length} | ${mode} | ${elapsedMs.toFixed(1)} ms`,
  );
  lines.push(
    dim(
      style,
      `terms: ${query.terms.length > 0 ? query.terms.join(' ') : '(none)'}${query.truncated ? ' | query truncated to the manifest limits' : ''}`,
    ),
  );
  if (response.facets !== undefined) {
    const parts = Object.entries(response.facets).map(
      ([field, values]) =>
        `${field}: ${(values ?? [])
          .slice(0, 6)
          .map((v) => `${v.value} ${v.count}`)
          .join(', ')}`,
    );
    if (parts.length > 0) lines.push(dim(style, `facets: ${parts.join(' | ')}`));
  }
  results.forEach((result, i) => {
    lines.push('', ...formatResult(style, result, i + 1, explain));
  });
  return lines.join('\n');
}

function formatResult(
  style: Style,
  result: SearchResult,
  rank: number,
  explain: boolean,
): string[] {
  const { document } = result;
  const lines = [
    `${String(rank).padStart(2)}. ${highlight(style, document.title, result.titleHighlights)}  ${dim(style, `score ${result.score}`)}`,
    `    ${cyan(style, document.url)}`,
  ];
  lines.push(
    result.bestHeading === undefined
      ? `    heading: ${dim(style, '(no heading matched)')}`
      : `    heading: ${result.bestHeading.text} ${dim(style, '->')} ${cyan(style, result.bestHeading.url)}`,
  );
  lines.push(`    ${highlight(style, result.snippet.text, result.snippet.highlights)}`);
  lines.push(
    dim(
      style,
      `    ${document.type} | tags: ${document.tags.join(', ') || '-'} | matched: ${result.matchedTerms.join(', ')}`,
    ),
  );
  if (explain && result.explain !== undefined) {
    const { engineScore, multipliers, fieldMatches } = result.explain;
    const fields = Object.entries(fieldMatches)
      .map(([term, inFields]) => `${term} [${inFields.join(', ')}]`)
      .join('; ');
    lines.push(
      dim(
        style,
        `    explain: engine ${engineScore} x type ${multipliers.type} x exact title ${multipliers.exactTitle} x recency ${multipliers.recency}`,
      ),
      dim(style, `    fields: ${fields}`),
    );
  }
  return lines;
}

export function formatSuggestions(
  style: Style,
  response: SuggestResponse,
  elapsedMs: number,
  prefixMinLength: number,
): string {
  const count = response.suggestions.length;
  const lines = [
    `${bold(style, `${count} ${count === 1 ? 'suggestion' : 'suggestions'}`)} for "${response.query.q}" | ${elapsedMs.toFixed(2)} ms`,
  ];
  if (count === 0) {
    const last = response.query.terms.at(-1) ?? '';
    lines.push(
      dim(
        style,
        Array.from(last).length < prefixMinLength
          ? `  (none: "${last}" is shorter than ${prefixMinLength} characters, so only an exact term can be suggested)`
          : `  (none: no indexed term starts with "${last}" in the matching documents)`,
      ),
    );
  }
  response.suggestions.forEach((s, i) => {
    lines.push(`  ${i + 1}. ${s.text}  ${dim(style, `score ${s.score}`)}`);
  });
  return lines.join('\n');
}
