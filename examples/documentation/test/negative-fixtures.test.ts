/**
 * DOC-2N (M4 planning review sections 9.5 and 11.7, revision 2): the renderer's negative
 * fixtures. One file per unsupported construct in test/fixtures/ is converted by
 * build-pages.ts and rendered with renderToStaticMarkup. Each check asserts the defined
 * fallback (the expected markup in test/fixtures/<name>.expected.html), the build warnings
 * with their lines, and that no HTML from the source reaches the output: no <script>,
 * <style>, <iframe>, <img>, event-handler or style attributes, and no javascript: or data:
 * URLs. Heading anchors are compared with the ones the CLI stores for the same files.
 *
 * Set UPDATE_FIXTURES=1 to rewrite the expected markup (then review the diff).
 */
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { convert, parse, resolveLink, type MdNode, type Warning } from '../scripts/build-pages.ts';
import { cliBuild, headingIds, openNodes, renderBody, startTags } from './helpers.ts';

const fixtures = join(import.meta.dirname, 'fixtures');
const EXCLUDE = new Set(['Playground']);
const ATTRIBUTES = new Map([['Callout', ['title']]]);

/** Links resolve as in the site: one known route, no other documents. */
const links = (url: string) =>
  resolveLink(url, 'test/fixtures/x.md', new Map(), new Set(['/docs/known']));

function build(name: string) {
  const file = `test/fixtures/${name}`;
  const tree = parse(readFileSync(join(fixtures, name), 'utf8'), name.endsWith('.mdx'));
  const result = convert(tree, {
    file,
    resolveLink: links,
    excludeComponents: EXCLUDE,
    indexAttributes: ATTRIBUTES,
  });
  return { ...result, markup: renderBody({ body: result.body }) };
}

/** Compare with the expected markup, or write it when UPDATE_FIXTURES is set. */
function expectMarkup(name: string, markup: string): void {
  const expectedFile = join(fixtures, `${name.replace(/\.mdx?$/, '')}.expected.html`);
  if (process.env.UPDATE_FIXTURES === '1' || !existsSync(expectedFile)) {
    writeFileSync(expectedFile, `${markup}\n`);
  }
  expect(`${markup}\n`).toBe(readFileSync(expectedFile, 'utf8'));
}

/** No element or attribute from the source, only the renderer's own. */
function expectNoSourceHtml(markup: string): void {
  for (const tag of startTags(markup)) {
    expect(tag).not.toMatch(/^<(?:script|style|iframe|img|template|noscript|object|embed)\b/i);
    expect(tag).not.toMatch(/\son[a-z]+=|\sstyle=|\ssrc=|javascript:|data:/i);
  }
}

const messages = (warnings: readonly Warning[]): string[] =>
  warnings.map((w) => `${String(w.line)}: ${w.message}`);

describe('DOC-2N negative fixtures', () => {
  it('raw HTML in Markdown is text, never markup', () => {
    const { markup, warnings, body } = build('raw-html.md');
    expectMarkup('raw-html.md', markup);
    expectNoSourceHtml(markup);
    expect(openNodes(body)).toEqual([]);
    expect(markup).toContain('&lt;script&gt;window.pwned = 1&lt;/script&gt;');
    expect(markup).toContain('&lt;img src=x onerror=&quot;window.pwned = 3&quot;&gt;');
    expect(messages(warnings)).toEqual([
      '3: raw HTML: shown as text',
      '5: raw HTML: shown as text',
      '5: raw HTML: shown as text',
      '7: raw HTML: shown as text',
      '9: raw HTML: shown as text',
      '11: raw HTML: shown as text',
    ]);
  });

  it('unsafe and unresolvable links and images are text; safe ones stay links', () => {
    const { markup, warnings } = build('links.md');
    expectMarkup('links.md', markup);
    expectNoSourceHtml(markup);
    const hrefs = startTags(markup).flatMap((tag) => /href="([^"]*)"/.exec(tag)?.[1] ?? []);
    expect(hrefs).toEqual(['/docs/known#part', 'https://example.com/page']);
    expect(markup).toContain('remote image');
    expect(markup).toContain('[missing reference][nowhere]');
    expect(messages(warnings)).toEqual([
      '3: link to "java\\tscript:alert(1)" cannot be linked: shown as text',
      '3: link to "java\\nscript:alert(1)" cannot be linked: shown as text',
      '3: link to "javascript:alert(1)" cannot be linked: shown as text',
      '5: link to "data:text/html;base64,PHNjcmlwdD4=" cannot be linked: shown as text',
      '7: image: shown as its alt text',
      '11: reference link [ref]: shown as its text',
      '13: link definition [ref]: shown as text',
      '15: link to "./missing.md" cannot be linked: shown as text',
      '15: link to "/docs/unknown" cannot be linked: shown as text',
    ]);
  });

  it('footnote references and definitions are text', () => {
    const { markup, warnings } = build('footnotes.md');
    expectMarkup('footnotes.md', markup);
    expect(markup).toContain('A claim.[^1]');
    expect(markup).toContain('[^1]: The note.');
    expect(messages(warnings)).toEqual([
      '3: footnote reference [^1]: shown as text',
      '5: footnote definition [^1]: shown as text',
    ]);
  });

  it('MDX imports, exports, and expressions are dropped, never shown or run', () => {
    const { markup, warnings } = build('mdx-code.mdx');
    expectMarkup('mdx-code.mdx', markup);
    expect(markup).not.toMatch(/import|export|thing|1 \+ 1|pwned/);
    expect(markup).toContain('Inline  expression.');
    expect(warnings).toEqual([]);
  });

  it('MDX elements: Callout renders; others show their content, or are dropped', () => {
    const { markup, warnings, body } = build('mdx-jsx.mdx');
    expectMarkup('mdx-jsx.mdx', markup);
    expectNoSourceHtml(markup);
    expect(openNodes(body)).toEqual([]);
    expect(markup).toContain('Kept text of an unknown component.');
    expect(markup).not.toMatch(/Excluded text|pwned|alert|__html/);
    expect(markup).toContain('<div class="callout" role="note"><p class="callout-title">Note</p>');
    expect(markup).toContain('Inline bold text.');
    expect(messages(warnings)).toEqual([
      '3: component <Unknown> is not rendered: its content is shown',
      '11: <script> element: dropped with its content',
      '13: attribute onClick of <Callout> is ignored',
      '13: attribute style of <Callout> is ignored',
      '13: attribute dangerouslySetInnerHTML of <Callout> is ignored',
      '17: component <Widget> is not rendered: its content is shown',
      '17: component <b> is not rendered: its content is shown',
    ]);
  });

  it('headings: inline code, emphasis, duplicates, and the title get the adapter anchors', () => {
    const { markup, body, title } = build('headings.md');
    expectMarkup('headings.md', markup);
    expect(title).toBe('Title of the page');
    expect(headingIds(body)).toEqual([
      'title-of-the-page',
      'usage',
      'inline-code-and-emphasis-in-a-heading',
      'usage-1',
      'usage-2',
    ]);
  });

  it('an unknown node type is shown as its text, with a warning', () => {
    const tree = parse('# Unknown\n\nBefore.\n', false);
    const injected: MdNode = {
      ...tree,
      children: [
        ...(tree.children ?? []),
        {
          type: 'weirdBlock',
          position: { start: { line: 9 } },
          children: [{ type: 'text', value: '<b>block text</b>' }],
        },
        {
          type: 'paragraph',
          children: [
            { type: 'weirdInline', value: 'inline text', position: { start: { line: 10 } } },
          ],
        },
      ],
    };
    const result = convert(injected, { file: 'test/injected.md', resolveLink: links });
    expect(openNodes(result.body)).toEqual([]);
    const markup = renderBody({ body: result.body });
    expect(markup).toContain('<p>&lt;b&gt;block text&lt;/b&gt;</p>');
    expect(markup).toContain('<p>inline text</p>');
    expect(messages(result.warnings)).toEqual([
      '9: unsupported node "weirdBlock": shown as text',
      '10: unsupported inline node "weirdInline": shown as text',
    ]);
  });
});

describe('DOC-2N heading anchors equal the index', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-doc2n-'));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('for every fixture, the CLI stores the anchors the page renders', () => {
    const names = [
      'raw-html.md',
      'links.md',
      'footnotes.md',
      'headings.md',
      'mdx-code.mdx',
      'mdx-jsx.mdx',
    ];
    for (const name of names) copyFileSync(join(fixtures, name), join(dir, name));
    writeFileSync(
      join(dir, 'yoursearch.config.json'),
      JSON.stringify({
        outDir: 'out',
        sources: [
          {
            id: 'md',
            adapter: 'markdown',
            options: { include: ['*.md'], url: { pattern: '/md/{name}' } },
          },
          {
            id: 'mdx',
            adapter: 'mdx',
            options: {
              include: ['*.mdx'],
              url: { pattern: '/mdx/{name}' },
              jsx: {
                excludeComponents: [...EXCLUDE],
                indexAttributes: Object.fromEntries(ATTRIBUTES),
              },
            },
          },
        ],
      }),
    );
    const stored = cliBuild(dir, 'out');
    expect(stored).toHaveLength(names.length);
    for (const name of names) {
      const doc = stored.find((d) => d.url.endsWith(`/${name.replace(/\.mdx?$/, '')}`));
      const anchors = (doc?.headings ?? []).flatMap((h) =>
        h.anchor === undefined ? [] : [h.anchor],
      );
      // The first level-one heading is the document's title: the index keeps it out of the
      // stored headings, but it was slugged first, so every later anchor still counts it.
      const { body } = build(name);
      const first = body[0];
      const titleId = first?.type === 'heading' && first.depth === 1 ? first.id : undefined;
      expect(doc?.title, name).toBe(build(name).title);
      expect(
        headingIds(body).filter((id) => id !== titleId),
        name,
      ).toEqual(anchors);
    }
  });
});
