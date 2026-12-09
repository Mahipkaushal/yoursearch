import { posix } from 'node:path';

/**
 * A small, deterministic glob matcher for source patterns, written in-house so path
 * confinement, symbolic-link handling, and ordering stay under the pipeline's control
 * (TECHNICAL_DECISIONS TD-26). Supported syntax:
 *
 * - `*` any characters except `/`; `?` one character except `/`
 * - `**` as a whole segment: zero or more directories
 * - `{a,b}` alternatives (not nested); `[abc]`, `[a-z]`, `[!abc]` character classes
 *
 * Matching is case-sensitive and runs on NFC-normalized, project-relative POSIX paths.
 */
export interface CompiledGlob {
  readonly pattern: string;
  /** Directory to start walking from: the static prefix before any glob syntax. */
  readonly base: string;
  readonly regex: RegExp;
}

export class GlobError extends Error {
  readonly code = 'GLOB_INVALID';
}

const MAGIC = /[*?[\]{}]/;

/**
 * Normalize a pattern to a project-relative POSIX glob: backslashes become `/`, `./` and
 * `..` segments in the static prefix are resolved lexically, and patterns that are absolute
 * or escape the project root are rejected.
 */
export function normalizePattern(pattern: string): string {
  if (pattern.length === 0) throw new GlobError('glob pattern must not be empty');
  if (pattern.includes('\0')) throw new GlobError('glob pattern must not contain NUL');
  const slashed = pattern.replaceAll('\\', '/').normalize('NFC');
  if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed)) {
    throw new GlobError(`glob ${JSON.stringify(pattern)} must be relative to the project root`);
  }
  const segments = slashed.split('/').filter((s) => s !== '' && s !== '.');
  const firstMagic = segments.findIndex((s) => MAGIC.test(s));
  const magicIndex = firstMagic === -1 ? segments.length : firstMagic;
  if (segments.slice(magicIndex).includes('..')) {
    throw new GlobError(`glob ${JSON.stringify(pattern)} must not use '..' after a wildcard`);
  }
  const prefix = posix.normalize(segments.slice(0, magicIndex).join('/') || '.');
  if (prefix === '..' || prefix.startsWith('../')) {
    throw new GlobError(`glob ${JSON.stringify(pattern)} escapes the project root`);
  }
  return [...(prefix === '.' ? [] : [prefix]), ...segments.slice(magicIndex)].join('/');
}

export function compileGlob(input: string): CompiledGlob {
  const pattern = normalizePattern(input);
  const segments = pattern.split('/');
  const baseSegments: string[] = [];
  for (const segment of segments.slice(0, -1)) {
    if (MAGIC.test(segment)) break;
    baseSegments.push(segment);
  }
  let source = '';
  segments.forEach((segment, i) => {
    const last = i === segments.length - 1;
    if (segment === '**') {
      source += last ? '.*' : '(?:[^/]+/)*';
      return;
    }
    source += segmentSource(segment, input) + (last ? '' : '/');
  });
  return { pattern, base: baseSegments.join('/'), regex: new RegExp(`^${source}$`, 'u') };
}

function segmentSource(segment: string, pattern: string): string {
  let out = '';
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i] as string;
    if (c === '*') {
      if (segment[i + 1] === '*') {
        throw new GlobError(`glob ${JSON.stringify(pattern)}: '**' must be a whole path segment`);
      }
      out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '[') {
      const end = segment.indexOf(']', i + 2);
      if (end === -1) throw new GlobError(`glob ${JSON.stringify(pattern)}: unclosed '['`);
      let body = segment.slice(i + 1, end);
      const negate = body.startsWith('!') || body.startsWith('^');
      if (negate) body = body.slice(1);
      const escaped = body.replace(/[\\\]^]/g, '\\$&');
      out += negate ? `[^/${escaped}]` : `[${escaped}]`;
      i = end;
    } else if (c === '{') {
      const end = segment.indexOf('}', i + 1);
      if (end === -1) throw new GlobError(`glob ${JSON.stringify(pattern)}: unclosed '{'`);
      const options = segment.slice(i + 1, end).split(',');
      if (options.some((o) => /[{}[\]*?]/.test(o))) {
        throw new GlobError(`glob ${JSON.stringify(pattern)}: '{}' alternatives must be literal`);
      }
      out += `(?:${options.map(escapeRegex).join('|')})`;
      i = end;
    } else if (c === '}' || c === ']') {
      throw new GlobError(`glob ${JSON.stringify(pattern)}: unexpected '${c}'`);
    } else out += escapeRegex(c);
  }
  return out;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}
