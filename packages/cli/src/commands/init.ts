import { access, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { CODE_CONFIG_FILES, JSON_CONFIG_FILE } from '@yoursearch/config';

import { UsageError, type CliIO } from '../context.ts';

export const INIT_OPTIONS = {
  format: { type: 'string' },
  force: { type: 'boolean' },
} as const;

export interface InitFlags {
  readonly format?: string | undefined;
  readonly force?: boolean | undefined;
}

/**
 * `$schema` of a generated JSON config: the copy of the config schema shipped in this package
 * (TECHNICAL_DECISIONS TD-31, B-17), so it resolves wherever `yoursearch` is installed as a
 * direct dependency, including pnpm's isolated layout.
 */
export const SCHEMA_PATH = './node_modules/yoursearch/schema/yoursearch.config.schema.json';

const CANDIDATE_DIRS = ['docs', 'content', 'src/content', 'posts', 'blog'];
const MAX_SCAN_ENTRIES = 5_000;

interface StarterSource {
  readonly id: string;
  readonly adapter: 'markdown' | 'mdx';
  readonly type: string;
  readonly options: { readonly include: string[] };
}

/** Which of `.md`/`.mdx` exist below `dir` (bounded scan, dotfiles and node_modules skipped). */
async function contentKinds(root: string, dir: string): Promise<{ md: boolean; mdx: boolean }> {
  const found = { md: false, mdx: false };
  const stack = [join(root, ...dir.split('/'))];
  let seen = 0;
  while (stack.length > 0 && seen < MAX_SCAN_ENTRIES && !(found.md && found.mdx)) {
    const current = stack.pop() as string;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      seen++;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      if (entry.isDirectory()) stack.push(join(current, entry.name));
      else if (/\.mdx$/i.test(entry.name)) found.mdx = true;
      else if (/\.(md|markdown)$/i.test(entry.name)) found.md = true;
    }
  }
  return found;
}

async function detectSources(root: string): Promise<StarterSource[]> {
  const sources: StarterSource[] = [];
  for (const dir of CANDIDATE_DIRS) {
    const kinds = await contentKinds(root, dir);
    const id = dir.split('/').at(-1) ?? dir;
    const type = id === 'posts' || id === 'blog' ? 'post' : 'doc';
    if (kinds.mdx)
      sources.push({
        id: kinds.md ? `${id}-mdx` : id,
        adapter: 'mdx',
        type,
        options: { include: [`${dir}/**/*.mdx`] },
      });
    if (kinds.md)
      sources.push({ id, adapter: 'markdown', type, options: { include: [`${dir}/**/*.md`] } });
  }
  return sources;
}

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

/** `yoursearch init`: write a starter configuration. JSON by default (data only). */
export async function runInitCommand(flags: InitFlags, io: CliIO): Promise<number> {
  const kind = flags.format ?? 'json';
  if (kind !== 'json' && kind !== 'ts') throw new UsageError('--format must be json or ts');
  const existing = [];
  for (const name of [JSON_CONFIG_FILE, ...CODE_CONFIG_FILES]) {
    if (await exists(join(io.cwd, name))) existing.push(name);
  }
  if (existing.length > 0 && flags.force !== true) {
    io.stderr(`error: ${existing.join(', ')} already exists. Pass --force to overwrite.`);
    return 1;
  }

  const detected = await detectSources(io.cwd);
  const sources: StarterSource[] =
    detected.length > 0
      ? detected
      : [{ id: 'docs', adapter: 'markdown', type: 'doc', options: { include: ['docs/**/*.md'] } }];
  const config = {
    outDir: 'public/yoursearch',
    sources,
    filters: ['type', 'tags', 'source'],
    store: { content: 'excerpt' },
  };

  const file = kind === 'json' ? JSON_CONFIG_FILE : 'yoursearch.config.ts';
  const text =
    kind === 'json'
      ? `${JSON.stringify({ $schema: SCHEMA_PATH, ...config }, null, 2)}\n`
      : [
          '// YourSearch configuration (code).',
          '//',
          '// This file is a program, not data: loading it executes it with the full permissions of',
          '// the yoursearch process. It is only loaded with `yoursearch build --allow-code-config`.',
          '// Never build untrusted pull requests with a code configuration in a CI job that has',
          '// secrets. Prefer yoursearch.config.json unless you need custom adapters.',
          "import type { UserConfig } from '@yoursearch/config';",
          '',
          `const config: UserConfig = ${JSON.stringify(config, null, 2)};`,
          '',
          'export default config;',
          '',
        ].join('\n');
  await writeFile(join(io.cwd, file), text);

  const lines = [
    `Wrote ${file} with ${sources.length} source${sources.length === 1 ? '' : 's'}:`,
    ...sources.map((s) => `  ${s.id} (${s.adapter}): ${s.options.include.join(', ')}`),
    detected.length === 0
      ? '  No Markdown or MDX folders were found; edit the include patterns.'
      : '',
    '',
    'Next steps:',
    '  1. Add .yoursearch/ to .gitignore (build lock, staging, and the build report).',
    `  2. Run \`yoursearch build${kind === 'ts' ? ' --allow-code-config' : ''}\`, then \`yoursearch query "<words>"\`.`,
    '',
    "Content exposure: the index is public. Everything published, including an excerpt of each page's",
    "content (store.content: 'excerpt'), can be downloaded by anyone who can reach the site.",
    "store.content: 'none' removes the readable text but not the indexed terms. Check what a build",
    'publishes with `yoursearch inspect --publication`.',
  ];
  if (kind === 'ts') {
    lines.push(
      '',
      'Code configuration: yoursearch.config.ts runs as code and is loaded only with --allow-code-config.',
    );
  }
  io.stdout(lines.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n'));
  return 0;
}
