import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Parser } from 'acorn';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mdxAdapter } from '@yoursearch/adapters';

import { checkMarkdownWork } from '../src/internal/markdown-work.ts';
import {
  budgetedAcorn,
  MDX_ACORN_CALL_COST,
  MDX_ACORN_WORK_LIMIT,
  withMdxWorkBudget,
} from '../src/internal/mdx-acorn-budget.ts';
import { run } from './helpers.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

// The adapter's MDX parser configuration, metered and not (markdown-adapter.ts).
const metered = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkMdx, { acorn: budgetedAcorn });
const unmetered = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkMdx);

// Independent spy: every acorn invocation constructs one parser instance and tokenizes with
// it, whichever object made the call (the metered parser or remark-mdx's default one). It counts
// the invocations that really ran, and their work by the rule of the budget, without the meter.
const proto = Parser.prototype as unknown as { nextToken: (...args: unknown[]) => unknown };
const originalNextToken = proto.nextToken;
let seen = new WeakSet();
let acornRuns = 0;
let acornWork = 0;
beforeEach(() => {
  seen = new WeakSet();
  acornRuns = 0;
  acornWork = 0;
  proto.nextToken = function (this: { readonly input: string }, ...args: unknown[]): unknown {
    if (!seen.has(this)) {
      seen.add(this);
      acornRuns += 1;
      acornWork += this.input.length + MDX_ACORN_CALL_COST;
    }
    return originalNextToken.apply(this, args);
  };
});
afterEach(() => {
  proto.nextToken = originalNextToken;
});

/** Shapes whose JavaScript the pinned MDX tokenizer re-parses on every retry. */
const RETRY_SHAPES = {
  'closing braces in a string': (n: number) => `a {"${'}'.repeat(n)}"}\n`,
  'closing braces in a template literal': (n: number) => `a {\`${'}'.repeat(n)}\`}\n`,
  'closing braces in a comment': (n: number) => `a {/*${'}'.repeat(n)}*/ 1}\n`,
  'a valid expression with many objects': (n: number) => `{[${'{a: 1},'.repeat(n)}]}\n`,
  'inline data in an attribute': (n: number) => `<Chart data={[${'{x: 1, y: 2},'.repeat(n)}]} />\n`,
  'a spread attribute with many objects': (n: number) => `<A {...{${'a: {b: 1},'.repeat(n)}}} />\n`,
  'a flow expression spanning blank lines': (n: number) => `{\`${'}\n\n'.repeat(n)}\`}\n`,
  'an attribute expression spanning blank lines': (n: number) =>
    `<A b={\`${'}\n\n'.repeat(n)}\`} />\n`,
  'an import/export block spanning blank lines': (n: number) =>
    `export const a = \`${'\n\nx'.repeat(n)}\`\n`,
  'many expressions in one document': (n: number) => `{["${'}'.repeat(20)}"]}\n\n`.repeat(n),
  'many small expressions on one line': (n: number) => `${'{1 + 1} '.repeat(n)}\n`,
} as const satisfies Record<string, (n: number) => string>;
type RetryShape = keyof typeof RETRY_SHAPES;

/** The largest size the fixed budget accepts; one more is rejected (calibration in S1). */
const ACCEPTED: Readonly<Record<RetryShape, number>> = {
  'closing braces in a string': 1935,
  'closing braces in a template literal': 1935,
  'closing braces in a comment': 1934,
  'a valid expression with many objects': 745,
  'inline data in an attribute': 548,
  'a spread attribute with many objects': 623,
  'a flow expression spanning blank lines': 1132,
  'an attribute expression spanning blank lines': 1132,
  'an import/export block spanning blank lines': 1127,
  'many expressions in one document': 1251,
  'many small expressions on one line': 28984,
};

describe('MDX acorn work budget: instrumentation', () => {
  it.each(Object.keys(RETRY_SHAPES) as RetryShape[])(
    'observes every acorn invocation of the pinned parser: %s',
    (name) => {
      const text = RETRY_SHAPES[name](40);
      const result = withMdxWorkBudget(() => metered.parse(text), Number.MAX_SAFE_INTEGER);
      if (!result.ok) throw new Error('unexpected rejection');
      const meteredRuns = acornRuns;
      // Every call the meter charged ran acorn exactly once, and nothing ran acorn unmetered.
      expect(meteredRuns).toBe(result.calls);
      expect(acornWork).toBe(result.work);

      acornRuns = 0;
      const plainTree = unmetered.parse(text);
      // The unmetered stack makes exactly as many acorn invocations: none bypasses the meter.
      expect(acornRuns).toBe(result.calls);
      // Retries are real: far more invocations than expressions.
      expect(result.calls).toBeGreaterThan(40);
      // Metering changes nothing in the result.
      expect(JSON.stringify(result.value)).toBe(JSON.stringify(plainTree));
    },
  );

  it('accumulates every attempt, failed or not, for the same expression', () => {
    const n = 100;
    const result = withMdxWorkBudget(
      () => metered.parse(RETRY_SHAPES['closing braces in a string'](n)),
      Number.MAX_SAFE_INTEGER,
    );
    if (!result.ok) throw new Error('unexpected rejection');
    // Attempt k (1..n) at the k-th `}` sees `"` and k-1 braces and fails; attempt n+1 parses
    // `"` + n braces + `"`. Each is charged its length plus the fixed call cost.
    let expected = 0;
    for (let k = 1; k <= n; k++) expected += k + MDX_ACORN_CALL_COST;
    expected += n + 2 + MDX_ACORN_CALL_COST;
    expect(result.calls).toBe(n + 1);
    expect(result.work).toBe(expected);
  });

  it('interrupts parsing at the call that passes the limit', () => {
    // The audited size: about 10 seconds to parse without the budget.
    const n = 8000;
    const text = RETRY_SHAPES['closing braces in a string'](n);
    // No limit on the duration, for the reason given in the adapter test below. Attempt k sees k
    // characters (see the test above), so the attempts that fit into the budget are known exactly.
    let fitting = 0;
    let fittingWork = 0;
    while (fittingWork + fitting + 1 + MDX_ACORN_CALL_COST <= MDX_ACORN_WORK_LIMIT) {
      fitting += 1;
      fittingWork += fitting + MDX_ACORN_CALL_COST;
    }
    expect(fitting).toBeLessThan(n / 4);

    const result = withMdxWorkBudget(() => metered.parse(text));
    if (result.ok) throw new Error('expected a rejection');
    // Exactly those attempts ran. The call that passed the limit did not run acorn, and no call
    // came after it, although the text has thousands of closing braces left to retry at.
    expect(acornRuns).toBe(fitting);
    expect(acornWork).toBe(fittingWork);
    expect(result.calls).toBe(fitting + 1);
    expect(result.excess.value).toBe(fittingWork + fitting + 1 + MDX_ACORN_CALL_COST);
    expect(result.excess.value).toBeGreaterThan(MDX_ACORN_WORK_LIMIT);
    expect(result.excess.value - MDX_ACORN_WORK_LIMIT).toBeLessThanOrEqual(
      text.length + MDX_ACORN_CALL_COST,
    );
    // Source context: the start of the expression being parsed (after `a {`).
    expect([result.excess.line, result.excess.column]).toEqual([1, 4]);
  });

  it('is deterministic', () => {
    const text = RETRY_SHAPES['a valid expression with many objects'](2000);
    const a = withMdxWorkBudget(() => metered.parse(text));
    const b = withMdxWorkBudget(() => metered.parse(text));
    expect(a).toEqual(b);
  });

  it('lets other parse errors through unchanged', () => {
    expect(() => withMdxWorkBudget(() => metered.parse('<Callout>unclosed\n'))).toThrow(
      /Expected a closing tag/,
    );
  });

  it('fails closed when MDX is parsed outside a budget', () => {
    expect(() => budgetedAcorn.parseExpressionAt('1', 0, { ecmaVersion: 2024 })).toThrow(
      /outside a work budget/,
    );
  });
});

describe('MDX acorn work budget: boundaries', () => {
  it.each(Object.keys(RETRY_SHAPES) as RetryShape[])(
    'accepts %s at the limit and rejects one more',
    (name) => {
      const accepted = ACCEPTED[name];
      const below = withMdxWorkBudget(() => metered.parse(RETRY_SHAPES[name](accepted)));
      expect(below.ok).toBe(true);
      if (below.ok) expect(below.work).toBeLessThanOrEqual(MDX_ACORN_WORK_LIMIT);
      const above = withMdxWorkBudget(() => metered.parse(RETRY_SHAPES[name](accepted + 1)));
      expect(above.ok).toBe(false);
      if (!above.ok) expect(above.excess.value).toBeGreaterThan(MDX_ACORN_WORK_LIMIT);
    },
    30_000,
  );
});

describe('MDX acorn work budget: the mdx adapter', () => {
  const opts = { include: ['content/**/*.mdx'], url: { pattern: '/{path}' } };
  const fine = '# Fine\n\n<Callout>Still indexed.</Callout>\n';

  it('rejects the audited retry shapes with MARKDOWN_TOO_COMPLEX and their location', async () => {
    const files = {
      'content/a-strings.mdx': `# A\n\nText ${RETRY_SHAPES['closing braces in a string'](8000)}`,
      'content/b-template.mdx': RETRY_SHAPES['closing braces in a template literal'](8000),
      'content/c-comment.mdx': RETRY_SHAPES['closing braces in a comment'](8000),
      'content/d-objects.mdx': RETRY_SHAPES['a valid expression with many objects'](4000),
      'content/e-flow-blank.mdx': RETRY_SHAPES['a flow expression spanning blank lines'](4000),
      'content/f-attr-blank.mdx':
        RETRY_SHAPES['an attribute expression spanning blank lines'](4000),
      'content/g-esm-blank.mdx': RETRY_SHAPES['an import/export block spanning blank lines'](4000),
      'content/h-multiple.mdx': RETRY_SHAPES['many expressions in one document'](3000),
      'content/z-fine.mdx': fine,
    };
    // None of these is caught by the pre-parse estimate: the in-parse budget catches them.
    for (const text of Object.values(files)) expect(checkMarkdownWork(text, true)).toBeUndefined();

    const { drafts, logged } = await run(mdxAdapter, opts, files);
    // No limit on the duration: it depends on the machine and its load, so it would fail for good
    // code on a busy machine, and pass for an unbounded parser on a fast one. The guarantee is the
    // fixed work budget, so this counts the parser's work instead. The timeout of the test only
    // stops a run that hangs.
    const rejected = Object.values(files).filter((text) => text !== fine);
    // Each file has a budget of its own, every invocation costs at least the fixed charge, and
    // the one that passes the limit never runs.
    expect(acornRuns).toBeLessThanOrEqual(
      rejected.length * Math.floor(MDX_ACORN_WORK_LIMIT / MDX_ACORN_CALL_COST),
    );
    expect(acornWork).toBeLessThanOrEqual(rejected.length * MDX_ACORN_WORK_LIMIT);
    // Each file did use up its budget, except for less than the invocation that was refused. So
    // parsing stopped there and not earlier, and the spy did see the parser of the adapter.
    expect(acornWork).toBeGreaterThan(
      rejected.reduce(
        (sum, text) => sum + MDX_ACORN_WORK_LIMIT - (text.length + MDX_ACORN_CALL_COST),
        0,
      ),
    );
    expect(drafts.map((d) => d.title)).toEqual(['Fine']);
    expect(logged.map((l) => [l.level, l.code, l.location, l.line, l.column])).toEqual([
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/a-strings.mdx', 3, 9],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/b-template.mdx', 1, 4],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/c-comment.mdx', 1, 4],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/d-objects.mdx', 1, 2],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/e-flow-blank.mdx', 1, 2],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/f-attr-blank.mdx', 1, 7],
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/g-esm-blank.mdx', 1, 1],
      // The expression during which the budget ran out (each one is three lines long).
      ['invalid', 'MARKDOWN_TOO_COMPLEX', 'content/h-multiple.mdx', 2503, 2],
    ]);
    expect(logged[0]?.message).toMatch(
      /^too much parsing work for JavaScript in MDX expressions, attributes, and import\/export blocks \(mdxAcorn work \d+ exceeds the fixed limit 2000000, in the expression or import\/export block starting at line 3\); split the document or simplify its expressions$/,
    );
  }, 60_000);

  it('keeps ordinary MDX expressions and code examples usable', async () => {
    const data = Array.from(
      { length: 2000 },
      (_, i) => `  { x: ${String(i)}, y: ${String(i * 2)} },`,
    );
    const sample = Array.from(
      { length: 40 },
      (_, i) => `function f${String(i)}(a) {\n  if (a) { return { a }; }\n}`,
    ).join('\n');
    const page = [
      "import { Chart, Code, Callout } from '../components.js'",
      '',
      `export const points = [\n${data.join('\n')}\n]`,
      '',
      '# Ordinary page',
      '',
      'Inline {props.count + 1} values and {`a ${"template"}`} work.',
      '',
      '<Callout kind="note" open={true} items={[{ a: 1 }, { b: 2 }]}>',
      '  Body text with {name}.',
      '</Callout>',
      '',
      '<Chart data={points} options={{ axis: { x: true, y: { min: 0 } } }} />',
      '',
      `<Code language="js" code={\`${sample}\`} />`,
      '',
      '```js',
      sample,
      '```',
      '',
      '{/* a comment with } braces } */}',
      '',
    ].join('\n');
    const result = withMdxWorkBudget(() => metered.parse(page));
    if (!result.ok) throw new Error('unexpected rejection');
    // A 2000-object import/export block parses once (larger blocks meet the pre-parse
    // paragraphText estimate, which counts MDX in full); the code sample in a template literal is
    // retried at each of its braces and still uses a small share of the budget.
    expect(result.work).toBeLessThan(MDX_ACORN_WORK_LIMIT / 5);

    const { drafts, logged } = await run(mdxAdapter, opts, { 'content/page.mdx': page });
    expect(logged).toEqual([]);
    expect(drafts.map((d) => d.title)).toEqual(['Ordinary page']);
    expect(drafts[0]?.content).toContain('Body text with');
  });

  it('keeps every MDX file in the repository far under the budget', () => {
    // Walks the repository without descending into dependencies or build output.
    const SKIP = new Set(['node_modules', '.git', 'dist']);
    const mdxFiles = (dir: string, out: string[] = []): string[] => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP.has(entry.name)) mdxFiles(path, out);
        } else if (
          entry.name.endsWith('.mdx') &&
          // The adversarial fixture for this budget (indexing build test).
          entry.name !== 'expression-retries.mdx'
        ) {
          out.push(path);
        }
      }
      return out;
    };
    const files = mdxFiles(REPO_ROOT);
    expect(files.length).toBeGreaterThan(5);
    for (const path of files) {
      const text = readFileSync(path, 'utf8');
      let work = 0;
      try {
        const result = withMdxWorkBudget(() => metered.parse(text));
        expect(result.ok, path).toBe(true);
        if (result.ok) work = result.work;
      } catch {
        // Syntax-error fixtures (project-adversarial/content/invalid.mdx) never reach the limit.
      }
      expect(work * 100, path).toBeLessThan(MDX_ACORN_WORK_LIMIT);
    }
  });
});
