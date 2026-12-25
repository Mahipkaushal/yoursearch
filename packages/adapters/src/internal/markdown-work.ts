/**
 * Deterministic pre-parse work estimate for Markdown and MDX (SECURITY_AND_PERFORMANCE
 * section 2.4; TECHNICAL_DECISIONS TD-31, decision D-3).
 *
 * The pinned unified/micromark parsers do superlinear work on some inputs. Each estimate
 * below models one measured mechanism, counted from the text alone in one linear pass:
 *
 * - `closures`: every lazy continuation line, and every block quote or list that ends before
 *   more content, makes micromark copy the document's whole event list (`EditMap.consume` in
 *   the document tokenizer); so does every setext heading underline (`EditMap.consume` in
 *   `resolveToSetextUnderline`). Estimate: (container starts + lazy lines + possible setext
 *   underlines) x lines in the file.
 * - `paragraphText`: micromark merges adjacent text events with one `splice` per line of a
 *   paragraph (`resolveAllText`). Estimate: sum over text blocks of lines x characters.
 * - `inlineDelimiters`: every emphasis, strikethrough, or link closer walks back through its
 *   paragraph (`resolveAllAttention`, strikethrough, label end). Estimate: sum over text blocks
 *   of possible closers x characters.
 * - `listNesting`: continuation attempts and `prepareList` cost the square of the list depth on
 *   every line. Estimate: sum over lines of (list depth - 4)^2, ordinary nesting being free.
 * - `quoteNesting`: block quote markers on one line cost their count squared, with a small
 *   constant. Estimate: sum over lines of (quote markers)^2.
 * - `tableCells`: GFM table cells are linear but slow. Estimate: `|` characters.
 * - `mdxExpressions` (MDX only): nested expression braces are re-parsed at every closing
 *   brace. Estimate: sum over `}` of the brace depth.
 * - `blockWork`: the linear work per item. Every block costs child tokenizers, event splicing
 *   (`subtokenize`), and mdast nodes, and every line and inline construct its own events, so
 *   a file of many short blocks costs far more per byte than prose (100,000 short paragraphs:
 *   4 to 9 s and over 1 GiB of heap; a 2 MiB tight list exhausts the heap).
 *   Estimate: a weighted count of lines, characters, text blocks, container markers, and
 *   inline constructs, in units of about half a microsecond each (`BLOCK_WORK`). MDX has a
 *   lower limit than Markdown (`MDX_WORK_LIMITS`).
 *
 * Every approximation errs towards counting more work, never less: a simplification may
 * reject a document early, but must never let the parser see more structure than was
 * counted. In particular, fenced code is skipped only where the parser certainly treats it
 * as code (Markdown only, at the top level, outside HTML blocks and frontmatter); MDX is
 * always counted in full, because JSX attributes and expressions can hide fence lines.
 *
 * The limits are fixed (not configurable) in v0.1. They depend only on the text, never on
 * time, so the outcome is the same on every machine (ARCHITECTURE section 6.3).
 */

export type MarkdownWorkMetric =
  | 'closures'
  | 'paragraphText'
  | 'inlineDelimiters'
  | 'listNesting'
  | 'quoteNesting'
  | 'tableCells'
  | 'mdxExpressions'
  | 'blockWork';

export type MarkdownWorkEstimate = Record<MarkdownWorkMetric, number>;

/**
 * Fixed limits. Calibrated on the development machine so that an input at any one of the
 * superlinear limits parses in about a second or less, while every real document in the
 * repository stays far below (packages/adapters/test/markdown-work.test.ts records both).
 *
 * `blockWork` is linear, so its limit is set by the largest real documents instead: Node.js
 * changelogs of up to 934 KiB, the largest Markdown found, stay below 4,000,000, and an input
 * at the limit parses in about 2 to 3 s (SECURITY_AND_PERFORMANCE section 2.4).
 */
export const MARKDOWN_WORK_LIMITS: Readonly<MarkdownWorkEstimate> = {
  closures: 12_000_000,
  paragraphText: 200_000_000,
  inlineDelimiters: 10_000_000,
  listNesting: 1_000_000,
  quoteNesting: 450_000_000,
  tableCells: 50_000,
  mdxExpressions: 3_000_000,
  blockWork: 4_000_000,
};

/**
 * The limits for MDX: the same, except `blockWork`. The MDX parser costs about 20 to 50% more
 * per unit of `blockWork`, and real MDX pages are small, hand-written files.
 */
export const MDX_WORK_LIMITS: Readonly<MarkdownWorkEstimate> = {
  ...MARKDOWN_WORK_LIMITS,
  blockWork: 3_000_000,
};

/** The fixed limits for Markdown or MDX. */
export function markdownWorkLimits(mdx: boolean): Readonly<MarkdownWorkEstimate> {
  return mdx ? MDX_WORK_LIMITS : MARKDOWN_WORK_LIMITS;
}

/** What each estimate counts, for diagnostics. */
export const MARKDOWN_WORK_DESCRIPTIONS: Readonly<Record<MarkdownWorkMetric, string>> = {
  closures:
    'separate block quotes and lists, lazy lines, and setext headings, relative to the file length',
  paragraphText: 'lines in long paragraphs or unbroken blocks of text',
  inlineDelimiters: 'emphasis, strikethrough, and link delimiters in long paragraphs',
  listNesting: 'deeply nested lists',
  quoteNesting: 'deeply nested block quotes',
  tableCells: 'table cells',
  mdxExpressions: 'nested MDX expression braces',
  blockWork: 'many lines, blocks, list items, and inline constructs',
};

/**
 * Weights of `blockWork`, in units of about half a microsecond of parser time, measured per
 * item with the pinned parsers (SECURITY_AND_PERFORMANCE section 2.4). Each is rounded up.
 */
const BLOCK_WORK = {
  /** Every line, blank or not, code included (a blank line: about 5 microseconds). */
  line: 10,
  /** Every line with content, in addition. */
  nonBlank: 10,
  /** Every character. */
  char: 1,
  /** Every text block: paragraph, heading, table row (child tokenizers, mdast node). */
  block: 50,
  /** Every list item or block quote marker. */
  marker: 32,
  /** Every `]`: link, image, reference, or footnote resolution. */
  labelEnd: 110,
  /** Every other inline construct start: code or emphasis run, `<`, `&`, `\`, autolink. */
  inline: 24,
  /** Every `|` (table cells). */
  pipe: 18,
  /** A hard line break (two trailing spaces or a trailing backslash). */
  hardBreak: 64,
} as const;

export interface MarkdownWorkExcess {
  readonly metric: MarkdownWorkMetric;
  readonly value: number;
  readonly limit: number;
  /** 1-based line at which the estimate passed its limit. */
  readonly line: number;
}

export interface MarkdownWorkResult {
  readonly estimate: MarkdownWorkEstimate;
  /** The first estimate to pass its limit, if any. */
  readonly exceeded: MarkdownWorkExcess | undefined;
}

export interface MarkdownWorkOptions {
  readonly mdx: boolean;
  /** Stop at the first estimate over its limit (the adapters); tests read every estimate. */
  readonly stopAtLimit?: boolean;
  /** Override the limits (tests only). */
  readonly limits?: Readonly<MarkdownWorkEstimate>;
}

const TAB = 9;
const SPACE = 32;
const HASH = 35;
const ASTERISK = 42;
const PLUS = 43;
const DASH = 45;
const DOT = 46;
const DIGIT_0 = 48;
const DIGIT_9 = 57;
const GT = 62;
const BRACKET_CLOSE = 93;
const UNDERSCORE = 95;
const BACKTICK = 96;
const BRACE_OPEN = 123;
const PIPE = 124;
const BRACE_CLOSE = 125;
const TILDE = 126;
const PAREN_CLOSE = 41;
const LT = 60;
const EQUALS = 61;
const BACKSLASH = 92;
const AMPERSAND = 38;
const AT = 64;
const COLON = 58;
const LOWER_W = 119;

const WHITESPACE = /\s/u;
const ALNUM = /[\p{L}\p{N}]/u;
const DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const HTML_RAW_START = /^<(?:script|pre|style|textarea)(?:[ \t>]|$)/i;
const HTML_RAW_END = ['</script>', '</pre>', '</style>', '</textarea>'];
const FRONTMATTER_FENCE = /^---[ \t]*$/;
// A possible setext underline, after any block quote markers and indentation (a superset).
const SETEXT_UNDERLINE = /^[ \t>]*(?:=+|-+)[ \t]*$/;

function isBlank(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c !== SPACE && c !== TAB) return false;
  }
  return true;
}

function isWhitespaceAt(line: string, index: number): boolean {
  if (index < 0 || index >= line.length) return true;
  const c = line.charCodeAt(index);
  if (c < 128) return c === SPACE || (c >= TAB && c <= 13);
  return WHITESPACE.test(line[index] ?? '');
}

function isAlnumAt(line: string, index: number): boolean {
  if (index < 0 || index >= line.length) return false;
  const c = line.charCodeAt(index);
  if (c < 128) return (c >= DIGIT_0 && c <= DIGIT_9) || ((c | 32) >= 97 && (c | 32) <= 122);
  return ALNUM.test(line[index] ?? '');
}

/**
 * Possible closers in one line: `]`, and every run of `*`, `_`, or `~` that is not preceded
 * by whitespace (a superset of right-flanking runs), except an underscore run between two
 * letters or digits, which CommonMark never lets close.
 */
function countClosers(line: string): number {
  let count = 0;
  let i = 0;
  while (i < line.length) {
    const c = line.charCodeAt(i);
    if (c === BRACKET_CLOSE) {
      count++;
      i++;
    } else if (c === ASTERISK || c === UNDERSCORE || c === TILDE) {
      let end = i + 1;
      while (end < line.length && line.charCodeAt(end) === c) end++;
      const intraword = c === UNDERSCORE && isAlnumAt(line, i - 1) && isAlnumAt(line, end);
      if (!isWhitespaceAt(line, i - 1) && !intraword) count++;
      i = end;
    } else i++;
  }
  return count;
}

/** `blockWork` of the inline constructs that can start in one line (a superset). */
function inlineWork(line: string, mdx: boolean): number {
  let work = 0;
  let i = 0;
  while (i < line.length) {
    const c = line.charCodeAt(i);
    if (c === BACKTICK || c === ASTERISK || c === UNDERSCORE || c === TILDE) {
      let end = i + 1;
      while (end < line.length && line.charCodeAt(end) === c) end++;
      work += BLOCK_WORK.inline;
      i = end;
      continue;
    }
    if (c === BRACKET_CLOSE) work += BLOCK_WORK.labelEnd;
    else if (c === PIPE) work += BLOCK_WORK.pipe;
    else if (
      c === LT ||
      c === AMPERSAND ||
      c === BACKSLASH ||
      c === AT ||
      (mdx && c === BRACE_OPEN) ||
      (c === COLON && line.startsWith('//', i + 1)) ||
      ((c | 32) === LOWER_W && line.slice(i, i + 4).toLowerCase() === 'www.')
    )
      work += BLOCK_WORK.inline;
    i++;
  }
  if (line.endsWith('  ') || line.endsWith('\\')) work += BLOCK_WORK.hardBreak;
  return work;
}

function countChar(line: string, code: number): number {
  let count = 0;
  for (let i = 0; i < line.length; i++) if (line.charCodeAt(i) === code) count++;
  return count;
}

/** Cells of a table row: split on unescaped `|`, without an outer leading or trailing pipe. */
function countCells(line: string): number {
  const text = line.trim();
  let cells = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === PIPE && (i === 0 || text.charCodeAt(i - 1) !== BACKSLASH)) cells++;
  }
  if (text.startsWith('|')) cells--;
  if (text.length > 1 && text.endsWith('|') && !text.endsWith('\\|')) cells--;
  return cells;
}

interface LinePrefix {
  /** Indentation width before the first non-space character (tabs to multiples of 4). */
  readonly lead: number;
  /** Index of the first character after the container markers and their spacing. */
  readonly rest: number;
  /** Block quote markers. */
  readonly quotes: number;
  /** Content columns of the list items opened on this line (a lower bound of the parser's). */
  readonly items: readonly number[];
  /** Indentation width after the last block quote marker (nested lists inside quotes). */
  readonly gap: number;
  /** Indentation of the rest within its container: 4 or more makes it indented code. */
  readonly restIndent: number;
  /** The first list marker certainly starts a new block (it can interrupt a paragraph). */
  readonly startsBlock: boolean;
}

/** List marker at `i`: its width, its ordinal (bullets: 1), or undefined. */
function listMarker(line: string, i: number): { width: number; ordinal: number } | undefined {
  const c = line.charCodeAt(i);
  let width: number;
  let ordinal = 1;
  if (c === DASH || c === PLUS || c === ASTERISK) width = 1;
  else if (c >= DIGIT_0 && c <= DIGIT_9) {
    let end = i;
    while (end < line.length && end - i < 9) {
      const d = line.charCodeAt(end);
      if (d < DIGIT_0 || d > DIGIT_9) break;
      end++;
    }
    const after = line.charCodeAt(end);
    if (after !== DOT && after !== PAREN_CLOSE) return undefined;
    ordinal = Number(line.slice(i, end));
    width = end - i + 1;
  } else return undefined;
  const next = line.charCodeAt(i + width);
  if (i + width < line.length && next !== SPACE && next !== TAB) return undefined;
  return { width, ordinal };
}

/** Width of spaces and tabs from `start`, and the index after them. */
function spaces(line: string, start: number, column: number): { end: number; width: number } {
  let i = start;
  let width = 0;
  while (i < line.length) {
    const c = line.charCodeAt(i);
    if (c === SPACE) width++;
    else if (c === TAB) width += 4 - ((column + width) % 4);
    else break;
    i++;
  }
  return { end: i, width };
}

/**
 * The container markers at the start of a line. Every `>` and list marker in the leading
 * chain counts, whatever its indentation: counting a marker the parser reads as text only
 * overestimates.
 */
function linePrefix(line: string): LinePrefix {
  const leading = spaces(line, 0, 0);
  let i = leading.end;
  let column = leading.width;
  let quotes = 0;
  const items: number[] = [];
  let startsBlock = false;
  let segmentIndent = leading.width; // spaces before the current marker, in its container
  let lastWasItem: boolean;
  let gap = 0;
  let restIndent = leading.width;
  while (i < line.length) {
    if (line.charCodeAt(i) === GT) {
      quotes++;
      i++;
      column++;
      const c = line.charCodeAt(i);
      if (c === SPACE || c === TAB) {
        i++;
        column++;
      }
      lastWasItem = false;
    } else {
      const marker = listMarker(line, i);
      if (marker === undefined) break;
      if (items.length === 0) {
        const hasContent = !isBlank(line.slice(i + marker.width));
        startsBlock = segmentIndent <= 3 && hasContent && marker.ordinal === 1;
      }
      items.push(column + marker.width + 1);
      i += marker.width;
      column += marker.width;
      lastWasItem = true;
    }
    const after = spaces(line, i, column);
    // After a list marker, one space belongs to the marker.
    const indent = lastWasItem ? Math.max(0, after.width - 1) : after.width;
    if (quotes > 0 && !lastWasItem) gap = after.width;
    restIndent = indent;
    i = after.end;
    column += after.width;
    if (i >= line.length) break;
    const next = line.charCodeAt(i);
    if (next !== GT && listMarker(line, i) === undefined) break;
    segmentIndent = indent;
  }
  return {
    lead: leading.width,
    rest: i,
    quotes,
    items,
    gap,
    restIndent,
    startsBlock,
  };
}

/** Fence opener at the top level: its character and length, or undefined. */
function fenceOpener(
  line: string,
  lead: number,
  start: number,
): { char: number; length: number } | undefined {
  if (lead > 3) return undefined;
  const c = line.charCodeAt(start);
  if (c !== BACKTICK && c !== TILDE) return undefined;
  let end = start;
  while (end < line.length && line.charCodeAt(end) === c) end++;
  if (end - start < 3) return undefined;
  if (c === BACKTICK && line.includes('`', end)) return undefined;
  return { char: c, length: end - start };
}

function isFenceClose(line: string, fence: { char: number; length: number }): boolean {
  const leading = spaces(line, 0, 0);
  if (leading.width > 3) return false;
  let end = leading.end;
  while (end < line.length && line.charCodeAt(end) === fence.char) end++;
  return end - leading.end >= fence.length && isBlank(line.slice(end));
}

/** HTML block start (Markdown): the terminators of types 1-5, or 'blank' for types 6-7. */
function htmlBlockEnd(rest: string): readonly string[] | 'blank' {
  if (HTML_RAW_START.test(rest)) return HTML_RAW_END;
  if (rest.startsWith('<!--')) return ['-->'];
  if (rest.startsWith('<?')) return ['?>'];
  if (rest.startsWith('<![CDATA[')) return [']]>'];
  if (/^<![A-Za-z]/.test(rest)) return ['>'];
  return 'blank';
}

function containsAny(line: string, needles: readonly string[]): boolean {
  const lower = line.toLowerCase();
  return needles.some((needle) => lower.includes(needle));
}

/** A line that can only be a table row while a table is open (otherwise the table ends). */
function isPlainRow(line: string, prefix: LinePrefix, mdx: boolean): boolean {
  if (prefix.quotes > 0 || prefix.items.length > 0 || prefix.lead > 3) return false;
  const c = line.charCodeAt(prefix.rest);
  if (
    c === HASH ||
    c === BACKTICK ||
    c === TILDE ||
    c === LT ||
    c === GT ||
    c === BRACE_OPEN ||
    c === EQUALS ||
    c === DASH ||
    c === ASTERISK ||
    c === UNDERSCORE ||
    c === PLUS
  )
    return false;
  return !mdx;
}

function isAtxHeading(line: string, start: number): boolean {
  let end = start;
  while (end < line.length && line.charCodeAt(end) === HASH && end - start < 7) end++;
  const level = end - start;
  if (level < 1 || level > 6) return false;
  return end === line.length || line.charCodeAt(end) === SPACE || line.charCodeAt(end) === TAB;
}

/** Index of the last line of the YAML frontmatter that remark-frontmatter takes, or -1. */
function frontmatterEnd(lines: readonly string[]): number {
  if (lines.length < 2 || !FRONTMATTER_FENCE.test(lines[0] ?? '')) return -1;
  for (let i = 1; i < lines.length; i++) if (FRONTMATTER_FENCE.test(lines[i] ?? '')) return i;
  return -1;
}

export function estimateMarkdownWork(
  text: string,
  options: MarkdownWorkOptions,
): MarkdownWorkResult {
  const { mdx } = options;
  const limits = options.limits ?? markdownWorkLimits(mdx);
  const lines = text.split(/\r\n|\r|\n/);
  const totalLines = lines.length;
  const estimate: MarkdownWorkEstimate = {
    closures: 0,
    paragraphText: 0,
    inlineDelimiters: 0,
    listNesting: 0,
    quoteNesting: 0,
    tableCells: 0,
    mdxExpressions: 0,
    blockWork: 0,
  };
  let exceeded: MarkdownWorkExcess | undefined;
  const check = (metric: MarkdownWorkMetric, line: number): boolean => {
    const value = estimate[metric];
    if (exceeded === undefined && value > limits[metric]) {
      exceeded = { metric, value, limit: limits[metric], line };
    }
    return exceeded !== undefined && options.stopAtLimit === true;
  };

  // Text block being accumulated: lines, characters, possible closers.
  let unitLines = 0;
  let unitChars = 0;
  let unitClosers = 0;
  let unitLast = 0;
  const flush = (): boolean => {
    if (unitLines === 0) return false;
    estimate.paragraphText += unitLines * unitChars;
    estimate.inlineDelimiters += unitClosers * unitChars;
    unitLines = 0;
    unitChars = 0;
    unitClosers = 0;
    return check('paragraphText', unitLast) || check('inlineDelimiters', unitLast);
  };
  /** Adds a line to the text block; true when the block alone passes a limit (stops early). */
  const addUnitLine = (line: string, index: number): boolean => {
    if (unitLines === 0) estimate.blockWork += BLOCK_WORK.block;
    unitLines++;
    unitChars += line.length;
    unitClosers += countClosers(line);
    unitLast = index + 1;
    return (
      options.stopAtLimit === true &&
      (estimate.paragraphText + unitLines * unitChars > limits.paragraphText ||
        estimate.inlineDelimiters + unitClosers * unitChars > limits.inlineDelimiters) &&
      flush()
    );
  };

  const stack: number[] = []; // content columns of open list items, ascending
  const countAtMost = (column: number): number => {
    let low = 0;
    let high = stack.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((stack[mid] ?? 0) <= column) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  const frontmatterLast = mdx ? -1 : frontmatterEnd(lines);
  let fence: { char: number; length: number } | undefined;
  let html: readonly string[] | 'blank' | undefined;
  let breaks = 0; // container starts + lazy lines + possible setext underlines
  let braceDepth = 0;
  let prevNonBlank = false;
  let prevContainer = false;
  let prevQuotes = 0;
  let runHasQuote = false;
  let headerCells = -1; // cell count of a possible table header on the previous line
  let inTable = false;

  for (let index = 0; index < totalLines; index++) {
    const line = lines[index] ?? '';
    const lineNumber = index + 1;
    estimate.blockWork += BLOCK_WORK.line;

    if (fence !== undefined) {
      // Code lines: events per line, no inline parsing.
      if (!isBlank(line)) estimate.blockWork += BLOCK_WORK.nonBlank + line.length * BLOCK_WORK.char;
      if (check('blockWork', lineNumber)) break;
      if (isFenceClose(line, fence)) fence = undefined;
      prevNonBlank = true;
      prevContainer = false;
      runHasQuote = false;
      continue;
    }

    if (isBlank(line)) {
      if (check('blockWork', lineNumber) || flush()) break;
      // A blank line continues every open list item, one attempt per level.
      const blankExcess = Math.max(0, stack.length - 4);
      estimate.listNesting += blankExcess * blankExcess;
      if (check('listNesting', lineNumber)) break;
      if (html === 'blank') html = undefined;
      inTable = false;
      headerCells = -1;
      prevNonBlank = false;
      prevContainer = false;
      runHasQuote = false;
      continue;
    }

    const prefix = linePrefix(line);
    const rest = line.slice(prefix.rest);
    const inFrontmatter = index <= frontmatterLast;
    const isContainer = prefix.quotes > 0 || prefix.items.length > 0;

    // Lists: open items (closed no earlier than the parser closes them), depth, lazy lines.
    // A line that is not lazy closes the items it is not indented into.
    let lazy = false;
    let listDepth: number;
    if (prefix.quotes === 0) {
      const top = stack[stack.length - 1];
      if (
        !isContainer &&
        prevNonBlank &&
        (runHasQuote || (top !== undefined && prefix.lead < top))
      ) {
        lazy = true;
        listDepth = countAtMost(prefix.lead);
      } else {
        while (stack.length > 0 && (stack[stack.length - 1] ?? 0) > prefix.lead) stack.pop();
        listDepth = stack.length + prefix.items.length;
        for (const column of prefix.items) stack.push(column);
      }
    } else {
      listDepth = countAtMost(prefix.lead) + prefix.items.length + Math.floor(prefix.gap / 2);
    }

    // Markdown only: a fence at the top level, outside any HTML block and the frontmatter, is
    // certainly code; skip it to its closing fence. MDX is never skipped (see the header).
    if (!mdx && !inFrontmatter) {
      const htmlBefore = html;
      if (Array.isArray(html) && containsAny(line, html)) html = undefined;
      if (htmlBefore === undefined && !isContainer && !lazy && stack.length === 0) {
        const opener = fenceOpener(line, prefix.lead, prefix.rest);
        if (opener !== undefined) {
          if (flush()) break;
          fence = opener;
          inTable = false;
          headerCells = -1;
          prevNonBlank = true;
          prevContainer = false;
          runHasQuote = false;
          continue;
        }
      }
      // Any line whose content starts with `<` may open an HTML block: no fence is skipped
      // until the block certainly ended (a blank line, or the terminator of types 1-5).
      if (html === undefined && rest.charCodeAt(0) === LT) {
        const end = htmlBlockEnd(rest);
        if (end === 'blank' || !containsAny(rest.slice(1), end)) html = end;
      }
    }

    const excess = Math.max(0, listDepth - 4);
    estimate.listNesting += excess * excess;
    estimate.quoteNesting += prefix.quotes * prefix.quotes;
    if (isContainer && (!prevNonBlank || !prevContainer || prefix.quotes !== prevQuotes)) breaks++;
    if (lazy) breaks++;
    if (prevNonBlank && SETEXT_UNDERLINE.test(line)) breaks++;
    estimate.closures = breaks * totalLines;
    const pipes = countChar(line, PIPE);
    estimate.tableCells += pipes;
    estimate.blockWork +=
      BLOCK_WORK.nonBlank +
      line.length * BLOCK_WORK.char +
      (prefix.quotes + prefix.items.length) * BLOCK_WORK.marker +
      // Any line with a pipe may be a table row, a block of its own (MDX rows included, which
      // the text blocks below never treat as table rows).
      (pipes > 0 ? BLOCK_WORK.block : 0) +
      inlineWork(rest, mdx);
    if (mdx) {
      for (let i = 0; i < line.length; i++) {
        const c = line.charCodeAt(i);
        if (c === BRACE_OPEN) braceDepth++;
        else if (c === BRACE_CLOSE) {
          estimate.mdxExpressions += braceDepth;
          if (braceDepth > 0) braceDepth--;
        }
      }
    }
    if (
      check('listNesting', lineNumber) ||
      check('quoteNesting', lineNumber) ||
      check('closures', lineNumber) ||
      check('tableCells', lineNumber) ||
      check('mdxExpressions', lineNumber) ||
      check('blockWork', lineNumber)
    )
      break;
    if (prefix.quotes > 0) runHasQuote = true;

    // Text blocks. A verified GFM table makes every row a block of its own.
    let handled = false;
    if (inTable) {
      if (isPlainRow(line, prefix, mdx)) {
        if (flush() || addUnitLine(line, index) || flush()) break;
        handled = true;
      } else inTable = false;
    } else if (
      headerCells > 0 &&
      !inFrontmatter &&
      isPlainRow(line, prefix, mdx) &&
      DELIMITER_ROW.test(line) &&
      line.includes('|') &&
      countCells(line) === headerCells
    ) {
      if (flush() || addUnitLine(line, index) || flush()) break;
      inTable = true;
      handled = true;
    }
    headerCells = -1;
    if (!handled) {
      if (prefix.startsBlock && flush()) break;
      if (prefix.restIndent <= 3 && isAtxHeading(line, prefix.rest)) {
        if (flush() || addUnitLine(line, index) || flush()) break;
      } else {
        if (addUnitLine(line, index)) break;
        // A possible table header. With a backslash or backtick, escapes or code could make the
        // parser count cells differently, so no table is assumed (its rows are then counted as
        // one block, which only overestimates).
        if (
          !prevNonBlank &&
          !inFrontmatter &&
          unitLines === 1 &&
          isPlainRow(line, prefix, mdx) &&
          line.includes('|') &&
          !line.includes('\\') &&
          !line.includes('`')
        )
          headerCells = countCells(line);
      }
    }

    prevNonBlank = true;
    prevContainer = isContainer;
    prevQuotes = prefix.quotes;
  }
  if (exceeded === undefined || options.stopAtLimit !== true) flush();
  // A text block's weight is added after its line's check.
  check('blockWork', totalLines);
  return { estimate, exceeded };
}

/** The first estimate over its fixed limit, or undefined. Stops scanning at that point. */
export function checkMarkdownWork(text: string, mdx: boolean): MarkdownWorkExcess | undefined {
  return estimateMarkdownWork(text, { mdx, stopAtLimit: true }).exceeded;
}

/** Diagnostic message for a document over a limit. */
export function markdownWorkMessage(excess: MarkdownWorkExcess): string {
  return (
    `too much parsing work estimated for ${MARKDOWN_WORK_DESCRIPTIONS[excess.metric]} ` +
    `(${excess.metric} estimate ${String(excess.value)} exceeds the fixed limit ` +
    `${String(excess.limit)}); split the document or simplify its structure`
  );
}
