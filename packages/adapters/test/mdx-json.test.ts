import { describe, expect, it } from 'vitest';

import { jsonAdapter, mdxAdapter } from '@yoursearch/adapters';

import { recordParses, run } from './helpers.ts';

describe('mdx adapter', () => {
  const opts = { include: ['content/**/*.mdx'] };

  it('drops ESM and expressions, never evaluating them, and indexes JSX children', async () => {
    const { drafts, logged } = await run(mdxAdapter, opts, {
      'content/a.mdx': [
        "import { Chart } from './chart.js'",
        "export const meta = { secret: 'do-not-index' }",
        '',
        '# Components',
        '',
        'Total: {1 + 1} items {process.exit(1)}',
        '',
        '<Callout title="Heads up" kind="warn">',
        '  Remember the **cleanup** step.',
        '</Callout>',
        '',
        '<Playground>hidden demo text</Playground>',
        '',
        'Inline <Badge>new</Badge> feature.',
      ].join('\n'),
    });
    expect(logged).toEqual([]);
    const content = drafts[0]?.content ?? '';
    expect(drafts[0]?.title).toBe('Components');
    expect(content).toContain('Remember the cleanup step.');
    expect(content).toContain('hidden demo text');
    expect(content).toContain('Inline new feature.');
    expect(content).not.toMatch(/do-not-index|import|process|1 \+ 1/);
    expect(content).not.toContain('Heads up');
  });

  it('parses deeply nested JSX without depending on the platform stack size', async () => {
    const nested = `${'<A>'.repeat(20_000)}deep${'</A>'.repeat(20_000)}\n\nshallow text`;
    const { drafts, logged } = await run(mdxAdapter, opts, { 'content/n.mdx': nested });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.content).toContain('shallow text');
    expect(logged.map((l) => l.code)).toEqual(['AST_DEPTH_EXCEEDED']);
  });

  it('rejects MDX over the parsing work budget before parsing it (MARKDOWN_TOO_COMPLEX)', async () => {
    const { drafts, logged } = await run(mdxAdapter, opts, {
      'content/emphasis.mdx': `${'*a '.repeat(4000)}x${' a*'.repeat(4000)}`,
      'content/braces.mdx': `${'{'.repeat(4000)}1${'}'.repeat(4000)}`,
      'content/fine.mdx': '# Fine\n\n<Callout>Still indexed.</Callout>',
    });
    expect(drafts.map((d) => d.title)).toEqual(['Fine']);
    expect(logged.map((l) => [l.level, l.code, l.location])).toEqual([
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/braces.mdx'],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/emphasis.mdx'],
    ]);
    expect(logged[0]?.message).toContain('mdxExpressions');
  });

  it('rejects MDX with many short blocks before parsing it (lower blockWork limit than Markdown)', async () => {
    const { drafts, logged } = await run(mdxAdapter, opts, {
      'content/list.mdx': '- a list item\n'.repeat(100_000),
      'content/paragraphs.mdx': 'A short paragraph.\n\n'.repeat(100_000),
      'content/fine.mdx': `# Fine\n\n${'A short paragraph.\n\n'.repeat(1000)}`,
    });
    expect(drafts.map((d) => d.title)).toEqual(['Fine']);
    expect(logged.map((l) => [l.code, l.location])).toEqual([
      ['MARKDOWN_TOO_COMPLEX', 'content/list.mdx'],
      ['MARKDOWN_TOO_COMPLEX', 'content/paragraphs.mdx'],
    ]);
    expect(logged[0]?.message).toContain('fixed limit 3000000');
  }, 20_000);

  it('excludes listed components and indexes listed string attributes', async () => {
    const { drafts } = await run(
      mdxAdapter,
      {
        ...opts,
        jsx: { excludeComponents: ['Playground'], indexAttributes: { Callout: ['title'] } },
      },
      {
        'content/a.mdx':
          '<Callout title="Heads up" kind={x}>Body</Callout>\n\n<Playground>hidden demo text</Playground>',
      },
    );
    const content = drafts[0]?.content ?? '';
    expect(content).toContain('Heads up');
    expect(content).toContain('Body');
    expect(content).not.toContain('hidden demo text');
  });

  it('reports MDX syntax errors as invalid documents with line and column', async () => {
    const { drafts, logged } = await run(mdxAdapter, opts, {
      'content/bad.mdx': '# Title\n\nSome text\n\n<Callout>unclosed\n',
      'content/good.mdx': '# Fine',
    });
    expect(drafts.map((d) => d.title)).toEqual(['Fine']);
    expect(logged).toEqual([
      expect.objectContaining({
        level: 'invalid',
        code: 'MDX_SYNTAX_ERROR',
        location: 'content/bad.mdx',
        line: expect.any(Number) as unknown,
        column: expect.any(Number) as unknown,
      }),
    ]);
  });

  it('drops script and style elements written as JSX, like raw HTML in Markdown', async () => {
    const { drafts } = await run(mdxAdapter, opts, {
      'content/s.mdx':
        "Visible text.\n\n<script>alert('x')</script>\n\n<style>{`p { color: red }`}</style>\n\nInline <script>leak()</script> end.",
    });
    const content = drafts[0]?.content ?? '';
    expect(content).toContain('Visible text.');
    expect(content).not.toMatch(/alert|leak|color/);
  });

  it('takes the line from the message when the parser gives no position object', async () => {
    const { logged } = await run(mdxAdapter, opts, {
      'content/bad.mdx': '# Broken MDX\n\n<Callout>\n  This element is never closed.\n',
    });
    expect(logged[0]).toMatchObject({ code: 'MDX_SYNTAX_ERROR', line: 3, column: 1 });
  });

  it('ignores files with other extensions', async () => {
    const { drafts } = await run(
      mdxAdapter,
      { include: ['content/**/*'] },
      {
        'content/a.md': '# md',
        'content/b.mdx': '# mdx',
      },
    );
    expect(drafts.map((d) => d.source.format)).toEqual(['mdx']);
  });
});

describe('json adapter', () => {
  const projects = {
    projects: [
      {
        slug: 'edge search',
        name: 'Edge Search',
        summary: 'Static search.',
        body: '**Fast** and `small`.',
        stack: ['typescript', 'wasm'],
        team: [{ name: 'Ada' }, { name: 'Lin', url: 'https://lin.dev' }],
        startedAt: '2025-01-02',
        category: 'tools',
        github: { stars: 42 },
        secret: 'unmapped and never indexed',
      },
      { slug: 'second', name: 'Second', archived: true },
    ],
  };
  const map = {
    id: 'slug',
    title: 'name',
    description: 'summary',
    content: ['summary', 'body'],
    url: '/projects/{slug}',
    tags: 'stack',
    authors: 'team[].name',
    publishedAt: 'startedAt',
    draft: 'archived',
    metadata: { category: 'category', stars: 'github.stars' },
  };

  it('maps records to drafts with pointers, prefixed ids, and encoded url templates', async () => {
    const { drafts, logged } = await run(
      jsonAdapter,
      { include: ['data/projects.json'], records: 'projects', map },
      { 'data/projects.json': JSON.stringify(projects) },
    );
    expect(logged).toEqual([]);
    expect(drafts[0]).toEqual({
      id: 'src:edge search',
      title: 'Edge Search',
      description: 'Static search.',
      content: 'Static search.\n**Fast** and `small`.',
      url: '/projects/edge%20search',
      tags: ['typescript', 'wasm'],
      authors: ['Ada', 'Lin'],
      publishedAt: '2025-01-02',
      metadata: expect.objectContaining({ category: 'tools', stars: 42 }) as unknown,
      source: { location: 'data/projects.json', format: 'json', pointer: '/projects/0' },
    });
    expect(JSON.stringify(drafts)).not.toContain('unmapped');
    expect(drafts[1]?.draft).toBe(true);
  });

  it('runs content through Markdown when contentFormat is markdown', async () => {
    const { drafts } = await run(
      jsonAdapter,
      { include: ['data/*.json'], records: 'projects', contentFormat: 'markdown', map },
      { 'data/projects.json': JSON.stringify(projects) },
    );
    expect(drafts[0]?.content).toBe('Static search.\nFast and small.');
  });

  it('accepts a root array or a single root object, with natural ids', async () => {
    const { drafts } = await run(
      jsonAdapter,
      { include: ['data/**/*.json'], map: { title: 'name' } },
      {
        'data/list.json': '[{"name":"A"},{"name":"B"}]',
        'data/one.json': '{"name":"Solo"}',
      },
    );
    expect(drafts.map((d) => [d.id, d.source.pointer])).toEqual([
      ['src:list#/0', '/0'],
      ['src:list#/1', '/1'],
      ['src:one', undefined],
    ]);
  });

  it('reports invalid records and files without stopping the source', async () => {
    const { drafts, logged } = await run(
      jsonAdapter,
      { include: ['d/*.json'], map: { title: 'name', tags: 'tags' } },
      {
        'd/a.json': '[{"name":"ok"}, 7, {"name":{"x":1}}, {"name":"t","tags":{"a":1}}, {"nope":1}]',
        'd/b.json': '{"name": "broken",',
        'd/c.json': '{"name":"proto","__proto__":{"polluted":true}}',
        'd/d.json': '{"name":"ctor","nested":{"constructor":1}}',
      },
    );
    expect(drafts.map((d) => d.title)).toEqual(['ok']);
    expect(logged.map((l) => [l.code, l.location, l.pointer])).toEqual([
      ['JSON_RECORD_INVALID', 'd/a.json', '/1'],
      ['JSON_RECORD_INVALID', 'd/a.json', '/2'],
      ['JSON_RECORD_INVALID', 'd/a.json', '/3'],
      ['JSON_RECORD_INVALID', 'd/a.json', '/4'],
      ['JSON_SYNTAX_ERROR', 'd/b.json', undefined],
      ['JSON_FORBIDDEN_KEY', 'd/c.json', undefined],
      ['JSON_FORBIDDEN_KEY', 'd/d.json', undefined],
    ]);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('rejects a record whose Markdown text is over the parsing work budget, keeping the others', async () => {
    const emphasis = `${'*a '.repeat(4000)}x${' a*'.repeat(4000)}`;
    // About four minutes in the parser; rejected before parsing.
    const lists = `${'- '.repeat(20_000)}x`;
    const { value, parsed } = await recordParses(() =>
      run(
        jsonAdapter,
        {
          include: ['d.json'],
          contentFormat: 'markdown',
          map: { title: 't', content: 'body', code: 'snippet' },
        },
        {
          'd.json': JSON.stringify([
            { t: 'ok', body: 'Some *emphasis* and a [link](/x).' },
            { t: 'bad content', body: emphasis },
            { t: 'bad code', body: 'fine', snippet: lists },
          ]),
        },
      ),
    );
    // Neither hostile text reached the parser; the fields next to them did.
    expect(parsed).toEqual(['Some *emphasis* and a [link](/x).', 'fine']);
    const { drafts, logged } = value;
    expect(drafts.map((d) => [d.title, d.content])).toEqual([['ok', 'Some emphasis and a link.']]);
    expect(logged.map((l) => [l.level, l.code, l.location, l.pointer])).toEqual([
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'd.json', '/1'],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'd.json', '/2'],
    ]);
    expect(logged[0]?.message).toMatch(/^content \(body\): too much parsing work estimated for /);
    expect(logged[1]?.message).toMatch(/^code \(snippet\): .*listNesting/);

    // contentFormat 'text' never parses Markdown, so the same text is accepted unchanged.
    const asText = await run(
      jsonAdapter,
      { include: ['d.json'], map: { title: 't', content: 'body' } },
      { 'd.json': JSON.stringify([{ t: 'plain', body: emphasis }]) },
    );
    expect(asText.logged).toEqual([]);
    expect(asText.drafts[0]?.content).toBe(emphasis);
  }, 20_000);

  it('fails the source when a file has more records than allowed', async () => {
    const { drafts, logged } = await run(
      jsonAdapter,
      { include: ['d.json'], map: { title: 'n' } },
      { 'd.json': JSON.stringify(Array.from({ length: 5 }, (_, i) => ({ n: `r${i}` }))) },
      { jsonRecordsPerFile: 3 },
    );
    expect(drafts).toEqual([]);
    expect(logged[0]).toEqual(
      expect.objectContaining({ level: 'error', code: 'JSON_TOO_MANY_RECORDS' }),
    );
  });

  it('rejects unsafe or malformed mapping options', () => {
    expect(() =>
      jsonAdapter.parseOptions({ include: ['a.json'], map: { title: '__proto__' } }),
    ).toThrow(/dot path/);
    expect(() =>
      jsonAdapter.parseOptions({ include: ['a.json'], map: { title: 'a..b' } }),
    ).toThrow();
    expect(() => jsonAdapter.parseOptions({ include: ['a.json'], map: {} })).toThrow(/title/);
    expect(() =>
      jsonAdapter.parseOptions({
        include: ['a.json'],
        records: 'constructor',
        map: { title: 't' },
      }),
    ).toThrow();
  });

  it('rejects url templates with unsafe placeholders per record', async () => {
    const { logged } = await run(
      jsonAdapter,
      { include: ['a.json'], map: { title: 't', url: '/x/{constructor}' } },
      { 'a.json': '{"t":"x"}' },
    );
    expect(logged[0]?.code).toBe('JSON_RECORD_INVALID');
  });
});
