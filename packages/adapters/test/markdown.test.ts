import { describe, expect, it } from 'vitest';

import { builtinAdapters, markdownAdapter, mdxAdapter } from '@yoursearch/adapters';
import { markdownAdapter as markdownSubpath } from '@yoursearch/adapters/markdown';

import { recordParses, run } from './helpers.ts';

const opts = { include: ['docs/**/*.md'] };

describe('markdown adapter', () => {
  it('maps frontmatter fields and keeps the rest as metadata', async () => {
    const { drafts, logged } = await run(markdownAdapter, opts, {
      'docs/guide/install.md': [
        '---',
        'title: Install the CLI',
        'summary: How to install.',
        'tags: cli, setup',
        'author: { name: Ada, url: "https://ada.dev" }',
        'date: 2026-03-14',
        'lastmod: 2026-04-01T10:00:00+02:00',
        'lang: en-GB',
        'category: guides',
        'order: 3',
        '---',
        '',
        'Run the installer.',
      ].join('\n'),
    });
    expect(logged).toEqual([]);
    expect(drafts).toEqual([
      {
        id: 'src:guide/install',
        title: 'Install the CLI',
        description: 'How to install.',
        content: 'Run the installer.',
        url: '/guide/install',
        tags: ['cli', 'setup'],
        headings: [],
        authors: [{ name: 'Ada', url: 'https://ada.dev' }],
        publishedAt: '2026-03-14',
        modifiedAt: '2026-04-01T10:00:00+02:00',
        language: 'en-GB',
        metadata: expect.objectContaining({ category: 'guides', order: 3 }) as unknown,
        source: { location: 'docs/guide/install.md', format: 'markdown' },
      },
    ]);
  });

  it('uses the first depth-1 heading as the title and slugs headings like rehype-slug', async () => {
    const { drafts } = await run(markdownAdapter, opts, {
      'docs/a.md': '# Usage\n\nIntro text.\n\n## Usage\n\n## Usage\n\n### `useEffect` cleanup',
    });
    const [draft] = drafts;
    expect(draft?.title).toBe('Usage');
    // The title heading took `usage`, so the later ones are `usage-1` and `usage-2`,
    // exactly as rehype-slug renders the page.
    expect(draft?.headings).toEqual([
      { depth: 2, text: 'Usage', anchor: 'usage-1' },
      { depth: 2, text: 'Usage', anchor: 'usage-2' },
      { depth: 3, text: 'useEffect cleanup', anchor: 'useeffect-cleanup' },
    ]);
    expect(draft?.description).toBe('Intro text.');
  });

  it('falls back to the file name, or the directory name for index files', async () => {
    const { drafts } = await run(markdownAdapter, opts, {
      'docs/plain-notes.md': 'No heading.',
      'docs/guide/index.md': 'Guide home.',
    });
    expect(drafts.map((d) => [d.title, d.url])).toEqual([
      ['guide', '/guide'],
      ['plain-notes', '/plain-notes'],
    ]);
  });

  it('separates fenced code from prose, keeping inline code in the prose', async () => {
    const markdown = 'Call `useEffect` here.\n\n```js\nconst a = 1;\n```';
    const field = await run(markdownAdapter, opts, { 'docs/c.md': markdown });
    expect(field.drafts[0]?.content).toBe('Call useEffect here.');
    expect(field.drafts[0]?.code).toBe('const a = 1;');
    const folded = await run(
      markdownAdapter,
      { ...opts, code: 'content' },
      { 'docs/c.md': markdown },
    );
    expect(folded.drafts[0]?.content).toBe('Call useEffect here.\nconst a = 1;');
    expect(folded.drafts[0]?.code).toBeUndefined();
    const dropped = await run(
      markdownAdapter,
      { ...opts, code: 'drop' },
      { 'docs/c.md': markdown },
    );
    expect(dropped.drafts[0]?.code).toBeUndefined();
  });

  it('drops inline script and style elements inside a paragraph', async () => {
    const { drafts } = await run(markdownAdapter, opts, {
      'docs/i.md':
        'Before <script>steal(document.cookie)</script> middle <STYLE>p{}</STYLE> after <span>kept</span>.',
    });
    expect(drafts[0]?.content).toBe('Before  middle  after kept.');
  });

  it('reduces raw HTML and GFM tables to text and drops scripts', async () => {
    const { drafts } = await run(markdownAdapter, opts, {
      'docs/h.md': [
        '<div class="note"><p>Hello <b>world</b></p><script>alert(1)</script><style>p{}</style></div>',
        '',
        '| Name | Value |',
        '| ---- | ----- |',
        '| a    | b     |',
      ].join('\n'),
    });
    const content = drafts[0]?.content ?? '';
    expect(content).toContain('Hello world');
    expect(content).not.toContain('alert');
    expect(content).not.toContain('p{}');
    expect(content).toContain('Name Value');
    expect(content).toContain('a b');
  });

  it('maps urls through base, pattern, index, trailing slash, permalink, and slug', async () => {
    const files = {
      'docs/guide/index.md': 'x',
      'docs/guide/install.md': '---\nslug: setup\n---\nx',
      'docs/special/odd name.md': '---\npermalink: /custom/place\n---\nx',
    };
    const base = await run(
      markdownAdapter,
      { ...opts, url: { base: '/docs/', trailingSlash: 'always' } },
      files,
    );
    expect(base.drafts.map((d) => d.url)).toEqual([
      '/docs/guide/',
      '/docs/guide/setup/',
      '/custom/place',
    ]);
    const pattern = await run(
      markdownAdapter,
      { ...opts, url: { pattern: '/blog/{slug}', index: 'keep' } },
      files,
    );
    expect(pattern.drafts.map((d) => d.url)).toEqual([
      '/blog/index',
      '/blog/setup',
      '/custom/place',
    ]);
    const encoded = await run(markdownAdapter, opts, { 'docs/special/odd name.md': 'x' });
    expect(encoded.drafts[0]?.url).toBe('/special/odd%20name');
  });

  it('reads fields from configured frontmatter aliases', async () => {
    const { drafts } = await run(
      markdownAdapter,
      { ...opts, frontmatter: { title: 'heading', tags: 'categories' } },
      {
        'docs/a.md':
          '---\nheading: Aliased\ntitle: Ignored\ncategories: [x, y]\ntags: [z]\n---\nbody',
      },
    );
    expect(drafts[0]?.title).toBe('Aliased');
    expect(drafts[0]?.tags).toEqual(['x', 'y']);
    // `title` and `tags` are not consumed when aliased away, so they stay metadata.
    expect(drafts[0]?.metadata).toEqual(expect.objectContaining({ title: 'Ignored', tags: ['z'] }));
  });

  it('marks drafts and uses an explicit id', async () => {
    const { drafts } = await run(markdownAdapter, opts, {
      'docs/a.md': '---\nid: fixed-id\ndraft: true\n---\nbody',
    });
    expect(drafts[0]?.id).toBe('fixed-id');
    expect(drafts[0]?.draft).toBe(true);
  });

  it('truncates a description taken from the first paragraph to 300 characters', async () => {
    const paragraph = Array.from({ length: 100 }, (_, i) => `word${i}`).join(' ');
    const { drafts } = await run(markdownAdapter, opts, { 'docs/a.md': paragraph });
    const description = drafts[0]?.description ?? '';
    expect(Array.from(description).length).toBeLessThanOrEqual(300);
    expect(description.endsWith('…')).toBe(true);
    // Cut at a word boundary: the text before the ellipsis is a whole word.
    expect(description).toMatch(/ word\d+…$/);
  });

  it('ignores frontmatter fields of the wrong type with a warning', async () => {
    const { drafts, logged } = await run(markdownAdapter, opts, {
      'docs/a.md': '---\ntitle: { nested: true }\ntags: { a: 1 }\n---\n# Heading\n',
    });
    expect(drafts[0]?.title).toBe('Heading');
    expect(logged.map((l) => l.code)).toEqual([
      'FRONTMATTER_FIELD_INVALID',
      'FRONTMATTER_FIELD_INVALID',
    ]);
  });

  it('is exported from the package root, the subpath, and the builtin list', () => {
    expect(markdownSubpath).toBe(markdownAdapter);
    expect(builtinAdapters.map((a) => a.name)).toEqual(['json', 'markdown', 'mdx']);
    expect(markdownAdapter.capabilities).toEqual(['filesystem']);
    expect(mdxAdapter.version).toBe(markdownAdapter.version);
  });

  it('rejects invalid options with readable messages', () => {
    expect(() => markdownAdapter.parseOptions({})).toThrow(/include/);
    expect(() => markdownAdapter.parseOptions({ include: ['a'], unknown: 1 })).toThrow(/unknown/i);
    expect(() => markdownAdapter.parseOptions({ include: ['a'], code: 'inline' })).toThrow(/code/);
  });
});

describe('markdown adapter: hostile input', () => {
  it('skips binary files', async () => {
    const binary = new Uint8Array([0x23, 0x20, 0x41, 0x00, 0x01, 0x02]);
    const { drafts, logged } = await run(markdownAdapter, opts, { 'docs/bin.md': binary });
    expect(drafts).toEqual([]);
    expect(logged).toEqual([
      expect.objectContaining({ level: 'skip', reason: 'NOT_TEXT', location: 'docs/bin.md' }),
    ]);
  });

  it('skips files over the size limit before reading them', async () => {
    const { drafts, logged } = await run(
      markdownAdapter,
      opts,
      { 'docs/big.md': 'x'.repeat(2000) },
      { markdownFileBytes: 1000 },
    );
    expect(drafts).toEqual([]);
    expect(logged[0]).toEqual(expect.objectContaining({ level: 'skip', reason: 'FILE_TOO_LARGE' }));
  });

  it('decodes invalid UTF-8 with replacement characters and a warning', async () => {
    const bytes = new Uint8Array([0x48, 0x69, 0x20, 0xff, 0xfe, 0x21]);
    const { drafts, logged } = await run(markdownAdapter, opts, { 'docs/u.md': bytes });
    expect(drafts[0]?.content).toBe('Hi ��!');
    expect(logged[0]).toEqual(expect.objectContaining({ level: 'warn', code: 'INVALID_UTF8' }));
  });

  it('rejects YAML alias bombs', async () => {
    const bomb = [
      '---',
      'a: &a [x, x, x, x, x, x, x, x, x]',
      'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]',
      'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]',
      'd: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c]',
      'e: [*d, *d, *d, *d, *d, *d, *d, *d, *d]',
      '---',
      'body',
    ].join('\n');
    const { drafts, logged } = await run(markdownAdapter, opts, { 'docs/bomb.md': bomb });
    expect(drafts).toEqual([]);
    expect(logged[0]).toEqual(
      expect.objectContaining({ level: 'invalid', code: 'FRONTMATTER_INVALID' }),
    );
  });

  it('rejects oversized frontmatter, custom tags, and non-mapping frontmatter', async () => {
    const large = await run(
      markdownAdapter,
      opts,
      { 'docs/a.md': `---\nx: ${'y'.repeat(200)}\n---\nbody` },
      { frontmatterBytes: 100 },
    );
    expect(large.logged[0]?.code).toBe('FRONTMATTER_TOO_LARGE');
    const tagged = await run(markdownAdapter, opts, {
      'docs/a.md': '---\nx: !!js/function "f"\n---\nbody',
    });
    expect(tagged.logged[0]?.code).toBe('FRONTMATTER_INVALID');
    const list = await run(markdownAdapter, opts, { 'docs/a.md': '---\n- a\n- b\n---\nbody' });
    expect(list.logged[0]).toEqual(
      expect.objectContaining({
        code: 'FRONTMATTER_INVALID',
        message: 'frontmatter must be a mapping',
      }),
    );
  });

  it('survives pathological nesting and drops content below the depth limit', async () => {
    const nested = `${'> '.repeat(5000)}deep text\n\nshallow text`;
    const { drafts, logged } = await run(markdownAdapter, opts, { 'docs/n.md': nested });
    expect(drafts[0]?.content).toContain('shallow text');
    expect(drafts[0]?.content).not.toContain('deep text');
    expect(logged).toContainEqual(expect.objectContaining({ code: 'AST_DEPTH_EXCEEDED' }));
    const lists = `${Array.from({ length: 3000 }, (_, i) => `${'  '.repeat(i)}- item`).join('\n')}\n`;
    await expect(run(markdownAdapter, opts, { 'docs/l.md': lists })).resolves.toBeDefined();
  });

  // remark-gfm's literal-autolink tree transform recursed once per nesting level, so the
  // depth at which parsing overflowed the stack differed between x64 and arm64 (TD-26 item 19).
  it('parses nesting far beyond any platform stack limit, the same on every platform', async () => {
    const nested = `${'> '.repeat(20_000)}deep text\n\nshallow text`;
    const { drafts, logged } = await run(markdownAdapter, opts, { 'docs/n.md': nested });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.content).toContain('shallow text');
    expect(logged.map((l) => l.code)).toEqual(['AST_DEPTH_EXCEEDED']);
  });

  // M5 S1 (SECURITY_AND_PERFORMANCE 2.4): 20,000 nested list markers on one line (39 KiB) take
  // about four minutes in the parser. The work estimate rejects the file before parsing.
  it('rejects a document over the parsing work budget before parsing it, keeping the others', async () => {
    const fine = '# Fine\n\nStill indexed.';
    const { value, parsed } = await recordParses(() =>
      run(markdownAdapter, opts, {
        'docs/hostile.md': `# Hostile\n\n${'- '.repeat(20_000)}x\n`,
        'docs/fine.md': fine,
      }),
    );
    // The hostile file never reached the parser; the other one did.
    expect(parsed).toEqual([fine]);
    const { drafts, logged } = value;
    expect(drafts.map((d) => d.title)).toEqual(['Fine']);
    expect(logged).toEqual([
      expect.objectContaining({
        level: 'invalid',
        code: 'MARKDOWN_TOO_COMPLEX',
        location: 'docs/hostile.md',
        line: 3,
      }),
    ]);
    expect(logged[0]?.message).toMatch(
      /^too much parsing work estimated for deeply nested lists \(listNesting estimate \d+ exceeds the fixed limit 1000000\); split the document or simplify its structure$/,
    );
  }, 20_000);

  it('rejects each audited pathological shape with MARKDOWN_TOO_COMPLEX', async () => {
    const shapes = {
      'docs/lists.md': '- item one\n- item two\n\ntext\n\n'.repeat(8000),
      'docs/emphasis.md': `${'*a '.repeat(4000)}x${' a*'.repeat(4000)}`,
      'docs/mixed.md': `${'*_'.repeat(8000)}x`,
      'docs/nested.md': Array.from({ length: 1000 }, (_, i) => `${'  '.repeat(i)}- x`).join('\n'),
      // The audited table: 8,000 columns and 21 rows, 168,000 cells.
      'docs/table.md': `| ${'a | '.repeat(8000)}\n|${'---|'.repeat(8000)}\n${`| ${'x | '.repeat(8000)}\n`.repeat(20)}`,
    };
    const { drafts, logged } = await run(markdownAdapter, opts, shapes);
    expect(drafts).toEqual([]);
    expect(logged.map((l) => [l.code, l.location])).toEqual(
      Object.keys(shapes)
        .sort()
        .map((path) => ['MARKDOWN_TOO_COMPLEX', path]),
    );
  }, 20_000);

  // S1 follow-up (SECURITY_AND_PERFORMANCE 2.4): 100,000 short paragraphs (2 MB) take 6 to 9 s
  // and over 1 GiB of heap, 100,000 tight list items 7 to 8 s, and 7,071 setext headings
  // (28 KiB) about 7 s. Each is rejected by the estimate, without being parsed.
  it('rejects many short blocks and many setext headings before parsing them', async () => {
    const fine = `# Fine\n\n${'A short paragraph.\n\n'.repeat(1000)}`;
    const { value, parsed } = await recordParses(() =>
      run(markdownAdapter, opts, {
        'docs/list.md': '- a list item\n'.repeat(100_000),
        'docs/paragraphs.md': 'A short paragraph.\n\n'.repeat(100_000),
        'docs/setext.md': 'a\n=\n'.repeat(7071),
        'docs/fine.md': fine,
      }),
    );
    // Lengths first, so that a failure does not print megabytes.
    expect(parsed.map((text) => text.length)).toEqual([fine.length]);
    expect(parsed[0] === fine).toBe(true);
    const { drafts, logged } = value;
    expect(drafts.map((d) => d.title)).toEqual(['Fine']);
    expect(
      logged.map((l) => [l.code, l.location, /\((\w+) estimate/.exec(l.message)?.[1]]),
    ).toEqual([
      ['MARKDOWN_TOO_COMPLEX', 'docs/list.md', 'blockWork'],
      ['MARKDOWN_TOO_COMPLEX', 'docs/paragraphs.md', 'blockWork'],
      ['MARKDOWN_TOO_COMPLEX', 'docs/setext.md', 'closures'],
    ]);
    expect(logged[0]?.message).toContain(
      'many lines, blocks, list items, and inline constructs (blockWork estimate',
    );
  }, 20_000);

  it('keeps literal autolinks as plain text', async () => {
    const { drafts } = await run(markdownAdapter, opts, {
      'docs/a.md': 'Visit https://example.com/a_b or www.example.org, mail me@example.com.',
    });
    expect(drafts[0]?.content).toBe(
      'Visit https://example.com/a_b or www.example.org, mail me@example.com.',
    );
  });

  it('keeps prototype-like frontmatter keys as plain data on a null-prototype object', async () => {
    const { drafts } = await run(markdownAdapter, opts, {
      'docs/p.md': '---\n__proto__: { polluted: true }\nconstructor: x\n---\nbody',
    });
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(drafts[0]?.metadata)).toBeNull();
  });
});
