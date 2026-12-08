import { YourSearchError, type FilterField, type SearchFilters } from '@yoursearch/core';

import { formatSearch, formatSuggestions, type Style } from './format.ts';
import type { LoadedPlayground } from './load.ts';
import { samples } from './samples.ts';

export const HELP = `Commands:
  <text>                       search, e.g. useEffect cleanup
  /s <text>                    suggestions for the last term (also /suggest)
  /filter <field>=<v1,v2> ...  set filters, e.g. /filter tags=react type=doc
  /filter                      clear filters
  /limit <n>                   results per search (default 5)
  /explain                     toggle score explanations
  /samples                     list sample inputs
  /demo                        run every sample input
  /docs                        list the documents in the sample corpus
  /help                        show this help
  /exit                        quit (also /quit, exit, quit, Ctrl+D, Ctrl+C)`;

export interface Session {
  /** Handle one line exactly as typed. Returns the text to print, or null to exit. */
  run(line: string): Promise<string | null>;
  banner(): string;
  demo(): Promise<string>;
  /** Prompt prefix showing the active filters. */
  prompt(): string;
}

export function createSession(loaded: LoadedPlayground, style: Style): Session {
  const { index } = loaded;
  let filters: SearchFilters = {};
  let limit = 5;
  let explain = false;

  const describeFilters = (): string => {
    const parts = Object.entries(filters).map(([f, v]) => `${f}=${(v ?? []).join(',')}`);
    return parts.length > 0 ? parts.join(' ') : '(none)';
  };

  const sampleList = (): string => {
    const width = Math.max(...samples.map((s) => s.input.length));
    return ['Sample inputs:', ...samples.map((s) => `  ${s.input.padEnd(width)}  ${s.shows}`)].join(
      '\n',
    );
  };

  async function search(q: string): Promise<string> {
    const start = performance.now();
    const response = await index.search({ q, limit, filters }, { explain });
    return formatSearch(style, response, performance.now() - start, explain);
  }

  async function suggest(q: string): Promise<string> {
    const start = performance.now();
    const response = await index.suggest({ q, limit: 10, filters });
    return formatSuggestions(
      style,
      response,
      performance.now() - start,
      index.manifest.query.prefixMinLength,
    );
  }

  function setFilters(args: readonly string[]): string {
    if (args.length === 0) {
      filters = {};
      return 'Filters cleared.';
    }
    const fields: readonly string[] = index.manifest.filters;
    const next: Partial<Record<FilterField, string[]>> = {};
    for (const arg of args) {
      const [field = '', list = ''] = arg.split('=', 2);
      if (!fields.includes(field)) {
        return `Unknown filter field "${field}". Fields: ${fields.join(', ')}. Example: /filter tags=react`;
      }
      const chosen = list.split(',').filter((v) => v.length > 0);
      if (chosen.length === 0) return `No values for ${field}. Example: /filter ${field}=a,b`;
      next[field as FilterField] = chosen;
    }
    filters = next;
    return `Filters: ${describeFilters()}`;
  }

  async function handle(line: string): Promise<string | null> {
    const input = line.trim();
    if (input.length === 0) return '';
    if (['/exit', '/quit', 'exit', 'quit'].includes(input)) return null;
    if (!input.startsWith('/')) return search(input);

    const [command = '', ...args] = input.split(/\s+/);
    const rest = input.slice(command.length).trim();
    switch (command) {
      case '/s':
      case '/suggest':
        return rest.length > 0 ? suggest(rest) : 'Usage: /s <text>, e.g. /s react que';
      case '/filter':
        return setFilters(args);
      case '/limit': {
        const max = index.manifest.query.maxLimit;
        const n = Number(rest);
        if (!Number.isInteger(n) || n < 1 || n > max) return `Usage: /limit <1-${max}>`;
        limit = n;
        return `Showing up to ${n} ${n === 1 ? 'result' : 'results'}.`;
      }
      case '/explain':
        explain = !explain;
        return `Score explanations ${explain ? 'on' : 'off'}.`;
      case '/samples':
        return sampleList();
      case '/demo':
        return demo();
      case '/docs':
        return loaded.documents
          .map((d) => `  ${d.url.padEnd(30)} ${d.type.padEnd(5)} ${d.title}`)
          .join('\n');
      case '/help':
        return HELP;
      default:
        return `Unknown command ${command}. Type /help.`;
    }
  }

  async function run(line: string): Promise<string | null> {
    try {
      return await handle(line);
    } catch (error) {
      if (error instanceof YourSearchError) return `Error ${error.code}: ${error.message}`;
      throw error;
    }
  }

  /** Run every sample with no filters, then restore the session settings. */
  async function demo(): Promise<string> {
    const saved = { filters, limit, explain };
    filters = {};
    const out: string[] = [];
    for (const sample of samples) {
      out.push(`${'='.repeat(72)}\n> ${sample.input}    (${sample.shows})\n`);
      out.push((await run(sample.input)) ?? '', '');
    }
    ({ filters, limit, explain } = saved);
    return out.join('\n');
  }

  function banner(): string {
    const { stats } = loaded;
    return [
      'YourSearch M1 playground (core only: in-memory index, no files, no server)',
      `${stats.documents} documents | ${stats.files} published files, ${(stats.bytes / 1024).toFixed(1)} KiB | built in ${stats.buildMs.toFixed(0)} ms, opened in ${stats.openMs.toFixed(0)} ms`,
      `filter fields: ${index.manifest.filters.join(', ')} | prefix matching from ${index.manifest.query.prefixMinLength} characters`,
      '',
      sampleList(),
      '',
      'Type a query, /help for commands, or /exit to quit.',
    ].join('\n');
  }

  return {
    run,
    banner,
    demo,
    prompt: () => (Object.keys(filters).length > 0 ? `[${describeFilters()}] ys> ` : 'ys> '),
  };
}
