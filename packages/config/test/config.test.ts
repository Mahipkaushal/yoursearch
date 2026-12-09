import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ConfigError,
  configJsonSchema,
  DEFAULT_LIMITS,
  defineConfig,
  loadConfig,
  normalizeProjectPath,
  resolveConfig,
} from '@yoursearch/config';
import type { ContentAdapter } from '@yoursearch/core';

const ROOT = resolve(tmpdir(), 'ys-config-root');
const minimal = { sources: [{ id: 'docs', adapter: 'markdown' }] };

function configError(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error('expected a ConfigError');
}

async function asyncConfigError(promise: Promise<unknown>): Promise<ConfigError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error('expected a ConfigError');
}

const dirs: string[] = [];
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'ys-config-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('resolveConfig', () => {
  it('applies documented defaults', () => {
    const config = resolveConfig(minimal, { projectRoot: ROOT });
    expect(config.outDir).toBe('public/yoursearch');
    expect(config.onInvalid).toBe('error');
    expect(config.includeDrafts).toBe(false);
    expect(config.dedupe).toEqual({ ids: 'error', urls: 'first', content: 'warn' });
    expect(config.limits).toEqual(DEFAULT_LIMITS);
    expect(config.budgets.maxIndexRawBytes).toBe(25 * 1024 * 1024);
    expect(config.budgets.maxIndexTransferBytes).toBe(5 * 1024 * 1024);
    expect(config.sources).toEqual([
      { id: 'docs', adapter: 'markdown', onInvalid: 'error', options: {} },
    ]);
    expect(config.index).toEqual({});
    expect(config.warnings).toEqual([]);
  });

  it('passes index settings through without undefined keys', () => {
    const config = resolveConfig(
      {
        ...minimal,
        filters: ['type', 'tags'],
        store: { content: 'none' },
        ranking: { typeBoost: { doc: 1.2 }, recency: null },
      },
      { projectRoot: ROOT },
    );
    expect(config.index).toEqual({
      filters: ['type', 'tags'],
      store: { content: 'none' },
      ranking: { typeBoost: { doc: 1.2 }, recency: null },
    });
  });

  it('rejects unknown keys, wrong types, and missing sources with every issue listed', () => {
    const error = configError(() =>
      resolveConfig({ sources: [], outdir: 'x', store: { content: 'all' } }, { projectRoot: ROOT }),
    );
    expect(error.code).toBe('CONFIG_INVALID');
    const paths = error.issues.map((i) => i.path);
    expect(paths).toContain('sources');
    expect(paths).toContain('store.content');
    expect(error.message).toMatch(/outdir/);
  });

  it('rejects invalid source ids, adapter names, and duplicate ids', () => {
    const error = configError(() =>
      resolveConfig(
        {
          sources: [
            { id: 'a b', adapter: 'markdown' },
            { id: 'docs', adapter: 'Markdown' },
            { id: 'docs', adapter: 'mdx' },
          ],
        },
        { projectRoot: ROOT },
      ),
    );
    expect(error.issues.map((i) => i.path)).toEqual(['sources[0].id', 'sources[1].adapter']);
    const duplicate = configError(() =>
      resolveConfig(
        {
          sources: [
            { id: 'docs', adapter: 'markdown' },
            { id: 'docs', adapter: 'mdx' },
          ],
        },
        { projectRoot: ROOT },
      ),
    );
    expect(duplicate.issues).toEqual([
      { path: 'sources[1].id', message: 'duplicate source id docs' },
    ]);
  });

  it.each([
    ['/abs/out', /relative to the project root/],
    ['C:\\out', /relative to the project root/],
    ['\\\\server\\share', /relative to the project root/],
    ['../out', /escapes the project root/],
    ['a/../../out', /escapes the project root/],
    ['.', /must not be the project root/],
    ['./', /must not be the project root/],
    ['.yoursearch/out', /inside \.yoursearch/],
    ['.git/out', /inside \.git/],
    ['node_modules/x', /node_modules/],
  ])('confines outDir %j', (outDir, message) => {
    const error = configError(() => resolveConfig({ ...minimal, outDir }, { projectRoot: ROOT }));
    expect(error.message).toMatch(message);
  });

  it('normalizes backslashes, ./ and confined .. in paths', () => {
    expect(
      resolveConfig({ ...minimal, outDir: '.\\public\\search\\' }, { projectRoot: ROOT }).outDir,
    ).toBe('public/search');
    expect(normalizeProjectPath('a/./b/../c', 'p')).toBe('a/c');
    expect(normalizeProjectPath('cafe\u0301', 'p')).toBe('caf\u00e9');
  });

  it('enforces hard ceilings unless unsafe limits are allowed', () => {
    const raw = { ...minimal, limits: { markdownFileBytes: 64 * 1024 * 1024 } };
    const error = configError(() => resolveConfig(raw, { projectRoot: ROOT }));
    expect(error.issues[0]?.path).toBe('limits.markdownFileBytes');
    expect(error.message).toMatch(/--allow-unsafe-limits/);
    const allowed = resolveConfig(raw, { projectRoot: ROOT, allowUnsafeLimits: true });
    expect(allowed.limits.markdownFileBytes).toBe(64 * 1024 * 1024);
    expect(allowed.warnings).toEqual([
      expect.objectContaining({ code: 'CONFIG_UNSAFE_LIMIT', level: 'info' }),
    ]);
    // Raising a limit below its ceiling needs no flag.
    expect(
      resolveConfig(
        { ...minimal, limits: { markdownFileBytes: 8 * 1024 * 1024 } },
        { projectRoot: ROOT },
      ).warnings,
    ).toEqual([]);
  });

  it('warns about allowHttp, downgraded to info when confirmed by the CLI flag', () => {
    const raw = { ...minimal, site: { allowHttp: true, baseUrl: 'http://example.dev/docs/' } };
    expect(resolveConfig(raw, { projectRoot: ROOT }).warnings[0]?.level).toBe('warning');
    const confirmed = resolveConfig(raw, { projectRoot: ROOT, allowHttp: true });
    expect(confirmed.warnings[0]?.level).toBe('info');
    expect(confirmed.site.baseUrl).toBe('http://example.dev/docs');
  });

  it.each([
    ['http://example.dev', /https/],
    ['https://user:pw@example.dev', /credentials/],
    ['https://example.dev/?a=1', /query or fragment/],
    ['not a url', /absolute URL/],
  ])('rejects site.baseUrl %j', (baseUrl, message) => {
    const error = configError(() =>
      resolveConfig({ ...minimal, site: { baseUrl } }, { projectRoot: ROOT }),
    );
    expect(error.message).toMatch(message);
  });

  it('rejects budgets whose warning threshold exceeds the hard budget', () => {
    const error = configError(() =>
      resolveConfig(
        { ...minimal, budgets: { warnIndexRawBytes: 30 * 1024 * 1024 } },
        { projectRoot: ROOT },
      ),
    );
    expect(error.issues[0]?.path).toBe('budgets.warnIndexRawBytes');
  });

  it('accepts structurally valid custom adapters and rejects malformed ones', () => {
    const adapter: ContentAdapter = {
      name: 'changelog',
      version: '1.0.0',
      capabilities: ['filesystem'],
      parseOptions: (raw) => raw,
      load: async function* () {
        // no documents
      },
    };
    const config = resolveConfig(defineConfig({ ...minimal, adapters: [adapter] }), {
      projectRoot: ROOT,
    });
    expect(config.adapters).toEqual([adapter]);
    const error = configError(() =>
      resolveConfig(
        { ...minimal, adapters: [{ name: 'x' }, adapter, adapter] },
        { projectRoot: ROOT },
      ),
    );
    expect(error.issues.map((i) => i.path)).toEqual(['adapters[0]', 'adapters[2]']);
  });
});

describe('loadConfig', () => {
  const json = JSON.stringify(minimal);

  it('loads yoursearch.config.json and uses its directory as the project root', async () => {
    const dir = project({ 'yoursearch.config.json': `\uFEFF${json}` });
    const config = await loadConfig({ cwd: dir });
    expect(config.configFile.kind).toBe('json');
    expect(config.sources[0]?.id).toBe('docs');
    const nested = await loadConfig({ cwd: tmpdir(), file: join(dir, 'yoursearch.config.json') });
    expect(nested.projectRoot).toBe(config.projectRoot);
  });

  it('reports a missing configuration with a hint', async () => {
    const error = await asyncConfigError(loadConfig({ cwd: project({}) }));
    expect(error.code).toBe('CONFIG_NOT_FOUND');
    expect(error.message).toMatch(/yoursearch init/);
  });

  it('never executes a code configuration without allowCodeConfig', async () => {
    const dir = project({
      'yoursearch.config.mjs': `globalThis.__ysExecuted = true; export default ${json};`,
    });
    const error = await asyncConfigError(loadConfig({ cwd: dir }));
    expect(error.code).toBe('CONFIG_CODE_NOT_ALLOWED');
    expect(error.message).toMatch(/--allow-code-config/);
    expect((globalThis as { __ysExecuted?: boolean }).__ysExecuted).toBeUndefined();
  });

  it('executes a code configuration only with allowCodeConfig, announcing it first', async () => {
    const dir = project({
      'yoursearch.config.mjs': `export default { ...${json}, adapters: [{ name: 'custom', version: '1', capabilities: [], parseOptions: (r) => r, load: async function* () {} }] };`,
    });
    const beforeExecute = vi.fn();
    const config = await loadConfig({ cwd: dir, allowCodeConfig: true, beforeExecute });
    expect(beforeExecute).toHaveBeenCalledWith(join(dir, 'yoursearch.config.mjs'));
    expect(config.configFile.kind).toBe('code');
    expect(config.adapters.map((a) => a.name)).toEqual(['custom']);
    expect(config.warnings[0]?.code).toBe('CONFIG_CODE_EXECUTED');
  });

  it('loads TypeScript configurations through Node type stripping', async () => {
    const dir = project({
      'yoursearch.config.ts': `const outDir: string = 'site/search';\nexport default { outDir, ...${json} };\n`,
    });
    const config = await loadConfig({ cwd: dir, allowCodeConfig: true });
    expect(config.outDir).toBe('site/search');
  });

  it('refuses to choose between several configuration files', async () => {
    const dir = project({
      'yoursearch.config.json': json,
      'yoursearch.config.ts': 'export default {}',
    });
    const error = await asyncConfigError(loadConfig({ cwd: dir, allowCodeConfig: true }));
    expect(error.code).toBe('CONFIG_AMBIGUOUS');
  });

  it('does not fall back to a code configuration when the JSON one is invalid', async () => {
    const dir = project({
      'yoursearch.config.json': '{ "sources": [',
      'other/yoursearch.config.ts': '',
    });
    const error = await asyncConfigError(loadConfig({ cwd: dir, allowCodeConfig: true }));
    expect(error.code).toBe('CONFIG_UNREADABLE');
    expect(error.message).toMatch(/not valid JSON/);
  });

  it('rejects prototype keys and adapters in JSON configurations', async () => {
    const proto = project({
      'yoursearch.config.json':
        '{"sources":[{"id":"d","adapter":"json","options":{"__proto__":{"x":1}}}]}',
    });
    expect((await asyncConfigError(loadConfig({ cwd: proto }))).message).toMatch(/__proto__/);
    const adapters = project({
      'yoursearch.config.json': JSON.stringify({ ...minimal, adapters: [] }),
    });
    expect((await asyncConfigError(loadConfig({ cwd: adapters }))).message).toMatch(
      /code configuration/,
    );
  });

  it('rejects an outDir that leaves the project through a symbolic link', async (ctx) => {
    const outside = project({});
    const dir = project({
      'yoursearch.config.json': JSON.stringify({ ...minimal, outDir: 'linked/out' }),
    });
    try {
      symlinkSync(outside, join(dir, 'linked'), 'junction');
    } catch {
      ctx.skip();
    }
    const error = await asyncConfigError(loadConfig({ cwd: dir }));
    expect(error.code).toBe('CONFIG_PATH_INVALID');
  });
});

describe('configJsonSchema', () => {
  it('matches the committed schema file (run `pnpm config-schema` after schema changes)', () => {
    const committed: unknown = JSON.parse(
      readFileSync(new URL('../schema/yoursearch.config.schema.json', import.meta.url), 'utf8'),
    );
    expect(committed).toEqual(configJsonSchema);
  });

  it('describes strict objects and the source list', () => {
    expect(configJsonSchema.additionalProperties).toBe(false);
    expect(configJsonSchema.required).toEqual(['sources']);
  });
});
