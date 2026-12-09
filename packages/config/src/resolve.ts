import { isAbsolute } from 'node:path';

import type { ContentAdapter, IndexSettings } from '@yoursearch/core';
import type { z } from 'zod';

import { ConfigError, type ConfigIssue, type ConfigWarning } from './errors.ts';
import {
  DEFAULT_BUDGETS,
  DEFAULT_LIMITS,
  HARD_CEILINGS,
  type BuildBudgets,
  type ResolvedLimits,
} from './limits.ts';
import { normalizeProjectPath } from './paths.ts';
import { configSchema, type ConfigInput } from './schema.ts';

/** A configuration as written in a code config: the JSON shape plus custom adapters. */
export interface UserConfig extends ConfigInput {
  /**
   * Custom adapters, registered alongside the built-ins. Only possible in a code config
   * (loaded with `allowCodeConfig`) or when calling the programmatic API.
   */
  readonly adapters?: readonly ContentAdapter[];
}

export interface ResolvedSource {
  readonly id: string;
  readonly adapter: string;
  readonly type?: string;
  readonly onInvalid: 'error' | 'skip';
  /** Raw adapter options; the adapter's `parseOptions` validates them. */
  readonly options: unknown;
}

export interface ResolvedConfig {
  /** Absolute path of the project root. Never written to artifacts. */
  readonly projectRoot: string;
  /** Output directory, project-relative POSIX. */
  readonly outDir: string;
  readonly sources: readonly ResolvedSource[];
  /** Index settings passed to `@yoursearch/core` `buildIndex`. */
  readonly index: IndexSettings;
  readonly site: { readonly baseUrl?: string; readonly allowHttp: boolean };
  readonly includeDrafts: boolean;
  readonly onInvalid: 'error' | 'skip';
  readonly dedupe: {
    readonly ids: 'error' | 'first';
    readonly urls: 'first' | 'error';
    readonly content: 'warn' | 'off';
  };
  readonly limits: ResolvedLimits;
  readonly budgets: BuildBudgets;
  /** Custom adapters from a code config or the programmatic API. */
  readonly adapters: readonly ContentAdapter[];
  /** Non-fatal findings, such as risky switches, to report as build diagnostics. */
  readonly warnings: readonly ConfigWarning[];
}

export interface ResolveContext {
  /** Absolute project root. Configured paths are confined to it. */
  readonly projectRoot: string;
  /** Allow limits above their hard ceilings (CLI `--allow-unsafe-limits`). */
  readonly allowUnsafeLimits?: boolean;
  /** Confirms `site.allowHttp` (CLI `--allow-http`), so `--strict` builds accept it. */
  readonly allowHttp?: boolean;
}

const RESERVED_ROOTS = new Set(['.yoursearch', '.git']);

/** Identity helper that gives a code config its type. */
export function defineConfig(config: UserConfig): UserConfig {
  return config;
}

/**
 * Validate a raw configuration and resolve defaults. Throws `ConfigError` with every
 * schema issue. Performs no I/O.
 */
export function resolveConfig(raw: unknown, ctx: ResolveContext): ResolvedConfig {
  if (!isAbsolute(ctx.projectRoot)) {
    throw new ConfigError('CONFIG_PATH_INVALID', 'projectRoot must be an absolute path');
  }
  const { adapters, rest } = splitAdapters(raw);
  const parsed = configSchema.safeParse(rest);
  if (!parsed.success) {
    throw new ConfigError(
      'CONFIG_INVALID',
      'the configuration is invalid',
      zodIssues(parsed.error),
    );
  }
  const config = parsed.data;
  const warnings: ConfigWarning[] = [];
  const issues: ConfigIssue[] = [];

  const outDir = normalizeProjectPath(config.outDir ?? 'public/yoursearch', 'outDir');
  const first = outDir.split('/')[0] ?? '';
  if (outDir === '.') issues.push({ path: 'outDir', message: 'must not be the project root' });
  else if (RESERVED_ROOTS.has(first))
    issues.push({ path: 'outDir', message: `must not be inside ${first}/` });
  else if (outDir.split('/').includes('node_modules'))
    issues.push({ path: 'outDir', message: 'must not be inside node_modules' });

  const seen = new Set<string>();
  config.sources.forEach((source, i) => {
    if (seen.has(source.id))
      issues.push({ path: `sources[${i}].id`, message: `duplicate source id ${source.id}` });
    seen.add(source.id);
  });

  const allowHttp = config.site?.allowHttp ?? false;
  if (allowHttp) {
    warnings.push({
      code: 'CONFIG_ALLOW_HTTP',
      level: ctx.allowHttp === true ? 'info' : 'warning',
      message: 'site.allowHttp is on: absolute http: document URLs are accepted.',
    });
  }
  let baseUrl: string | undefined;
  if (config.site?.baseUrl !== undefined) {
    baseUrl = normalizeBaseUrl(config.site.baseUrl, allowHttp, issues);
  }

  const limits: ResolvedLimits = { ...DEFAULT_LIMITS, ...compact(config.limits ?? {}) };
  for (const [key, ceiling] of Object.entries(HARD_CEILINGS) as Array<
    [keyof ResolvedLimits, number]
  >) {
    if (limits[key] <= ceiling) continue;
    if (ctx.allowUnsafeLimits === true) {
      warnings.push({
        code: 'CONFIG_UNSAFE_LIMIT',
        level: 'info',
        message: `limits.${key} (${limits[key]}) is above its hard ceiling (${ceiling}), allowed by --allow-unsafe-limits.`,
      });
    } else {
      issues.push({
        path: `limits.${key}`,
        message: `${limits[key]} is above the hard ceiling of ${ceiling}; pass --allow-unsafe-limits to raise it`,
      });
    }
  }

  const budgets: BuildBudgets = { ...DEFAULT_BUDGETS, ...compact(config.budgets ?? {}) };
  if (budgets.warnIndexRawBytes > budgets.maxIndexRawBytes)
    issues.push({ path: 'budgets.warnIndexRawBytes', message: 'must not exceed maxIndexRawBytes' });
  if (budgets.warnIndexTransferBytes > budgets.maxIndexTransferBytes) {
    issues.push({
      path: 'budgets.warnIndexTransferBytes',
      message: 'must not exceed maxIndexTransferBytes',
    });
  }

  const adapterNames = new Set<string>();
  adapters.forEach((adapter, i) => {
    const problem = adapterProblem(adapter);
    if (problem !== undefined) issues.push({ path: `adapters[${i}]`, message: problem });
    else if (adapterNames.has(adapter.name))
      issues.push({ path: `adapters[${i}]`, message: `duplicate adapter name ${adapter.name}` });
    else adapterNames.add(adapter.name);
  });

  if (issues.length > 0) {
    throw new ConfigError('CONFIG_INVALID', 'the configuration is invalid', issues);
  }

  const onInvalid = config.onInvalid ?? 'error';
  const index = compact({
    fields: config.fields,
    ranking: config.ranking,
    query: config.query,
    analyzer: config.analyzer,
    filters: config.filters,
    store: config.store,
    docStore: config.docStore,
  }) as IndexSettings;

  return {
    projectRoot: ctx.projectRoot,
    outDir,
    sources: config.sources.map((source) => ({
      id: source.id,
      adapter: source.adapter,
      ...(source.type === undefined ? {} : { type: source.type }),
      onInvalid: source.onInvalid ?? onInvalid,
      options: source.options ?? {},
    })),
    index,
    site: { ...(baseUrl === undefined ? {} : { baseUrl }), allowHttp },
    includeDrafts: config.includeDrafts ?? false,
    onInvalid,
    dedupe: {
      ids: config.dedupe?.ids ?? 'error',
      urls: config.dedupe?.urls ?? 'first',
      content: config.dedupe?.content ?? 'warn',
    },
    limits,
    budgets,
    adapters,
    warnings,
  };
}

function splitAdapters(raw: unknown): { adapters: ContentAdapter[]; rest: unknown } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || !('adapters' in raw)) {
    return { adapters: [], rest: raw };
  }
  const { adapters, ...rest } = raw;
  if (adapters === undefined) return { adapters: [], rest };
  if (!Array.isArray(adapters)) {
    throw new ConfigError('CONFIG_INVALID', 'the configuration is invalid', [
      { path: 'adapters', message: 'must be an array of adapter objects' },
    ]);
  }
  return { adapters: adapters as ContentAdapter[], rest };
}

function adapterProblem(adapter: unknown): string | undefined {
  if (typeof adapter !== 'object' || adapter === null) return 'must be an adapter object';
  const a = adapter as Record<string, unknown>;
  if (typeof a.name !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(a.name))
    return 'name must be a lowercase adapter name';
  if (typeof a.version !== 'string' || a.version.length === 0) return 'version must be a string';
  if (!Array.isArray(a.capabilities)) return 'capabilities must be an array';
  if (typeof a.parseOptions !== 'function') return 'parseOptions must be a function';
  if (typeof a.load !== 'function') return 'load must be a function';
  return undefined;
}

function normalizeBaseUrl(
  input: string,
  allowHttp: boolean,
  issues: ConfigIssue[],
): string | undefined {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    issues.push({ path: 'site.baseUrl', message: 'must be an absolute URL' });
    return undefined;
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowHttp)) {
    issues.push({
      path: 'site.baseUrl',
      message: 'must use https: (http: requires site.allowHttp)',
    });
  }
  if (url.username !== '' || url.password !== '')
    issues.push({ path: 'site.baseUrl', message: 'must not contain credentials' });
  if (url.search !== '' || url.hash !== '')
    issues.push({ path: 'site.baseUrl', message: 'must not contain a query or fragment' });
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** Drop keys whose value is `undefined`, recursively, for `exactOptionalPropertyTypes`. */
function compact<T extends object>(value: T): { [K in keyof T]-?: Exclude<T[K], undefined> } {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined) continue;
    out[key] = typeof v === 'object' && v !== null && !Array.isArray(v) ? compact(v as object) : v;
  }
  return out as { [K in keyof T]-?: Exclude<T[K], undefined> };
}

function zodIssues(error: z.ZodError): ConfigIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path
      .map((part, i) =>
        typeof part === 'number' ? `[${part}]` : `${i === 0 ? '' : '.'}${String(part)}`,
      )
      .join(''),
    message: issue.message,
  }));
}
