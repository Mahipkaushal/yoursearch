import type { AdapterContext, SafeFileSystem } from '@yoursearch/core';
import { z } from 'zod';

import { decodeText } from './decode.ts';
import { urlMappingSchema } from './url-mapping.ts';

/** Options shared by file-based adapters (CONTENT_MODEL section 6). */
export const fileSourceShape = {
  /** Globs relative to the project root. */
  include: z.array(z.string().min(1)).min(1),
  /** Globs to leave out. Dotfiles and `node_modules` are always excluded. */
  exclude: z.array(z.string().min(1)).optional(),
  /** Base directory for natural keys. Defaults to the common static prefix of `include`. */
  root: z.string().optional(),
  url: urlMappingSchema.optional(),
  /** Default BCP 47 language for documents of this source. */
  language: z.string().optional(),
};

export interface FileSourceOptions {
  readonly include: readonly string[];
  readonly exclude?: readonly string[] | undefined;
  readonly root?: string | undefined;
  readonly language?: string | undefined;
}

export interface SourceFile {
  /** Project-relative POSIX path. */
  readonly path: string;
  /** Path relative to the source root, without extension, e.g. `guide/install`. */
  readonly key: string;
  readonly text: string;
}

const MAGIC = /[*?[\]{}!]/;

/** The common directory prefix of the patterns before any glob magic. */
export function staticBase(patterns: readonly string[]): string {
  let common: string[] | undefined;
  for (const pattern of patterns) {
    const segments = pattern.replaceAll('\\', '/').split('/');
    const base: string[] = [];
    for (const segment of segments.slice(0, -1)) {
      if (MAGIC.test(segment)) break;
      if (segment === '' || segment === '.') continue;
      base.push(segment);
    }
    if (common === undefined) common = base;
    else {
      let i = 0;
      while (i < common.length && i < base.length && common[i] === base[i]) i++;
      common = common.slice(0, i);
    }
  }
  return (common ?? []).join('/');
}

function normalizeRoot(root: string): string {
  return root
    .replaceAll('\\', '/')
    .split('/')
    .filter((s) => s !== '' && s !== '.')
    .join('/');
}

export function requireFs(context: AdapterContext<unknown>, adapter: string): SafeFileSystem {
  if (context.fs === undefined) {
    throw new Error(`the ${adapter} adapter needs the filesystem capability`);
  }
  return context.fs;
}

const hasCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;

/**
 * Yield the source's files as text, in sorted order. Oversized and binary files are
 * skipped with a diagnostic; invalid UTF-8 is decoded with replacement characters and a
 * warning. Files whose extension `accept` rejects are ignored.
 */
export async function* readSourceFiles(
  context: AdapterContext<FileSourceOptions>,
  adapter: string,
  accept: (path: string) => boolean,
  maxBytes: number,
): AsyncGenerator<SourceFile> {
  const fs = requireFs(context, adapter);
  const options = context.source.options;
  const root = normalizeRoot(options.root ?? staticBase(options.include));
  let paths: string[];
  try {
    paths = await fs.glob(
      options.include,
      options.exclude === undefined ? {} : { ignore: options.exclude },
    );
  } catch (error) {
    context.logger.error({
      code: 'SOURCE_GLOB_FAILED',
      message: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  for (const path of paths) {
    if (context.signal.aborted) return;
    if (!accept(path)) continue;
    if (root !== '' && !path.startsWith(`${root}/`)) {
      context.logger.error({
        code: 'SOURCE_ROOT_MISMATCH',
        location: path,
        message: `file is outside the source root ${JSON.stringify(root)}`,
      });
      continue;
    }
    let bytes: Uint8Array;
    try {
      const { size } = await fs.stat(path);
      if (size > maxBytes) throw Object.assign(new Error('too large'), { code: 'FILE_TOO_LARGE' });
      bytes = await fs.readFile(path, { maxBytes });
    } catch (error) {
      if (hasCode(error, 'FILE_TOO_LARGE')) {
        context.logger.skip({
          code: 'FILE_TOO_LARGE',
          reason: 'FILE_TOO_LARGE',
          location: path,
          message: `file is larger than the ${maxBytes}-byte limit`,
        });
        continue;
      }
      context.logger.error({
        code: 'FILE_READ_FAILED',
        location: path,
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const decoded = decodeText(bytes);
    if (!decoded.ok) {
      context.logger.skip({
        code: 'NOT_TEXT',
        reason: 'NOT_TEXT',
        location: path,
        message: 'file contains NUL bytes and looks binary',
      });
      continue;
    }
    if (decoded.replaced) {
      context.logger.warn({
        code: 'INVALID_UTF8',
        location: path,
        message: 'invalid UTF-8 sequences were replaced with U+FFFD',
      });
    }
    const relative = root === '' ? path : path.slice(root.length + 1);
    const key = relative.replace(/\.[^./]+$/, '');
    yield { path, key, text: decoded.text };
  }
}
