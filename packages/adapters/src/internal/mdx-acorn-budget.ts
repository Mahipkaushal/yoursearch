/**
 * Deterministic work budget for the JavaScript parsing that MDX does while it tokenizes
 * (SECURITY_AND_PERFORMANCE section 2.4; TECHNICAL_DECISIONS TD-31, decision D-3).
 *
 * With the pinned versions, MDX hands JavaScript to acorn through one object, the `acorn`
 * option of `remark-mdx` (`micromark-extension-mdxjs` passes it to the expression, JSX, and
 * ESM extensions; nothing else in the parse chain imports acorn). Every attempt goes through
 * `micromark-util-events-to-acorn`, which calls `acorn.parseExpressionAt(value, 0, ...)` for an
 * expression and `acorn.parse(value, ...)` for an import/export block. An attempt that fails
 * is not final: an expression is retried at every later `}` until it parses, and an
 * import/export block at every later blank line, each time over the whole text so far. That
 * retrying is quadratic: closing braces inside a string, a template literal, or a comment, or
 * thousands of inner objects in one valid expression, cost minutes.
 *
 * `budgetedAcorn` is the same parser `micromark-extension-mdxjs` builds by default
 * (`Parser.extend(acornJsx())`), metered: every call, failed or not, is charged the length of
 * its input plus a fixed call cost before acorn runs, against a budget for the whole file.
 * Each attempt also costs micromark work (slicing and serializing the expression's events)
 * proportional to that same length, so the charge bounds all of it. The count depends only on
 * the text.
 *
 * Interrupting: `eventsToAcorn` catches whatever acorn throws, and the expression factory then
 * keeps tokenizing and retries at the next `}`, so an ordinary error would not stop the work.
 * Over budget, the meter throws `AcornWorkExceeded` instead, which leaves that catch block: the
 * handler reads `pos` (answered with 0, the start of the expression), converts it to a source
 * point, and assigns `loc`, whose setter records the point and rethrows the same object. That
 * catch block is the only one in the pinned parse chain (unified, remark, micromark, mdast, and
 * the MDX extensions), so the object reaches `withMdxWorkBudget` and parsing stops at the call
 * that went over. If a future version swallowed it anyway, every later call would still throw
 * before running acorn, and the parse would still be rejected; mdx-acorn-budget tests pin the
 * immediate stop.
 */

import { Parser } from 'acorn';
import acornJsx from 'acorn-jsx';

/**
 * Characters of acorn input allowed per file, summed over every attempt. Calibrated on the
 * development machine so that a file at the limit parses in about a second, while real MDX
 * stays far below (packages/adapters/test/mdx-acorn-budget.test.ts records both).
 */
export const MDX_ACORN_WORK_LIMIT = 2_000_000;

/**
 * Fixed charge per acorn call, in characters: an attempt costs a parser construction, option
 * processing, and position fixing over the result whatever its length (measured at about 10 to
 * 25 microseconds a call, against about 0.4 microseconds a character).
 */
export const MDX_ACORN_CALL_COST = 64;

export interface MdxAcornExcess {
  readonly metric: 'mdxAcorn';
  /** Work charged when the limit was passed, including the call that passed it. */
  readonly value: number;
  readonly limit: number;
  /** 1-based start of the expression or import/export block being parsed, when known. */
  readonly line: number | undefined;
  readonly column: number | undefined;
}

export type MdxWorkResult<T> =
  | { readonly ok: true; readonly value: T; readonly work: number; readonly calls: number }
  | { readonly ok: false; readonly excess: MdxAcornExcess; readonly calls: number };

/** Leaves `eventsToAcorn`'s catch block (see the module comment). Never escapes this module. */
class AcornWorkExceeded extends Error {
  #pos = 0;
  line: number | undefined;
  column: number | undefined;

  constructor() {
    super('MDX JavaScript work budget exceeded');
  }

  get pos(): number {
    return this.#pos;
  }

  set pos(value: number) {
    this.#pos = value;
  }

  set loc(value: { line: number; column: number }) {
    this.line = value.line;
    // acorn columns are 0-based.
    this.column = value.column + 1;
    throw this;
  }

  /** Read only if a handler skipped `loc`: leave the catch block anyway. */
  get raisedAt(): never {
    throw this;
  }
}

interface Meter {
  readonly limit: number;
  used: number;
  calls: number;
  exceeded: AcornWorkExceeded | undefined;
}

let active: Meter | undefined;

const JsxParser = Parser.extend(acornJsx());

function charge(input: string): void {
  const meter = active;
  if (meter === undefined) {
    // Fail closed: the MDX parser is only ever run inside `withMdxWorkBudget`.
    throw new Error('MDX JavaScript parsed outside a work budget');
  }
  meter.calls += 1;
  if (meter.exceeded !== undefined) throw meter.exceeded;
  meter.used += input.length + MDX_ACORN_CALL_COST;
  if (meter.used > meter.limit) {
    meter.exceeded = new AcornWorkExceeded();
    throw meter.exceeded;
  }
}

/** The `acorn` option for `remark-mdx`: the default MDX parser, metered. */
export const budgetedAcorn = {
  parse(input: string, options: Parameters<typeof JsxParser.parse>[1]) {
    charge(input);
    return JsxParser.parse(input, options);
  },
  parseExpressionAt(
    input: string,
    pos: number,
    options: Parameters<typeof JsxParser.parseExpressionAt>[2],
  ) {
    charge(input);
    return JsxParser.parseExpressionAt(input, pos, options);
  },
};

/**
 * Runs `parse` (a synchronous MDX parse) with a fresh budget. Over the limit, the parse is
 * stopped at the call that passed it and the result reports the excess, whatever the parser
 * threw; other errors propagate unchanged.
 */
export function withMdxWorkBudget<T>(
  parse: () => T,
  limit: number = MDX_ACORN_WORK_LIMIT,
): MdxWorkResult<T> {
  const meter: Meter = { limit, used: 0, calls: 0, exceeded: undefined };
  const previous = active;
  active = meter;
  try {
    try {
      const value = parse();
      if (meter.exceeded === undefined) {
        return { ok: true, value, work: meter.used, calls: meter.calls };
      }
    } catch (error) {
      if (meter.exceeded === undefined) throw error;
    }
  } finally {
    active = previous;
  }
  return {
    ok: false,
    calls: meter.calls,
    excess: {
      metric: 'mdxAcorn',
      value: meter.used,
      limit,
      line: meter.exceeded.line,
      column: meter.exceeded.column,
    },
  };
}

/** Diagnostic message for a file over the MDX JavaScript budget. */
export function mdxAcornWorkMessage(excess: MdxAcornExcess): string {
  const where =
    excess.line === undefined
      ? ''
      : `, in the expression or import/export block starting at line ${String(excess.line)}`;
  return (
    `too much parsing work for JavaScript in MDX expressions, attributes, and import/export ` +
    `blocks (mdxAcorn work ${String(excess.value)} exceeds the fixed limit ` +
    `${String(excess.limit)}${where}); split the document or simplify its expressions`
  );
}
