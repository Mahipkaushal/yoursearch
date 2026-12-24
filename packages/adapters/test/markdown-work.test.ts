import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  checkMarkdownWork,
  estimateMarkdownWork,
  MARKDOWN_WORK_LIMITS,
  type MarkdownWorkMetric,
} from '../src/internal/markdown-work.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const lines = (n: number, unit = 'line x'): string =>
  `${Array.from({ length: n }, () => unit).join('\n')}\n`;
const nestedByIndent = (n: number): string =>
  Array.from({ length: n }, (_, i) => `${' '.repeat(i * 2)}- x`).join('\n');
const wideTable = (n: number): string =>
  `| ${'a | '.repeat(n)}\n|${'---|'.repeat(n)}\n${`| ${'x | '.repeat(n)}\n`.repeat(20)}`;

interface Shape {
  readonly name: string;
  readonly mdx: boolean;
  readonly metric: MarkdownWorkMetric;
  /** The largest size the fixed limits accept; one more is rejected. */
  readonly accepted: number;
  /** The size measured in the M5 planning audit (or in S1), far above the limit. */
  readonly audited: number;
  readonly make: (n: number) => string;
}

// The pathological shapes of the M5 planning audit (review section 5.A) and of S1. Parse
// times of the accepted and audited sizes are recorded in SECURITY_AND_PERFORMANCE 2.4.
const SHAPES: readonly Shape[] = [
  {
    name: 'many separate short lists',
    mdx: false,
    metric: 'closures',
    accepted: 1549,
    audited: 8000,
    make: (n) => '- item one\n- item two\n\ntext\n\n'.repeat(n),
  },
  {
    name: 'many separate block quotes',
    mdx: false,
    metric: 'closures',
    accepted: 2449,
    audited: 8000,
    make: (n) => '> a\n\n'.repeat(n),
  },
  {
    name: 'lazy lines in a list item',
    mdx: false,
    metric: 'closures',
    accepted: 3463,
    audited: 10_000,
    make: (n) => `- ${lines(n)}`,
  },
  {
    name: 'one long paragraph',
    mdx: false,
    metric: 'paragraphText',
    accepted: 5773,
    audited: 40_000,
    make: (n) => lines(n),
  },
  {
    name: 'nested emphasis',
    mdx: false,
    metric: 'inlineDelimiters',
    accepted: 1290,
    audited: 4000,
    make: (n) => `${'*a '.repeat(n)}x${' a*'.repeat(n)}`,
  },
  {
    name: 'mixed delimiter run',
    mdx: false,
    metric: 'inlineDelimiters',
    accepted: 1581,
    audited: 8000,
    make: (n) => `${'*_'.repeat(n)}x`,
  },
  {
    name: 'nested strikethrough',
    mdx: false,
    metric: 'inlineDelimiters',
    accepted: 1117,
    audited: 2000,
    make: (n) => `${'~~a '.repeat(n)}x${' a~~'.repeat(n)}`,
  },
  {
    name: 'link brackets',
    mdx: false,
    metric: 'inlineDelimiters',
    accepted: 1581,
    audited: 8000,
    make: (n) => `${'[a] '.repeat(n)}x`,
  },
  {
    name: 'nested list markers on one line',
    mdx: false,
    metric: 'listNesting',
    accepted: 1004,
    audited: 20_000,
    make: (n) => `${'- '.repeat(n)}x`,
  },
  {
    name: 'lists nested by indentation',
    mdx: false,
    metric: 'listNesting',
    accepted: 147,
    audited: 1000,
    make: nestedByIndent,
  },
  {
    name: 'nested block quotes on one line',
    mdx: false,
    metric: 'quoteNesting',
    accepted: 21_213,
    audited: 80_000,
    make: (n) => `${'> '.repeat(n)}x`,
  },
  {
    name: 'wide GFM table',
    mdx: false,
    metric: 'tableCells',
    accepted: 2271,
    audited: 8000,
    make: wideTable,
  },
  {
    name: 'tall GFM table',
    mdx: false,
    metric: 'tableCells',
    accepted: 16_664,
    audited: 40_000,
    make: (n) => `| a | b |\n|---|---|\n${'| x | y |\n'.repeat(n)}`,
  },
  {
    name: 'MDX nested expression braces',
    mdx: true,
    metric: 'mdxExpressions',
    accepted: 2448,
    audited: 4000,
    make: (n) => `${'{'.repeat(n)}1${'}'.repeat(n)}`,
  },
];

describe('markdown work estimate: pathological shapes', () => {
  it.each(SHAPES)('$name: accepted at the limit, rejected one step above', (shape) => {
    expect(checkMarkdownWork(shape.make(shape.accepted), shape.mdx)).toBeUndefined();
    const over = checkMarkdownWork(shape.make(shape.accepted + 1), shape.mdx);
    expect(over?.metric).toBe(shape.metric);
    expect(over?.value).toBeGreaterThan(MARKDOWN_WORK_LIMITS[shape.metric]);
  });

  it.each(SHAPES)('$name: the audited size is rejected by the same estimate', (shape) => {
    expect(checkMarkdownWork(shape.make(shape.audited), shape.mdx)?.metric).toBe(shape.metric);
  });

  it('applies to Markdown inside MDX documents as well', () => {
    for (const shape of SHAPES.filter((s) => !s.mdx)) {
      expect(checkMarkdownWork(shape.make(shape.audited), true)).toBeDefined();
    }
  });

  it('reports the line at which the estimate passed its limit', () => {
    const text = `${lines(10, 'Ordinary text.')}\n${'- '.repeat(2000)}x\n`;
    expect(checkMarkdownWork(text, false)).toEqual(
      expect.objectContaining({ metric: 'listNesting', line: 12 }),
    );
  });

  it('is a pure function of the text: repeatable, and the same with CRLF or CR line ends', () => {
    const text = `# Title\n\n${SHAPES.map((s) => s.make(Math.floor(s.accepted / 20))).join('\n\n')}`;
    const lf = estimateMarkdownWork(text, { mdx: false }).estimate;
    expect(estimateMarkdownWork(text, { mdx: false }).estimate).toEqual(lf);
    expect(estimateMarkdownWork(text.replaceAll('\n', '\r\n'), { mdx: false }).estimate).toEqual(
      lf,
    );
    expect(estimateMarkdownWork(text.replaceAll('\n', '\r'), { mdx: false }).estimate).toEqual(lf);
  });
});

describe('markdown work estimate: what is counted', () => {
  const code = 'const x = a*b + c_d * e[f] | g;\n'.repeat(3000);

  it('skips fenced code in Markdown at the top level, and counts it in MDX', () => {
    const doc = `# Code\n\n\`\`\`ts\n${code}\`\`\`\n\nAfter.\n`;
    expect(estimateMarkdownWork(doc, { mdx: false }).exceeded).toBeUndefined();
    expect(estimateMarkdownWork(doc, { mdx: false }).estimate.paragraphText).toBeLessThan(100);
    expect(estimateMarkdownWork(doc, { mdx: true }).exceeded).toBeDefined();
  });

  it('skips a tilde fence and an unclosed fence (which runs to the end of the file)', () => {
    expect(checkMarkdownWork(`~~~\n${code}~~~\n`, false)).toBeUndefined();
    expect(checkMarkdownWork(`\`\`\`\n${code}`, false)).toBeUndefined();
  });

  it('counts fence lines the parser does not read as a fence', () => {
    const hostile = SHAPES[0]?.make(2000) ?? '';
    const cases = {
      // An HTML block swallows the fence line; Markdown resumes after the blank line.
      html: `<div>\n\`\`\`\n\n${hostile}\n\`\`\`\n`,
      htmlComment: `<!-- note\n\`\`\`\n-->\n\n${hostile}\n\`\`\`\n`,
      // Inside the YAML frontmatter.
      frontmatter: `---\nx: 1\n\`\`\`\n---\n\n${hostile}\n\`\`\`\n`,
      // A backtick in the info string: not a fence.
      info: `\`\`\` a\`b\n${hostile}\n\`\`\`\n`,
      // Inside a list item, the fence ends with the item.
      listItem: `- a\n  \`\`\`\n${hostile}\n\`\`\`\n`,
      // Inside a block quote.
      quote: `> \`\`\`\n\n${hostile}\n\`\`\`\n`,
      // Four spaces: indented code, not a fence.
      indented: `para\n    \`\`\`\n${hostile}\n\`\`\`\n`,
    };
    for (const [name, text] of Object.entries(cases)) {
      expect(checkMarkdownWork(text, false)?.metric, name).toBe('closures');
    }
  });

  it('makes each row of a verified GFM table its own text block', () => {
    const rows = '| **bold** cell | `code` | _em_ |\n'.repeat(2000);
    const table = `| a | b | c |\n|---|:-:|--:|\n${rows}`;
    const estimate = estimateMarkdownWork(table, { mdx: false });
    expect(estimate.exceeded).toBeUndefined();
    // Without a delimiter row of matching cells, the same lines are one paragraph.
    const notTable = `| a | b |\n|---|---|---|\n${rows}`;
    expect(estimateMarkdownWork(notTable, { mdx: false }).exceeded?.metric).toBe(
      'inlineDelimiters',
    );
    // A header line that continues a paragraph is not assumed to start a table.
    expect(checkMarkdownWork(`text\n${table}`, false)?.metric).toBe('inlineDelimiters');
    // A backslash or backtick in the header: no table is assumed.
    expect(checkMarkdownWork(`| a \\| b |\n|---|\n${rows}`, false)?.metric).toBe(
      'inlineDelimiters',
    );
    // MDX never assumes a table (JSX attributes and expressions can span lines).
    expect(checkMarkdownWork(table, true)?.metric).toBe('inlineDelimiters');
  });

  it('ends a table at a line that can start another block', () => {
    const rows = '**a** _b_ ~c~\n'.repeat(1500);
    const text = `| a | b |\n|---|---|\n| x | y |\n    indented\n${rows}`;
    expect(checkMarkdownWork(text, false)?.metric).toBe('inlineDelimiters');
  });

  it('does not split a paragraph at lines the parser reads as continuation text', () => {
    // An ordered item other than 1, an empty bullet, and an indented heading cannot interrupt
    // a paragraph, so these lines stay in one block of text.
    for (const unit of ['2. *a* *b* *c* *d* *e* *f* *g* *h* *i* *j*', '    # *a* *b* *c* *d*']) {
      expect(checkMarkdownWork(`text\n${lines(1500, unit)}`, false)?.metric, unit).toBe(
        'inlineDelimiters',
      );
    }
    // A bullet with content, an ordered item 1, and an ATX heading always start a new block.
    for (const unit of ['- *a* *b* *c* *d*', '1. *a* *b* *c* *d*', '# *a* *b* *c* *d*']) {
      expect(checkMarkdownWork(`text\n${lines(1500, unit)}`, false), unit).toBeUndefined();
    }
  });

  it('does not count intraword underscores, which can never close emphasis', () => {
    const identifiers = lines(800, 'snake_case_identifier and another_one_here');
    expect(estimateMarkdownWork(identifiers, { mdx: false }).estimate.inlineDelimiters).toBe(0);
    expect(
      estimateMarkdownWork(lines(800, 'a*b'), { mdx: false }).estimate.inlineDelimiters,
    ).toBeGreaterThan(0);
  });

  it('counts lazy continuation lines after a block quote or a list item', () => {
    const quote = estimateMarkdownWork(`> quote\n${lines(100, 'lazy')}`, { mdx: false });
    const plain = estimateMarkdownWork(`quote\n${lines(100, 'lazy')}`, { mdx: false });
    expect(quote.estimate.closures).toBeGreaterThan(100 * 100);
    expect(plain.estimate.closures).toBe(0);
    const indented = estimateMarkdownWork(`- item\n${lines(100, '  continued')}`, { mdx: false });
    expect(indented.estimate.closures).toBe(102);
  });

  it('counts blank lines inside deeply nested lists', () => {
    const deep = `${nestedByIndent(100)}\n${'\n'.repeat(50_000)}x\n`;
    expect(checkMarkdownWork(deep, false)?.metric).toBe('listNesting');
    expect(checkMarkdownWork(`${nestedByIndent(4)}\n${'\n'.repeat(50_000)}x\n`, false)).toBe(
      undefined,
    );
  });

  it('lets ordinary nesting cost nothing', () => {
    const text = `${nestedByIndent(4)}\n> > > quote\n`;
    expect(estimateMarkdownWork(text, { mdx: false }).estimate.listNesting).toBe(0);
  });
});

describe('markdown work estimate: real documents', () => {
  const SKIP = new Set(['node_modules', '.git', 'dist', 'test-results', 'generated']);
  function documents(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) documents(path, out);
      } else if (/\.(md|mdx)$/.test(entry.name) && !entry.name.startsWith('too-complex')) {
        out.push(path);
      }
    }
    return out;
  }

  it('every Markdown and MDX document in the repository stays at least 10x below each limit', () => {
    const files = documents(REPO_ROOT).filter((f) => statSync(f).size < 2 * 1024 * 1024);
    expect(files.length).toBeGreaterThan(40);
    const over: string[] = [];
    for (const file of files) {
      const { estimate } = estimateMarkdownWork(readFileSync(file, 'utf8'), {
        mdx: file.endsWith('.mdx'),
      });
      for (const metric of Object.keys(estimate) as MarkdownWorkMetric[]) {
        if (estimate[metric] * 10 > MARKDOWN_WORK_LIMITS[metric]) {
          over.push(`${relative(REPO_ROOT, file)} ${metric} ${String(estimate[metric])}`);
        }
      }
    }
    expect(over).toEqual([]);
  });
});
