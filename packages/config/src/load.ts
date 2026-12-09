import { lstat, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ConfigError } from './errors.ts';
import { resolveConfig, type ResolveContext, type ResolvedConfig } from './resolve.ts';

/** Data-only configuration file, loaded by default. */
export const JSON_CONFIG_FILE = 'yoursearch.config.json';
/** Code configuration files. Loading one executes it; requires `allowCodeConfig`. */
export const CODE_CONFIG_FILES: readonly string[] = [
  'yoursearch.config.ts',
  'yoursearch.config.mts',
  'yoursearch.config.mjs',
  'yoursearch.config.js',
];
const CODE_EXTENSIONS = new Set(['.ts', '.mts', '.mjs', '.js', '.cjs', '.cts']);
const MAX_JSON_CONFIG_BYTES = 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface LoadConfigOptions extends Omit<ResolveContext, 'projectRoot'> {
  /** Directory to search for a configuration file, and base for a relative `file`. */
  readonly cwd: string;
  /** Explicit configuration file. Its directory becomes the project root. */
  readonly file?: string;
  /**
   * Allow loading a code configuration (`.ts`, `.mts`, `.mjs`, `.js`). Loading one runs
   * it with the full permissions of the current process; it is not sandboxed. Off by
   * default; the CLI enables it only with `--allow-code-config`.
   */
  readonly allowCodeConfig?: boolean;
  /** Called with the absolute path just before a code configuration is executed. */
  readonly beforeExecute?: (file: string) => void;
}

export interface ConfigFileInfo {
  /** Absolute path of the configuration file. */
  readonly path: string;
  readonly kind: 'json' | 'code';
}

export type LoadedConfig = ResolvedConfig & { readonly configFile: ConfigFileInfo };

/**
 * Find, load, and resolve the project configuration.
 *
 * - `yoursearch.config.json` is data only and never executes code.
 * - A code configuration is executed only when `allowCodeConfig` is true. A code file is
 *   never loaded as a fallback for a missing or invalid JSON configuration.
 * - More than one configuration file in the directory is an error; pass `file`.
 */
export async function loadConfig(options: LoadConfigOptions): Promise<LoadedConfig> {
  const file =
    options.file === undefined ? await discover(options.cwd) : resolve(options.cwd, options.file);
  const kind = configKind(file);
  if (kind === 'code' && options.allowCodeConfig !== true) {
    throw new ConfigError(
      'CONFIG_CODE_NOT_ALLOWED',
      `${basename(file)} is a code configuration. Loading it executes it with the full ` +
        'permissions of this process. Pass --allow-code-config if you trust it, or use ' +
        `${JSON_CONFIG_FILE} instead.`,
    );
  }
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(file);
  } catch (cause) {
    throw new ConfigError('CONFIG_NOT_FOUND', `cannot read ${file}`, [], { cause });
  }
  if (!info.isFile()) throw new ConfigError('CONFIG_UNREADABLE', `${file} is not a file`);
  const projectRoot = await realpath(dirname(file));

  const raw =
    kind === 'json' ? await readJsonConfig(file, info.size) : await importCodeConfig(file, options);
  if (kind === 'json' && typeof raw === 'object' && raw !== null && 'adapters' in raw) {
    throw new ConfigError('CONFIG_INVALID', 'the configuration is invalid', [
      {
        path: 'adapters',
        message:
          'custom adapters can only be registered in a code configuration (--allow-code-config)',
      },
    ]);
  }

  const resolved = resolveConfig(raw, {
    projectRoot,
    ...(options.allowUnsafeLimits === undefined
      ? {}
      : { allowUnsafeLimits: options.allowUnsafeLimits }),
    ...(options.allowHttp === undefined ? {} : { allowHttp: options.allowHttp }),
  });
  await assertOutDirConfined(projectRoot, resolved.outDir);
  const warnings =
    kind === 'code'
      ? [
          {
            code: 'CONFIG_CODE_EXECUTED',
            level: 'info' as const,
            message: `Executed the code configuration ${basename(file)} (--allow-code-config).`,
          },
          ...resolved.warnings,
        ]
      : resolved.warnings;
  return { ...resolved, warnings, configFile: { path: file, kind } };
}

async function discover(cwd: string): Promise<string> {
  const candidates = [JSON_CONFIG_FILE, ...CODE_CONFIG_FILES].map((name) => join(cwd, name));
  const found: string[] = [];
  for (const candidate of candidates) {
    try {
      if ((await lstat(candidate)).isFile()) found.push(candidate);
    } catch {
      // Not present.
    }
  }
  if (found.length === 0) {
    throw new ConfigError(
      'CONFIG_NOT_FOUND',
      `no ${JSON_CONFIG_FILE} in ${cwd}. Run \`yoursearch init\` to create one, or pass --config.`,
    );
  }
  if (found.length > 1) {
    throw new ConfigError(
      'CONFIG_AMBIGUOUS',
      `found several configuration files (${found.map((f) => basename(f)).join(', ')}); ` +
        'pass the one to use with --config',
    );
  }
  return found[0] as string;
}

function configKind(file: string): 'json' | 'code' {
  const ext = extname(file).toLowerCase();
  if (ext === '.json') return 'json';
  if (CODE_EXTENSIONS.has(ext)) return 'code';
  throw new ConfigError(
    'CONFIG_UNREADABLE',
    `unsupported configuration file type ${JSON.stringify(ext)}; use ${JSON_CONFIG_FILE}`,
  );
}

async function readJsonConfig(file: string, size: number): Promise<unknown> {
  if (size > MAX_JSON_CONFIG_BYTES) {
    throw new ConfigError('CONFIG_UNREADABLE', `${basename(file)} is larger than 1 MiB`);
  }
  let text = await readFile(file, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // byte order mark
  try {
    return JSON.parse(text, (key: string, value: unknown) => {
      if (FORBIDDEN_KEYS.has(key)) throw new ForbiddenKeyError(key);
      return value;
    }) as unknown;
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new ConfigError(
      'CONFIG_UNREADABLE',
      `${basename(file)} is not valid JSON: ${reason}`,
      [],
      {
        cause,
      },
    );
  }
}

class ForbiddenKeyError extends Error {
  constructor(key: string) {
    super(`the key ${JSON.stringify(key)} is not allowed`);
  }
}

async function importCodeConfig(file: string, options: LoadConfigOptions): Promise<unknown> {
  options.beforeExecute?.(file);
  let module: { default?: unknown };
  try {
    module = (await import(pathToFileURL(file).href)) as { default?: unknown };
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new ConfigError('CONFIG_UNREADABLE', `failed to load ${basename(file)}: ${reason}`, [], {
      cause,
    });
  }
  if (module.default === undefined) {
    throw new ConfigError(
      'CONFIG_INVALID',
      `${basename(file)} must have a default export, e.g. export default defineConfig({ ... })`,
    );
  }
  return module.default;
}

/**
 * The output directory, or its nearest existing ancestor, must resolve (after symbolic
 * links) inside the project root.
 */
async function assertOutDirConfined(projectRoot: string, outDir: string): Promise<void> {
  let current = join(projectRoot, ...outDir.split('/'));
  for (;;) {
    let real: string;
    try {
      real = await realpath(current);
    } catch {
      const parent = dirname(current);
      if (parent === current) return;
      current = parent;
      continue;
    }
    const rel = relative(projectRoot, real);
    if (rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) {
      throw new ConfigError(
        'CONFIG_PATH_INVALID',
        `outDir resolves outside the project root through a symbolic link: ${outDir}`,
        [{ path: 'outDir', message: 'resolves outside the project root' }],
      );
    }
    return;
  }
}
