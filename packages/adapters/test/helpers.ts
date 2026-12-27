import type {
  AdapterDiagnostic,
  ContentAdapter,
  DocumentDraft,
  IngestionLimits,
  SafeFileSystem,
} from '@yoursearch/core';
import { unified } from 'unified';

export const LIMITS: IngestionLimits = {
  markdownFileBytes: 2 * 1024 * 1024,
  jsonFileBytes: 20 * 1024 * 1024,
  frontmatterBytes: 64 * 1024,
  yamlAliasCount: 50,
  astDepth: 256,
  jsonRecordsPerFile: 50_000,
  documentsPerSource: 50_000,
};

export interface Logged extends AdapterDiagnostic {
  readonly level: 'info' | 'warn' | 'error' | 'invalid' | 'skip';
  readonly reason?: string;
}

/** Glob subset for tests: `**` and `*` only, matched against the whole path. */
function matcher(pattern: string): RegExp {
  const source = pattern
    .split('**/')
    .map((part) =>
      part
        .split('*')
        .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]*'),
    )
    .join('(?:.*/)?');
  return new RegExp(`^${source}$`);
}

export function memoryFs(files: Record<string, string | Uint8Array>): SafeFileSystem {
  const bytes = (path: string): Uint8Array => {
    const value = files[path];
    if (value === undefined) throw new Error(`ENOENT ${path}`);
    return typeof value === 'string' ? new TextEncoder().encode(value) : value;
  };
  return {
    glob: (patterns, options) => {
      const include = patterns.map(matcher);
      const ignore = (options?.ignore ?? []).map(matcher);
      return Promise.resolve(
        Object.keys(files)
          .filter((p) => include.some((r) => r.test(p)) && !ignore.some((r) => r.test(p)))
          .sort(),
      );
    },
    readFile: (path, { maxBytes }) => {
      const data = bytes(path);
      if (data.length > maxBytes)
        return Promise.reject(Object.assign(new Error('too large'), { code: 'FILE_TOO_LARGE' }));
      return Promise.resolve(data);
    },
    stat: (path) => Promise.resolve({ size: bytes(path).length }),
  };
}

export async function run<O>(
  adapter: ContentAdapter<O>,
  rawOptions: unknown,
  files: Record<string, string | Uint8Array>,
  limits: Partial<IngestionLimits> = {},
): Promise<{ drafts: DocumentDraft[]; logged: Logged[] }> {
  const logged: Logged[] = [];
  const log =
    (level: Logged['level']) =>
    (d: AdapterDiagnostic & { reason?: string }): void => {
      logged.push({ level, ...d });
    };
  const drafts: DocumentDraft[] = [];
  for await (const draft of adapter.load({
    source: { id: 'src', options: adapter.parseOptions(rawOptions) },
    limits: { ...LIMITS, ...limits },
    logger: {
      info: log('info'),
      warn: log('warn'),
      error: log('error'),
      invalid: log('invalid'),
      skip: log('skip'),
    },
    signal: { aborted: false },
    fs: memoryFs(files),
  })) {
    drafts.push(draft);
  }
  return { drafts, logged };
}

/**
 * Runs `work` and records every text that reaches a unified parser meanwhile, in order. It
 * replaces the `parse` method that all processors share, so it sees the adapters' parsers without
 * their help. This is how a test shows that a hostile text was rejected before parsing: how long
 * that took would depend on the machine and its load.
 */
export async function recordParses<T>(
  work: () => Promise<T>,
): Promise<{ readonly value: T; readonly parsed: readonly string[] }> {
  const shared = Object.getPrototypeOf(unified()) as { parse: (file: unknown) => unknown };
  const original = shared.parse;
  const parsed: string[] = [];
  shared.parse = function (this: unknown, file: unknown): unknown {
    parsed.push(String(file));
    return original.call(this, file);
  };
  try {
    return { value: await work(), parsed };
  } finally {
    shared.parse = original;
  }
}
