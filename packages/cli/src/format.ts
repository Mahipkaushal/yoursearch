import type { Diagnostic } from '@yoursearch/indexing';

/** `1536` -> `1.5 KiB`. Sizes use binary units, as in SECURITY_AND_PERFORMANCE section 3.4. */
export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(2)} MiB`;
}

export function diagnosticLine(d: Diagnostic): string {
  let where = d.sourceId ?? '';
  if (d.location !== undefined) where += `${where === '' ? '' : ':'}${d.location}`;
  if (d.pointer !== undefined && d.pointer !== '') where += `#${d.pointer}`;
  if (d.line !== undefined) where += `:${d.line}${d.column === undefined ? '' : `:${d.column}`}`;
  return `${d.level} ${d.code}${where === '' ? '' : ` ${where}`}: ${d.message}`;
}

/** A plain-text table with left-aligned columns (numbers right-aligned). */
export function table(headers: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const numeric = headers.map(
    (_, i) => rows.length > 0 && rows.every((r) => /^[\d.,]+( [KM]?i?B)?$/.test(r[i] ?? '')),
  );
  const line = (cells: readonly string[]): string =>
    cells
      .map((c, i) => (numeric[i] === true ? c.padStart(widths[i] ?? 0) : c.padEnd(widths[i] ?? 0)))
      .join('  ')
      .trimEnd();
  return [line(headers), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

/** A GitHub-flavoured Markdown table. Pipes in cells are escaped. */
export function markdownTable(
  headers: readonly string[],
  rows: ReadonlyArray<readonly string[]>,
): string {
  const cell = (c: string): string => c.replaceAll('|', '\\|').replaceAll('\n', ' ');
  return [
    `| ${headers.map(cell).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');
}

/** Mark highlight ranges with `**` (plain text output, no terminal escapes). */
export function highlight(text: string, ranges: ReadonlyArray<readonly [number, number]>): string {
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    if (start < at) continue;
    out += `${text.slice(at, start)}**${text.slice(start, end)}**`;
    at = end;
  }
  return out + text.slice(at);
}
