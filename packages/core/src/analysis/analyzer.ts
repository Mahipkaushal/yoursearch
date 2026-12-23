import { YourSearchError } from '../errors.ts';
import { canonicalJson } from '../util/canonical-json.ts';
import { fingerprint } from '../util/fingerprint.ts';
import { codePointLength, compareCodePoints } from '../util/text.ts';

export const ANALYZER_ID = 'default';
/** Bump whenever tokenization or normalization output changes (TD-07). */
export const ANALYZER_VERSION = 1;

/**
 * Declarative, serializable analyzer configuration (Q13: no custom functions).
 * Stored in the manifest so every runtime reproduces index-time analysis exactly.
 */
export interface AnalyzerOptions {
  /** Strip diacritics from Latin, Greek, and Cyrillic letters (`crème` -> `creme`). */
  readonly foldDiacritics: boolean;
  /** Minimum term length in code points. Digit-only and preserved terms are exempt. */
  readonly minTokenLength: number;
  /** Terms longer than this (code points) are dropped, e.g. hashes and base64. */
  readonly maxTokenLength: number;
  /** Literal tokens kept whole even though they contain symbols, e.g. `c++`, `.net`. */
  readonly preserve: readonly string[];
  /** Emit sub-terms of compounds at index time (`useEffect` -> `use`, `effect`). */
  readonly splitCompounds: boolean;
}

export const DEFAULT_ANALYZER_OPTIONS: AnalyzerOptions = {
  foldDiacritics: true,
  minTokenLength: 2,
  maxTokenLength: 64,
  preserve: ['.net', 'c#', 'c++', 'f#'],
  splitCompounds: true,
};

/** A term and the UTF-16 range of the original text it came from. */
export interface TermSpan {
  readonly term: string;
  readonly start: number;
  readonly end: number;
}

/** One primary token with its index-time terms. */
export interface AnalyzedToken {
  readonly start: number;
  readonly end: number;
  /** The whole token as a term, or `null` when it is outside the length bounds. */
  readonly compound: string | null;
  /** Index-time sub-terms (empty when `splitCompounds` is off or nothing splits). */
  readonly parts: readonly TermSpan[];
}

export interface Analyzer {
  readonly options: AnalyzerOptions;
  /** Stable hash of analyzer id, version, and options. */
  readonly fingerprint: string;
  /** Index-time terms: each token's compound term followed by its parts. */
  indexTerms(text: string): string[];
  /** Query-time terms: primary (compound) terms only, in order, duplicates kept. */
  queryTerms(text: string): string[];
  /** Tokens with offsets into `text`, for snippets and highlighting. */
  tokenize(text: string): AnalyzedToken[];
}

const MAX_PRESERVE_ENTRIES = 100;

/** Validate and normalize analyzer options; the result is canonical (sorted, deduped). */
export function resolveAnalyzerOptions(input: Partial<AnalyzerOptions> = {}): AnalyzerOptions {
  const fail = (message: string): never => {
    throw new YourSearchError('INVALID_SETTINGS', `analyzer.${message}`);
  };
  const merged = { ...DEFAULT_ANALYZER_OPTIONS, ...input };
  if (typeof merged.foldDiacritics !== 'boolean') fail('foldDiacritics must be a boolean');
  if (typeof merged.splitCompounds !== 'boolean') fail('splitCompounds must be a boolean');
  if (!isIntIn(merged.minTokenLength, 1, 16)) fail('minTokenLength must be an integer 1-16');
  if (!isIntIn(merged.maxTokenLength, merged.minTokenLength, 256)) {
    fail('maxTokenLength must be an integer between minTokenLength and 256');
  }
  if (!Array.isArray(merged.preserve) || merged.preserve.length > MAX_PRESERVE_ENTRIES) {
    fail(`preserve must be an array of at most ${MAX_PRESERVE_ENTRIES} strings`);
  }
  const preserve = new Set<string>();
  for (const entry of merged.preserve as unknown[]) {
    if (typeof entry !== 'string') return fail('preserve entries must be strings');
    const normalized = entry.normalize('NFKC').toLowerCase();
    if (normalized.length === 0 || normalized.length > 32 || /\s/u.test(normalized)) {
      fail(`preserve entry ${JSON.stringify(entry)} must be 1-32 characters without whitespace`);
    }
    if (!/[\p{L}\p{N}]/u.test(normalized)) {
      fail(`preserve entry ${JSON.stringify(entry)} must contain a letter or digit`);
    }
    preserve.add(normalized);
  }
  return {
    foldDiacritics: merged.foldDiacritics,
    minTokenLength: merged.minTokenLength,
    maxTokenLength: merged.maxTokenLength,
    preserve: [...preserve].sort(compareCodePoints),
    splitCompounds: merged.splitCompounds,
  };
}

export function analyzerFingerprint(options: AnalyzerOptions): string {
  return fingerprint(canonicalJson({ id: ANALYZER_ID, version: ANALYZER_VERSION, options }));
}

// A token starts with a letter, digit, or underscore and may continue with marks
// (needed by Indic and other scripts). A single joiner between word characters keeps
// the token together: `vite.config`, `react-dom`, `don't`, `node:fs`.
const WORD_START = '[\\p{L}\\p{N}_]';
const WORD_CONT = '[\\p{L}\\p{M}\\p{N}_]*';
const JOINER = "[.\\-':\\u2019]";
const TOKEN_PATTERN = `${WORD_START}${WORD_CONT}(?:${JOINER}${WORD_START}${WORD_CONT})*`;
const JOINER_OR_UNDERSCORE = /[.\-':’_]+/gu;
const DIGITS_ONLY = /^\p{N}+$/u;
const UPPER = /\p{Lu}/u;
const LOWER = /\p{Ll}/u;
const DIGIT = /\p{N}/u;
const FOLDABLE_MARKS = /([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{Mn}+/gu;
// eslint-disable-next-line no-control-regex -- matching the full ASCII range is intended
const ASCII_ONLY = /^[\x00-\x7f]*$/;
const ASCII_SPLITTABLE = /[A-Z._'\-:]/;

function escapeRegExp(value: string): string {
  // Only syntax characters may be escaped in Unicode-mode regular expressions.
  return value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/**
 * Decides whether a token's sub-terms are needed. Receives the normalized compound and
 * whether the raw token is ASCII. Used by snippets and heading selection to skip work.
 */
export type PartsFilter = (compound: string, ascii: boolean) => boolean;

/** Internal analyzer with a scan that computes sub-terms only when asked. Not exported publicly. */
export interface InternalAnalyzer extends Analyzer {
  scan(text: string, wantParts?: PartsFilter): AnalyzedToken[];
}

export function createAnalyzer(input: Partial<AnalyzerOptions> = {}): InternalAnalyzer {
  const options = resolveAnalyzerOptions(input);
  const preserved = new Set(options.preserve);
  const preserveAlternatives = [...options.preserve]
    .sort((a, b) => b.length - a.length || compareCodePoints(a, b))
    .map(escapeRegExp);
  const source =
    preserveAlternatives.length > 0
      ? `(?<![\\p{L}\\p{N}_])(?:${preserveAlternatives.join('|')})(?![\\p{L}\\p{N}_])|${TOKEN_PATTERN}`
      : TOKEN_PATTERN;
  const tokenRegExp = new RegExp(source, 'giu');

  const normalizeTerm = (raw: string): string => {
    // ASCII fast path: NFKC, NFD, and diacritic folding are identities on ASCII, so
    // lowercasing alone gives exactly the same term, much faster.
    if (ASCII_ONLY.test(raw)) return raw.toLowerCase();
    const lowered = raw.normalize('NFKC').toLowerCase();
    if (!options.foldDiacritics) return lowered;
    return lowered.normalize('NFD').replace(FOLDABLE_MARKS, '$1').normalize('NFC');
  };

  const accept = (term: string, isPreserved: boolean): boolean => {
    const length = codePointLength(term);
    if (length === 0 || length > options.maxTokenLength) return false;
    if (isPreserved || DIGITS_ONLY.test(term)) return true;
    return length >= options.minTokenLength;
  };

  const tokenize = (text: string, wantParts?: PartsFilter): AnalyzedToken[] => {
    const tokens: AnalyzedToken[] = [];
    tokenRegExp.lastIndex = 0;
    for (let match = tokenRegExp.exec(text); match !== null; match = tokenRegExp.exec(text)) {
      const raw = match[0];
      const start = match.index;
      const end = start + raw.length;
      const ascii = ASCII_ONLY.test(raw);
      const isPreserved =
        preserved.size > 0 &&
        preserved.has(ascii ? raw.toLowerCase() : raw.normalize('NFKC').toLowerCase());
      const compoundTerm = normalizeTerm(raw);
      const compound = accept(compoundTerm, isPreserved) ? compoundTerm : null;
      const parts: TermSpan[] = [];
      // An ASCII token without uppercase letters, joiners, or underscores cannot split.
      const splittable = !ascii || ASCII_SPLITTABLE.test(raw);
      if (
        options.splitCompounds &&
        !isPreserved &&
        splittable &&
        (wantParts === undefined || wantParts(compoundTerm, ascii))
      ) {
        const seen = new Set<string>([compoundTerm]);
        const segments = splitSegments(raw, start);
        const candidates =
          segments.length > 1
            ? [...segments, ...segments.flatMap(splitCase)]
            : segments.flatMap(splitCase);
        for (const candidate of candidates) {
          const term = normalizeTerm(candidate.text);
          if (seen.has(term) || !accept(term, false)) continue;
          seen.add(term);
          parts.push({
            term,
            start: candidate.start,
            end: candidate.start + candidate.text.length,
          });
        }
      }
      tokens.push({ start, end, compound, parts });
    }
    return tokens;
  };

  return {
    options,
    fingerprint: analyzerFingerprint(options),
    tokenize: (text) => tokenize(text),
    scan: tokenize,
    indexTerms(text) {
      const terms: string[] = [];
      for (const token of tokenize(text)) {
        if (token.compound !== null) terms.push(token.compound);
        for (const part of token.parts) terms.push(part.term);
      }
      return terms;
    },
    queryTerms(text) {
      const terms: string[] = [];
      for (const token of tokenize(text)) {
        if (token.compound !== null) terms.push(token.compound);
      }
      return terms;
    },
  };
}

interface Piece {
  readonly text: string;
  readonly start: number;
}

/** Split a token on joiners and underscores; empty pieces are dropped. */
function splitSegments(raw: string, offset: number): Piece[] {
  const pieces: Piece[] = [];
  let last = 0;
  JOINER_OR_UNDERSCORE.lastIndex = 0;
  for (let m = JOINER_OR_UNDERSCORE.exec(raw); m !== null; m = JOINER_OR_UNDERSCORE.exec(raw)) {
    if (m.index > last) pieces.push({ text: raw.slice(last, m.index), start: offset + last });
    last = m.index + m[0].length;
  }
  if (last < raw.length) pieces.push({ text: raw.slice(last), start: offset + last });
  return pieces;
}

/**
 * Split a segment at case boundaries: `useEffect` -> use|Effect, `HTTPServer` ->
 * HTTP|Server, `getHTTP2Client` -> get|HTTP2|Client. Digits stay attached to the
 * letters before them.
 */
function splitCase(piece: Piece): Piece[] {
  if (ASCII_ONLY.test(piece.text)) return splitCaseAscii(piece);
  const chars = Array.from(piece.text);
  const pieces: Piece[] = [];
  let segmentStart = 0; // UTF-16 offset within piece.text
  let offset = 0;
  for (let i = 0; i < chars.length; i++) {
    const current = chars[i] ?? '';
    if (i > 0) {
      const previous = chars[i - 1] ?? '';
      const next = chars[i + 1] ?? '';
      const boundary =
        UPPER.test(current) &&
        (LOWER.test(previous) ||
          DIGIT.test(previous) ||
          (UPPER.test(previous) && LOWER.test(next)));
      if (boundary) {
        pieces.push({
          text: piece.text.slice(segmentStart, offset),
          start: piece.start + segmentStart,
        });
        segmentStart = offset;
      }
    }
    offset += current.length;
  }
  pieces.push({ text: piece.text.slice(segmentStart), start: piece.start + segmentStart });
  return pieces;
}

/** Same boundaries as `splitCase`, using character codes (ASCII only). */
function splitCaseAscii(piece: Piece): Piece[] {
  const text = piece.text;
  const isUpper = (c: number): boolean => c >= 65 && c <= 90;
  const isLower = (c: number): boolean => c >= 97 && c <= 122;
  const isDigit = (c: number): boolean => c >= 48 && c <= 57;
  const pieces: Piece[] = [];
  let segmentStart = 0;
  for (let i = 1; i < text.length; i++) {
    const current = text.charCodeAt(i);
    if (!isUpper(current)) continue;
    const previous = text.charCodeAt(i - 1);
    const next = i + 1 < text.length ? text.charCodeAt(i + 1) : -1;
    if (isLower(previous) || isDigit(previous) || (isUpper(previous) && isLower(next))) {
      pieces.push({ text: text.slice(segmentStart, i), start: piece.start + segmentStart });
      segmentStart = i;
    }
  }
  pieces.push({ text: text.slice(segmentStart), start: piece.start + segmentStart });
  return pieces;
}

function isIntIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}
