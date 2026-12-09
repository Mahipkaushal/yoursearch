import { open, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

import type { SafeFileSystem } from '@yoursearch/core';

import { compileGlob, normalizePattern, type CompiledGlob } from './glob.ts';

export type SafeFsErrorCode =
  | 'FILE_TOO_LARGE'
  | 'PATH_OUTSIDE_ROOT'
  | 'PATH_INVALID'
  | 'PATH_COLLISION'
  | 'NOT_A_FILE'
  | 'FILE_CHANGED';

export class SafeFsError extends Error {
  readonly code: SafeFsErrorCode;
  constructor(code: SafeFsErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface SafeFsOptions {
  /**
   * Absolute project root. It is canonicalized with the same native `realpath` used for
   * every path compared against it, so a root reached through a symbolic link (macOS
   * `/var` is `/private/var`) or a Windows 8.3 short name (`RUNNER~1`) still confines
   * correctly.
   */
  readonly root: string;
  /** Project-relative POSIX directories never listed or read (output and build directories). */
  readonly excluded: readonly string[];
  /** Receives non-fatal findings, such as a symbolic link that points outside the root. */
  readonly onWarning?: (code: string, path: string, message: string) => void;
}

/** Directory and file names never listed: dotfiles and dependency folders. */
function isHiddenName(name: string): boolean {
  return name.startsWith('.') || name === 'node_modules';
}

function within(child: string, parent: string): boolean {
  return child === parent || child.startsWith(`${parent}/`);
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Root-confined, read-only file access for adapters (CONTENT_MODEL section 5,
 * SECURITY_AND_PERFORMANCE section 2.9). Returned paths are NFC-normalized, project-relative
 * POSIX paths sorted by code point. Symbolic links are followed only when their real path
 * is inside the root; directory cycles are detected. Two entries of one directory whose
 * names differ only by case or Unicode normalization are an error, because they cannot
 * coexist on default Windows and macOS file systems (ARCHITECTURE section 6.3).
 */
export function createSafeFileSystem(options: SafeFsOptions): SafeFileSystem {
  /** Canonical root, resolved once on first use. */
  let rootPromise: Promise<string> | undefined;
  const realRoot = (): Promise<string> => (rootPromise ??= realpath(options.root));
  /** Logical (NFC) path to real absolute path, filled while listing. */
  const realPaths = new Map<string, string>();

  const insideRoot = (real: string, root: string): boolean => {
    const rel = relative(root, real);
    return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
  };
  const excluded = (logical: string): boolean => options.excluded.some((e) => within(logical, e));

  async function walk(
    globs: readonly CompiledGlob[],
    ignore: readonly CompiledGlob[],
  ): Promise<string[]> {
    const root = await realRoot();
    const results = new Set<string>();
    const bases = [...new Set(globs.map((g) => g.base))].sort(compare);
    // Walk each distinct base once; a base inside another base is covered by it.
    const roots = bases.filter((b, i) => !bases.slice(0, i).some((p) => p === '' || within(b, p)));
    for (const base of roots) {
      if (base.split('/').some(isHiddenName) || (base !== '' && excluded(base))) continue;
      const start = base === '' ? root : await resolveLogical(base);
      if (start === undefined) continue;
      const visited = new Set<string>();
      const stack: Array<{ logical: string; real: string }> = [{ logical: base, real: start }];
      while (stack.length > 0) {
        const { logical, real } = stack.pop() as { logical: string; real: string };
        const realDir = await realpath(real);
        if (visited.has(realDir)) continue;
        visited.add(realDir);
        let entries;
        try {
          entries = await readdir(real, { withFileTypes: true });
        } catch {
          continue;
        }
        const seen = new Map<string, string>();
        const children: Array<{ logical: string; real: string; dir: boolean }> = [];
        for (const entry of entries) {
          if (isHiddenName(entry.name)) continue;
          const name = entry.name.normalize('NFC');
          const childLogical = logical === '' ? name : `${logical}/${name}`;
          if (excluded(childLogical)) continue;
          const folded = name.toLowerCase();
          const clash = seen.get(folded);
          if (clash !== undefined) {
            throw new SafeFsError(
              'PATH_COLLISION',
              `${JSON.stringify(logical === '' ? clash : `${logical}/${clash}`)} and ` +
                `${JSON.stringify(childLogical)} differ only by case or Unicode normalization`,
            );
          }
          seen.set(folded, name);
          const childReal = join(real, entry.name);
          let isDir = entry.isDirectory();
          let isFile = entry.isFile();
          if (entry.isSymbolicLink()) {
            let target: string;
            try {
              target = await realpath(childReal);
            } catch {
              continue;
            }
            if (!insideRoot(target, root)) {
              options.onWarning?.(
                'SYMLINK_OUTSIDE_ROOT',
                childLogical,
                'symbolic link points outside the project root and was not followed',
              );
              continue;
            }
            const info = await stat(target);
            isDir = info.isDirectory();
            isFile = info.isFile();
          }
          if (isDir || isFile)
            children.push({ logical: childLogical, real: childReal, dir: isDir });
        }
        for (const child of children) {
          if (child.dir) stack.push({ logical: child.logical, real: child.real });
          else if (
            globs.some((g) => g.regex.test(child.logical)) &&
            !ignore.some((g) => g.regex.test(child.logical))
          ) {
            realPaths.set(child.logical, child.real);
            results.add(child.logical);
          }
        }
      }
    }
    return [...results].sort(compare);
  }

  /** Map a logical path to a real path inside the root, or undefined if it does not exist. */
  async function resolveLogical(logical: string): Promise<string | undefined> {
    const root = await realRoot();
    const known = realPaths.get(logical);
    const candidate = known ?? join(root, ...logical.split('/'));
    let real: string;
    try {
      real = await realpath(candidate);
    } catch {
      return undefined;
    }
    if (!insideRoot(real, root)) {
      throw new SafeFsError(
        'PATH_OUTSIDE_ROOT',
        `${JSON.stringify(logical)} resolves outside the project root`,
      );
    }
    return real;
  }

  async function fileFor(path: string): Promise<string> {
    let logical: string;
    try {
      logical = normalizePattern(path);
    } catch (error) {
      throw new SafeFsError('PATH_INVALID', error instanceof Error ? error.message : String(error));
    }
    if (logical.split('/').some((s) => isHiddenName(s)) || excluded(logical)) {
      throw new SafeFsError('PATH_INVALID', `${JSON.stringify(path)} is not readable by adapters`);
    }
    const real = await resolveLogical(logical);
    if (real === undefined)
      throw new SafeFsError('PATH_INVALID', `${JSON.stringify(path)} does not exist`);
    return real;
  }

  return {
    async glob(patterns, globOptions) {
      return walk(patterns.map(compileGlob), (globOptions?.ignore ?? []).map(compileGlob));
    },
    async stat(path) {
      const info = await stat(await fileFor(path));
      if (!info.isFile())
        throw new SafeFsError('NOT_A_FILE', `${JSON.stringify(path)} is not a file`);
      return { size: info.size };
    },
    async readFile(path, { maxBytes }) {
      const handle = await open(await fileFor(path), 'r');
      try {
        const info = await handle.stat();
        if (!info.isFile())
          throw new SafeFsError('NOT_A_FILE', `${JSON.stringify(path)} is not a file`);
        if (info.size > maxBytes) {
          throw new SafeFsError(
            'FILE_TOO_LARGE',
            `${JSON.stringify(path)} is larger than ${maxBytes} bytes`,
          );
        }
        // Read one byte past the expected size to catch files that grew since stat.
        const expected = info.size;
        const buffer = new Uint8Array(expected + 1);
        let length = 0;
        for (;;) {
          const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
          if (bytesRead === 0) break;
          length += bytesRead;
          if (length > expected) {
            throw length > maxBytes
              ? new SafeFsError(
                  'FILE_TOO_LARGE',
                  `${JSON.stringify(path)} is larger than ${maxBytes} bytes`,
                )
              : new SafeFsError(
                  'FILE_CHANGED',
                  `${JSON.stringify(path)} changed while it was read`,
                );
          }
          if (length === buffer.length) break;
        }
        return buffer.subarray(0, length);
      } finally {
        await handle.close();
      }
    },
  };
}
