import { posix } from 'node:path';

import { ConfigError } from './errors.ts';

/**
 * Normalize a configured path to a project-relative POSIX path (ARCHITECTURE section 6.3,
 * SECURITY_AND_PERFORMANCE section 2.9). Backslashes are treated as separators, `./` and
 * confined `..` segments are resolved lexically, and the result is NFC-normalized.
 * Absolute paths, drive letters, UNC paths, NUL bytes, and paths that escape the root
 * are rejected. Returns `'.'` for the root itself.
 */
export function normalizeProjectPath(input: string, label: string): string {
  if (input.length === 0) throw pathError(label, 'must not be empty');
  if (input.includes('\0')) throw pathError(label, 'must not contain NUL characters');
  const slashed = input.replaceAll('\\', '/');
  if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed)) {
    throw pathError(label, `must be relative to the project root, got ${JSON.stringify(input)}`);
  }
  const normalized = posix.normalize(slashed).replace(/\/+$/, '').normalize('NFC');
  const result = normalized === '' ? '.' : normalized;
  if (result === '..' || result.startsWith('../')) {
    throw pathError(label, `escapes the project root: ${JSON.stringify(input)}`);
  }
  return result;
}

/** True when `child` is `parent` or inside it (both project-relative POSIX paths). */
export function isWithin(child: string, parent: string): boolean {
  if (parent === '.') return true;
  return child === parent || child.startsWith(`${parent}/`);
}

function pathError(label: string, message: string): ConfigError {
  return new ConfigError('CONFIG_PATH_INVALID', `${label} ${message}`, [{ path: label, message }]);
}
