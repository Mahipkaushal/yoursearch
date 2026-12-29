import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { main } from '../src/main.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MIXED = join(REPO, 'fixtures', 'project-mixed');
/** The CLI's own version: every package moves in lockstep (TD-19). */
const VERSION = (
  JSON.parse(readFileSync(join(REPO, 'packages', 'cli', 'package.json'), 'utf8')) as {
    version: string;
  }
).version;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ys-cli-'));
  dirs.push(dir);
  return dir;
}

function fixture(): string {
  const dir = temp();
  cpSync(MIXED, dir, {
    recursive: true,
    filter: (src) => !/[\\/](public|\.yoursearch)([\\/]|$)/.test(src.slice(MIXED.length)),
  });
  return dir;
}

async function cli(cwd: string, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { cwd, stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('yoursearch CLI', () => {
  it('prints help and the version, and rejects unknown commands and options with exit code 2', async () => {
    const cwd = temp();
    expect((await cli(cwd)).stdout).toMatch(/Usage: yoursearch <command>/);
    expect((await cli(cwd, '--version')).stdout).toBe(VERSION);
    const unknown = await cli(cwd, 'serve');
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toMatch(/unknown command "serve"/);
    const option = await cli(cwd, 'build', '--offline');
    expect(option.code).toBe(2);
    expect(option.stderr).toMatch(/offline/);
  });

  it('runs from the built bin entry point', () => {
    const output = execFileSync(
      process.execPath,
      [join(REPO, 'packages', 'cli', 'dist', 'bin.js'), '--version'],
      {
        encoding: 'utf8',
      },
    );
    expect(output.trim()).toBe(VERSION);
  });

  describe('init', () => {
    it('writes a JSON configuration with detected content folders and the exposure notice', async () => {
      const cwd = temp();
      mkdirSync(join(cwd, 'docs', 'guide'), { recursive: true });
      writeFileSync(join(cwd, 'docs', 'guide', 'a.md'), '# A');
      writeFileSync(join(cwd, 'docs', 'b.mdx'), '# B');
      mkdirSync(join(cwd, 'blog'));
      writeFileSync(join(cwd, 'blog', 'post.md'), '# Post');
      const result = await cli(cwd, 'init');
      expect(result.code).toBe(0);
      expect(result.stdout).toMatch(/can be downloaded by anyone/);
      const config = JSON.parse(readFileSync(join(cwd, 'yoursearch.config.json'), 'utf8')) as {
        sources: Array<{ id: string; adapter: string }>;
      };
      expect(config.sources.map((s) => `${s.id}:${s.adapter}`)).toEqual([
        'docs-mdx:mdx',
        'docs:markdown',
        'blog:markdown',
      ]);
      // The starter configuration builds as written.
      expect((await cli(cwd, 'build')).code).toBe(0);
    });

    // TD-31, B-17: the schema ships in the `yoursearch` package itself, so `$schema` resolves
    // wherever the CLI is a direct dependency (npm, and pnpm's isolated layout).
    it('points $schema to the schema copy shipped in this package, identical to the config one', async () => {
      const cwd = temp();
      expect((await cli(cwd, 'init')).code).toBe(0);
      const config = JSON.parse(readFileSync(join(cwd, 'yoursearch.config.json'), 'utf8')) as {
        $schema: string;
      };
      expect(config.$schema).toBe('./node_modules/yoursearch/schema/yoursearch.config.schema.json');
      const shipped = config.$schema.replace('./node_modules/yoursearch/', '');
      const copy = readFileSync(join(REPO, 'packages', 'cli', shipped), 'utf8');
      expect(copy).toBe(
        readFileSync(
          join(REPO, 'packages', 'config', 'schema', 'yoursearch.config.schema.json'),
          'utf8',
        ),
      );
      const manifest = JSON.parse(
        readFileSync(join(REPO, 'packages', 'cli', 'package.json'), 'utf8'),
      ) as { files: string[]; exports: Record<string, string> };
      expect(manifest.files).toContain('schema');
      expect(manifest.exports['./schema.json']).toBe(`./${shipped}`);
    });

    it('refuses to overwrite without --force, and writes a TS starter that states it is code', async () => {
      const cwd = temp();
      expect((await cli(cwd, 'init')).code).toBe(0);
      const again = await cli(cwd, 'init');
      expect(again.code).toBe(1);
      expect(again.stderr).toMatch(/--force/);
      rmSync(join(cwd, 'yoursearch.config.json'));
      const ts = await cli(cwd, 'init', '--format', 'ts');
      expect(ts.code).toBe(0);
      const text = readFileSync(join(cwd, 'yoursearch.config.ts'), 'utf8');
      expect(text).toMatch(/executes it with the full permissions/);
      expect(text).toMatch(/--allow-code-config/);
      expect((await cli(cwd, 'init', '--format', 'yaml')).code).toBe(2);
    });
  });

  describe('build, validate, query, inspect', () => {
    it('builds, then answers queries and inspects the artifacts', async () => {
      const cwd = fixture();
      const built = await cli(cwd, 'build');
      expect(built.code).toBe(0);
      expect(built.stdout).toMatch(/published 10 documents/);
      expect(built.stdout).toMatch(/excluded {3}1 \(DRAFT 1\)/);
      expect((await cli(cwd, 'build')).stdout).toMatch(/unchanged 10 documents/);

      const text = await cli(cwd, 'query', 'cafe', '--filter', 'type=doc');
      expect(text.code).toBe(0);
      expect(text.stdout).toMatch(/1 match for "cafe"/);
      expect(text.stdout).toMatch(/\*\*Café\*\* API reference/);

      const json = JSON.parse((await cli(cwd, 'query', 'tide', '--json')).stdout) as {
        results: Array<{ id: string }>;
      };
      expect(json.results.map((r) => r.id)).toEqual(['projects:tide-tables']);

      const byIndex = await cli(temp(), 'query', 'tide', '--index', join(cwd, 'public', 'search'));
      expect(byIndex.stdout).toContain('**Tide** tables');

      const stats = await cli(cwd, 'inspect');
      expect(stats.stdout).toMatch(/documents 10 \(by type: doc 5, post 2, project 3/);
      expect(stats.stdout).toMatch(/tier small/);
      const statsJson = JSON.parse((await cli(cwd, 'inspect', '--format', 'json')).stdout) as {
        documentCount: number;
      };
      expect(statsJson.documentCount).toBe(10);
    });

    it('matches the golden query --explain output', async () => {
      const cwd = fixture();
      await cli(cwd, 'build');
      const explain = await cli(cwd, 'query', 'configuration options', '--explain');
      const watch = await cli(cwd, 'query', 'zeta dry run', '--explain', '--limit', '3');
      await expect(`${explain.stdout}\n\n${watch.stdout}\n`).toMatchFileSnapshot(
        '__snapshots__/query-explain.txt',
      );
    });

    it('renders the publication report for review (golden Markdown, table, and JSON)', async () => {
      const cwd = fixture();
      await cli(cwd, 'build');
      const md = await cli(cwd, 'inspect', '--publication', '--format', 'md');
      expect(md.code).toBe(0);
      await expect(`${md.stdout}\n`).toMatchFileSnapshot('__snapshots__/publication-report.md');
      expect((await cli(cwd, 'inspect', '--publication')).stdout).toMatch(/Excluded \(1\):/);
      const json = JSON.parse(
        (await cli(cwd, 'inspect', '--publication', '--format', 'json')).stdout,
      ) as {
        status: string;
        documents: unknown[];
      };
      expect(json.status).toBe('published');
      expect(json.documents).toHaveLength(10);
    });

    it('validate writes nothing and returns 1 on invalid content', async () => {
      const cwd = fixture();
      const ok = await cli(cwd, 'validate');
      expect(ok.code).toBe(0);
      expect(ok.stdout).toMatch(/10 documents would be published/);
      expect(existsSync(join(cwd, 'public'))).toBe(false);
      writeFileSync(join(cwd, 'content', 'docs', 'broken.mdx'), '<Open>\n');
      const failed = await cli(cwd, 'validate');
      expect(failed.code).toBe(1);
      expect(failed.stderr).toMatch(/error MDX_SYNTAX_ERROR docs:content\/docs\/broken\.mdx:1:1/);
    });

    it('fails strict builds on warnings and leaves the previous output', async () => {
      const cwd = fixture();
      await cli(cwd, 'build');
      const manifest = readFileSync(join(cwd, 'public', 'search', 'manifest.json'), 'utf8');
      writeFileSync(
        join(cwd, 'content', 'blog', 'late.md'),
        '---\ndate: tomorrow\nslug: late\n---\n# Late',
      );
      const strict = await cli(cwd, 'build', '--strict');
      expect(strict.code).toBe(1);
      expect(strict.stderr).toMatch(/DATE_INVALID/);
      expect(strict.stdout).toMatch(/previous output was not changed/);
      expect(readFileSync(join(cwd, 'public', 'search', 'manifest.json'), 'utf8')).toBe(manifest);
    });

    it('reports configuration errors and missing artifacts with actionable messages', async () => {
      const empty = await cli(temp(), 'build');
      expect(empty.code).toBe(2);
      expect(empty.stderr).toMatch(/yoursearch init/);
      const cwd = fixture();
      const notBuilt = await cli(cwd, 'query', 'x');
      expect(notBuilt.code).toBe(1);
      expect(notBuilt.stderr).toMatch(/run `yoursearch build` first/);
      writeFileSync(join(cwd, 'yoursearch.config.json'), '{"sources": [], "outDir": "../escape"}');
      const invalid = await cli(cwd, 'build');
      expect(invalid.code).toBe(2);
      expect(invalid.stderr).toMatch(/CONFIG_/);
      const built = fixture();
      await cli(built, 'build');
      const filter = await cli(built, 'query', 'x', '--filter', 'novalue');
      expect(filter.code).toBe(2);
      expect(filter.stderr).toMatch(/field=value/);
      expect((await cli(built, 'query', 'x', '--limit', 'ten')).stderr).toMatch(/--limit/);
      const unfilterable = await cli(built, 'query', 'x', '--filter', 'language=en');
      expect(unfilterable.code).toBe(2);
      expect(unfilterable.stderr).toMatch(/QUERY_INVALID/);
    });
  });

  describe('code configuration and custom adapters', () => {
    const adapter = `
      const notes = {
        name: 'notes',
        version: '1.0.0',
        capabilities: ['filesystem'],
        parseOptions: (raw) => raw,
        async *load(context) {
          const text = new TextDecoder().decode(await context.fs.readFile('NOTES.txt', { maxBytes: 1000 }));
          for (const [i, line] of text.split('\\n').filter(Boolean).entries()) {
            yield { id: 'notes:' + i, title: line, content: line, url: '/notes/' + i, source: { location: 'NOTES.txt', format: 'text' } };
          }
        },
      };
      export default { outDir: 'out', sources: [{ id: 'notes', adapter: 'notes' }], adapters: [notes] };
    `;

    it('refuses to execute a code configuration without --allow-code-config', async () => {
      const cwd = temp();
      writeFileSync(
        join(cwd, 'yoursearch.config.mjs'),
        `globalThis.__ysCliRan = true;\n${adapter}`,
      );
      const refused = await cli(cwd, 'build');
      expect(refused.code).toBe(2);
      expect(refused.stderr).toMatch(/--allow-code-config/);
      expect((globalThis as { __ysCliRan?: boolean }).__ysCliRan).toBeUndefined();
    });

    it('builds with a custom adapter when code configuration is allowed, warning first', async () => {
      const cwd = temp();
      writeFileSync(join(cwd, 'yoursearch.config.mjs'), adapter);
      writeFileSync(join(cwd, 'NOTES.txt'), 'first note\nsecond note\n');
      const result = await cli(cwd, 'build', '--allow-code-config');
      expect(result.code).toBe(0);
      expect(result.stderr).toMatch(/warning: executing the code configuration .*not sandboxed/s);
      const query = await cli(cwd, 'query', 'second', '--allow-code-config');
      expect(query.stdout).toContain('**second** note');
    });
  });
});
