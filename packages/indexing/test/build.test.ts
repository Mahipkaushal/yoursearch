import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { build, openIndexFromDirectory, readBuildReport, validate } from '../src/index.ts';
import {
  cleanup,
  configFor,
  copyProject,
  load,
  REPO_ROOT,
  registry,
  snapshotDir,
  tempDir,
  writeFiles,
} from './helpers.ts';

afterEach(cleanup);

const ADVERSARIAL = join(REPO_ROOT, 'fixtures', 'project-adversarial');

describe('build: mixed fixture project', () => {
  it('publishes the documents and reports exactly what is public', async () => {
    const root = copyProject();
    const result = await build({ config: await load(root), adapters: registry });
    expect(result.ok).toBe(true);
    expect(result.status).toBe('published');
    expect(result.buildId).toMatch(/^[0-9a-f]{64}$/);
    const publication = result.report.publication;
    expect(publication?.documents.map((d) => d.id)).toEqual([
      'blog:2026-03-01-hello-world',
      'blog:2026-04-10-search-tips',
      'docs:guides/configuration',
      'docs:guides/install',
      'docs:index',
      'docs:reference/Zeta-Notes',
      'docs:reference/café-api',
      'projects:note-indexer',
      'projects:pixel-garden',
      'projects:tide-tables',
    ]);
    expect(publication?.excluded).toEqual([
      {
        sourceId: 'blog',
        location: 'content/blog/wip-draft.md',
        documentId: 'blog:wip-draft',
        reason: 'DRAFT',
        message: 'draft: true',
      },
    ]);
    const tips = publication?.documents.find((d) => d.id === 'blog:2026-04-10-search-tips');
    expect(tips?.metadataKeys).toEqual(['category']);
    expect(tips?.storedFields).toHaveProperty('content');
    expect(tips?.indexedFields).toEqual(['title', 'tags', 'description', 'authors', 'content']);
    expect(publication?.totals).toMatchObject({ documents: 10, excluded: 1, truncated: 0 });
    expect(publication?.budgets.map((b) => b.status)).toEqual(['ok', 'ok', 'ok']);
    expect(Object.keys(publication?.totals.publishedBytesByField ?? {})).toContain('headings');

    // The report is written outside outDir, with project-relative locations only.
    const report = await readBuildReport(root);
    expect(report?.identity?.buildId).toBe(result.buildId);
    const reportText = readFileSync(join(root, '.yoursearch', 'build-report.json'), 'utf8');
    expect(reportText).not.toContain(root);
    expect(reportText).not.toMatch(/[A-Za-z]:\\\\/);
    expect(existsSync(join(root, 'public', 'search', 'build-report.json'))).toBe(false);

    // Draft content and the excluded MDX component never reach the artifacts.
    const out = join(root, 'public', 'search');
    const artifacts = Object.keys(snapshotDir(out))
      .map((name) => readFileSync(join(out, name), 'utf8'))
      .join('\n');
    expect(artifacts).not.toContain('This draft must never be published');
    expect(artifacts).not.toContain('Interactive demo text');
    expect(artifacts).not.toContain('content/blog');
    expect(artifacts).not.toContain(root);
  });

  it('serves the published index through the verified loader', async () => {
    const root = copyProject();
    await build({ config: await load(root), adapters: registry });
    const loaded = await openIndexFromDirectory(join(root, 'public', 'search'));
    const response = await loaded.index.search({ q: 'naive cafe', filters: { type: ['doc'] } });
    expect(response.results.map((r) => r.id)).toEqual(['docs:reference/café-api']);
    const options = await loaded.index.search({ q: 'options' }, { explain: true });
    const configuration = options.results.find((r) => r.id === 'docs:guides/configuration');
    expect(configuration?.bestHeading).toEqual({
      text: 'Options',
      anchor: 'options',
      url: '/docs/guides/configuration#options',
    });
  });

  it('validate runs the whole pipeline but writes nothing', async () => {
    const root = copyProject();
    const result = await validate({ config: await load(root), adapters: registry });
    expect(result.ok).toBe(true);
    expect(result.status).toBe('validated');
    expect(result.report.publication?.totals.documents).toBe(10);
    expect(existsSync(join(root, 'public'))).toBe(false);
    expect(existsSync(join(root, '.yoursearch'))).toBe(false);
  });
});

describe('build: adversarial inputs (SECURITY_AND_PERFORMANCE 2.4, 3.1)', () => {
  it('excludes hostile files with reasons, never executes or pollutes, and publishes the rest', async () => {
    const root = copyProject(ADVERSARIAL);
    writeFiles(root, {
      // Over the 2 MiB Markdown limit.
      'content/oversized.md': `# Big\n\n${'lorem ipsum '.repeat(200_000)}`,
      // Pathological nesting: far deeper than the 256-level AST limit.
      'content/deep.md': `${'> '.repeat(4000)}too deep\n\nShallow text survives.\n`,
    });
    const result = await build({ config: await load(root), adapters: registry });
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(result.ok).toBe(true);
    const publication = result.report.publication;
    expect(publication?.documents.map((d) => d.id).sort()).toEqual([
      'json:bom#/0',
      'json:records#/0',
      'jsonmd:records#/0',
      'md:deep',
      'md:ok',
      'mdx:script',
    ]);
    const excluded = publication?.excluded.map(
      (e) => `${e.sourceId} ${e.location}${e.pointer ?? ''} ${e.reason}`,
    );
    expect(excluded).toEqual([
      'json data/proto.json INVALID',
      'json data/records.json/1 INVALID',
      'json data/records.json/2 INVALID',
      'json data/records.json/3 INVALID',
      'json data/syntax.json INVALID',
      'jsonmd data-markdown/records.json/1 INVALID',
      'md content/binary.md NOT_TEXT',
      'md content/custom-tag.md INVALID',
      'md content/frontmatter-list.md INVALID',
      'md content/oversized.md FILE_TOO_LARGE',
      'md content/too-complex.md INVALID',
      'md content/yaml-bomb.md INVALID',
      'mdx content/expression-retries.mdx INVALID',
      'mdx content/invalid.mdx INVALID',
      'mdx content/too-complex.mdx INVALID',
    ]);
    const codes = result.report.diagnostics.map((d) => d.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'AST_DEPTH_EXCEEDED',
        'MDX_SYNTAX_ERROR',
        'JSON_FORBIDDEN_KEY',
        'MARKDOWN_TOO_COMPLEX',
      ]),
    );
    // The parsing work budget (SECURITY_AND_PERFORMANCE 2.4): Markdown, MDX, and JSON records
    // with `contentFormat: 'markdown'` are rejected with their line or JSON pointer (as warnings
    // under this project's `onInvalid: 'skip'`; the next test fails the build with 'error').
    const tooComplex = result.report.diagnostics
      .filter((d) => d.code === 'MARKDOWN_TOO_COMPLEX')
      .map(
        (d) =>
          `${d.level} ${d.location}${d.pointer ?? ''}${d.line === undefined ? '' : `:${String(d.line)}`}`,
      )
      .sort();
    // expression-retries.mdx passes the pre-parse estimate; the in-parse MDX JavaScript budget
    // rejects it at the start of its expression.
    expect(tooComplex).toEqual([
      'warning content/expression-retries.mdx:3',
      'warning content/too-complex.md:5',
      'warning content/too-complex.mdx:3',
      'warning data-markdown/records.json/1',
    ]);
    const mdxSyntax = result.report.diagnostics.find((d) => d.code === 'MDX_SYNTAX_ERROR');
    expect(mdxSyntax?.line).toEqual(expect.any(Number));

    const loaded = await openIndexFromDirectory(join(root, 'public', 'search'));
    const script = await loaded.index.search({ q: 'expressions evaluated' });
    expect(script.results[0]?.document.content).toBe('Expressions are not evaluated\nValue:');
    expect((await loaded.index.search({ q: 'alert' })).total).toBe(0);
    expect((await loaded.index.search({ q: 'shallow' })).total).toBe(1);
    expect((await loaded.index.search({ q: 'deep' })).results.map((r) => r.id)).toEqual([
      'md:deep',
    ]);
  });

  it('fails the build on invalid documents with onInvalid: error, leaving the previous output', async () => {
    const root = copyProject(ADVERSARIAL);
    const raw = JSON.parse(readFileSync(join(root, 'yoursearch.config.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    const first = await build({ config: await load(root), adapters: registry });
    expect(first.ok).toBe(true);
    const before = snapshotDir(join(root, 'public', 'search'));
    writeFileSync(
      join(root, 'yoursearch.config.json'),
      JSON.stringify({ ...raw, onInvalid: 'error' }),
    );
    const second = await build({ config: await load(root), adapters: registry });
    expect(second.ok).toBe(false);
    expect(second.status).toBe('failed');
    expect(second.report.diagnostics.filter((d) => d.level === 'error').map((d) => d.code)).toEqual(
      expect.arrayContaining([
        'MDX_SYNTAX_ERROR',
        'FRONTMATTER_INVALID',
        'JSON_SYNTAX_ERROR',
        'MARKDOWN_TOO_COMPLEX',
      ]),
    );
    expect(snapshotDir(join(root, 'public', 'search'))).toEqual(before);
    expect((await readBuildReport(root))?.status).toBe('failed');
  });
});

describe('build: policies', () => {
  function project(files: Record<string, string>, extra: Record<string, unknown> = {}) {
    const root = tempDir();
    writeFiles(root, files);
    return configFor(root, {
      sources: [
        { id: 'a', adapter: 'markdown', options: { include: ['a/**/*.md'] } },
        { id: 'b', adapter: 'markdown', options: { include: ['b/**/*.md'] } },
      ],
      ...extra,
    });
  }

  it('fails on duplicate ids by default and keeps the first source with dedupe.ids: first', async () => {
    const files = {
      'a/x.md': '---\nid: same\n---\n# From A',
      'b/y.md': '---\nid: same\n---\n# From B',
    };
    const failed = await validate({ config: project(files), adapters: registry });
    expect(failed.ok).toBe(false);
    expect(failed.report.diagnostics.find((d) => d.level === 'error')?.code).toBe('DUPLICATE_ID');
    const first = await validate({
      config: project(files, { dedupe: { ids: 'first' } }),
      adapters: registry,
    });
    expect(first.ok).toBe(true);
    expect(first.report.publication?.documents.map((d) => [d.id, d.source])).toEqual([
      ['same', 'a'],
    ]);
    expect(first.report.publication?.excluded[0]).toMatchObject({
      reason: 'DUPLICATE_ID',
      sourceId: 'b',
    });
  });

  it('keeps the first document per canonical URL and warns about duplicate content', async () => {
    const result = await validate({
      config: project({
        'a/x.md': '---\npermalink: /same/\n---\n# One\nSame body.',
        'b/x.md': '---\npermalink: /same?utm_source=feed\n---\n# Two\nOther body.',
        'b/z.md': '# One\nSame body.',
      }),
      adapters: registry,
    });
    expect(result.report.publication?.documents.map((d) => d.id)).toEqual(['a:x', 'b:z']);
    expect(result.report.publication?.excluded.map((e) => e.reason)).toEqual(['DUPLICATE_URL']);
    expect(result.report.diagnostics.map((d) => d.code)).toContain('DUPLICATE_CONTENT');
  });

  it('turns warnings into errors with strict', async () => {
    const config = project({ 'a/x.md': '---\ndate: someday\n---\n# Dated' });
    expect((await validate({ config, adapters: registry })).ok).toBe(true);
    const strict = await validate({ config, adapters: registry, strict: true });
    expect(strict.ok).toBe(false);
    expect(strict.report.diagnostics.find((d) => d.code === 'DATE_INVALID')).toMatchObject({
      level: 'error',
      message: expect.stringContaining('--strict') as unknown,
    });
  });

  it('fails when an index budget is exceeded and warns above the warning threshold', async () => {
    const words = Array.from({ length: 400 }, (_, i) => `term${i}x`).join(' ');
    const files = { 'a/x.md': `# Big\n\n${words}` };
    const over = await validate({
      config: project(files, { budgets: { maxIndexRawBytes: 2000, warnIndexRawBytes: 1000 } }),
      adapters: registry,
    });
    expect(over.ok).toBe(false);
    expect(over.report.diagnostics.find((d) => d.code === 'BUDGET_EXCEEDED')?.message).toMatch(
      /store\.content/,
    );
    const warn = await validate({
      config: project(files, { budgets: { warnIndexRawBytes: 1000 } }),
      adapters: registry,
    });
    expect(warn.ok).toBe(true);
    expect(warn.report.diagnostics.find((d) => d.code === 'BUDGET_WARNING')?.level).toBe('warning');
  });

  it('reports unknown adapters, invalid adapter options, and index setting errors', async () => {
    const root = tempDir();
    const unknown = await validate({
      config: configFor(root, { sources: [{ id: 'x', adapter: 'pdf' }] }),
      adapters: registry,
    });
    expect(unknown.report.diagnostics[0]).toMatchObject({ code: 'ADAPTER_UNKNOWN', sourceId: 'x' });
    expect(unknown.report.diagnostics[0]?.message).toMatch(/json, markdown, mdx/);
    const options = await validate({
      config: configFor(root, {
        sources: [{ id: 'x', adapter: 'markdown', options: { include: [] } }],
      }),
      adapters: registry,
    });
    expect(options.report.diagnostics[0]?.code).toBe('ADAPTER_OPTIONS_INVALID');
    writeFiles(root, { 'a/x.md': '# x' });
    const settings = await validate({
      config: configFor(root, {
        sources: [{ id: 'x', adapter: 'markdown', options: { include: ['a/*.md'] } }],
        query: { maxLimit: 0 },
      }),
      adapters: registry,
    });
    expect(settings.report.diagnostics[0]?.code).toBe('INDEX_SETTINGS_INVALID');
  });

  it('enforces the per-source and total document guardrails', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 5 }, (_, i) => [`a/${i}.md`, `# Doc ${i}`]),
    );
    const perSource = await validate({
      config: project(files, { limits: { documentsPerSource: 3 } }),
      adapters: registry,
    });
    expect(perSource.report.diagnostics.map((d) => d.code)).toContain(
      'DOCUMENTS_PER_SOURCE_EXCEEDED',
    );
    const total = await validate({
      config: project(files, { limits: { documentsTotal: 4 } }),
      adapters: registry,
    });
    expect(total.report.diagnostics.map((d) => d.code)).toContain('DOCUMENTS_TOTAL_EXCEEDED');
  });
});
