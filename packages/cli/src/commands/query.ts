import { isAbsolute, join, resolve } from 'node:path';

import type { SearchRequest, SearchResponse, SearchResult } from '@yoursearch/core';
import { openIndexFromDirectory } from '@yoursearch/indexing';

import {
  loadProject,
  PROJECT_OPTIONS,
  UsageError,
  type CliIO,
  type ProjectFlags,
} from '../context.ts';
import { highlight } from '../format.ts';

export const QUERY_OPTIONS = {
  ...PROJECT_OPTIONS,
  explain: { type: 'boolean' },
  json: { type: 'boolean' },
  limit: { type: 'string' },
  offset: { type: 'string' },
  filter: { type: 'string', multiple: true },
  index: { type: 'string' },
} as const;

export interface QueryFlags extends ProjectFlags {
  readonly explain?: boolean | undefined;
  readonly json?: boolean | undefined;
  readonly limit?: string | undefined;
  readonly offset?: string | undefined;
  readonly filter?: string[] | undefined;
  readonly index?: string | undefined;
}

/** The artifact directory: `--index <dir>`, or the configured `outDir`. */
export async function artifactDir(
  flags: QueryFlags & { index?: string | undefined },
  io: CliIO,
): Promise<string> {
  if (flags.index !== undefined)
    return isAbsolute(flags.index) ? flags.index : resolve(io.cwd, flags.index);
  const config = await loadProject(flags, io);
  return join(config.projectRoot, ...config.outDir.split('/'));
}

function integer(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new UsageError(`--${name} must be a non-negative integer`);
  return Number(value);
}

function filters(values: readonly string[] | undefined): Record<string, string[]> | undefined {
  if (values === undefined || values.length === 0) return undefined;
  const out: Record<string, string[]> = {};
  for (const value of values) {
    const eq = value.indexOf('=');
    if (eq <= 0 || eq === value.length - 1)
      throw new UsageError(`--filter must look like field=value, got ${JSON.stringify(value)}`);
    const field = value.slice(0, eq);
    (out[field] ??= []).push(value.slice(eq + 1));
  }
  return out;
}

/** `yoursearch query "<q>"`: run a query against built artifacts. */
export async function runQueryCommand(q: string, flags: QueryFlags, io: CliIO): Promise<number> {
  const dir = await artifactDir(flags, io);
  const loaded = await openIndexFromDirectory(dir);
  const limit = integer(flags.limit, 'limit');
  const offset = integer(flags.offset, 'offset');
  const filter = filters(flags.filter);
  const request: SearchRequest = {
    q,
    ...(limit === undefined ? {} : { limit }),
    ...(offset === undefined ? {} : { offset }),
    ...(filter === undefined ? {} : { filters: filter }),
  };
  const response = await loaded.index.search(request, { explain: flags.explain === true });
  io.stdout(
    flags.json === true
      ? JSON.stringify(response, null, 2)
      : render(response, flags.explain === true),
  );
  return 0;
}

function render(response: SearchResponse, explain: boolean): string {
  const { query, total, results } = response;
  const lines = [
    `${total} ${total === 1 ? 'match' : 'matches'} for ${JSON.stringify(query.q)}` +
      ` (terms: ${query.terms.join(' ') || 'none'}${query.relaxed ? '; relaxed to OR' : ''}${query.truncated ? '; truncated' : ''})`,
  ];
  if (response.facets !== undefined) {
    for (const [field, values] of Object.entries(response.facets)) {
      lines.push(
        `  facet ${field}: ${(values ?? []).map((v) => `${v.value} ${v.count}`).join(', ') || '-'}`,
      );
    }
  }
  results.forEach((result, i) => {
    lines.push('', ...renderResult(result, i + 1, explain));
  });
  return lines.join('\n');
}

function renderResult(result: SearchResult, rank: number, explain: boolean): string[] {
  const doc = result.document;
  const lines = [
    `${String(rank).padStart(2)}. ${highlight(doc.title, result.titleHighlights)}  [${doc.type}]  score ${result.score}`,
    `    ${doc.url}`,
  ];
  if (result.bestHeading !== undefined) {
    lines.push(`    heading: ${result.bestHeading.text} -> ${result.bestHeading.url}`);
  }
  if (result.snippet.text !== '')
    lines.push(`    ${highlight(result.snippet.text, result.snippet.highlights)}`);
  if (!explain || result.explain === undefined) return lines;
  const { engineScore, multipliers, fieldMatches, headingCandidates } = result.explain;
  lines.push(
    `    explain: engine ${engineScore} x type ${multipliers.type} x exact title ${multipliers.exactTitle}` +
      ` x recency ${multipliers.recency} = ${result.score}`,
  );
  for (const [term, fields] of Object.entries(fieldMatches)) {
    lines.push(`      term ${term}: ${fields.join(', ')}`);
  }
  if (headingCandidates.length > 0) {
    lines.push('      heading candidates (position, covered terms, exact terms):');
    for (const c of headingCandidates) {
      lines.push(
        `        ${c.position} ${JSON.stringify(c.text)}${c.anchor === undefined ? '' : ` #${c.anchor}`}: ${c.coveredTerms} covered, ${c.exactTerms} exact`,
      );
    }
  }
  return lines;
}
