import type { AdapterContext, ContentAdapter, DocumentDraft } from '@yoursearch/core';
import { z } from 'zod';

import { fileSourceShape, readSourceFiles } from './internal/file-source.ts';
import { authorsOf, MarkdownTooComplexError, markdownToText } from './internal/markdown-adapter.ts';
import { formatIssues } from './internal/options.ts';
import { VERSION } from './version.ts';

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const SEGMENT = /^[A-Za-z0-9_$-]+(\[\])?$/;

/** A record field path: dot-separated, `[]` maps over an array (`team[].name`). */
const fieldPath = z
  .string()
  .min(1)
  .refine(
    (p) => p.split('.').every((s) => SEGMENT.test(s) && !FORBIDDEN.has(s.replace('[]', ''))),
    { error: 'must be a dot path such as "github.stars" or "team[].name"' },
  );
const pathList = z.union([fieldPath, z.array(fieldPath).min(1)]);

const optionsSchema = z.strictObject({
  include: fileSourceShape.include,
  exclude: fileSourceShape.exclude,
  root: fileSourceShape.root,
  language: fileSourceShape.language,
  /** Dot path to the array of records. Without it the root must be an array or one record. */
  records: z
    .string()
    .regex(/^[A-Za-z0-9_$-]+(\.[A-Za-z0-9_$-]+)*$/)
    .refine((p) => p.split('.').every((s) => !FORBIDDEN.has(s)), { error: 'forbidden key' })
    .optional(),
  /** `'markdown'` runs mapped content through the Markdown-to-text pipeline. */
  contentFormat: z.enum(['text', 'markdown']).optional(),
  map: z.strictObject({
    id: fieldPath.optional(),
    type: fieldPath.optional(),
    title: fieldPath,
    description: fieldPath.optional(),
    content: pathList.optional(),
    code: pathList.optional(),
    /** A field path, or a template such as `/projects/{slug}` (values are URL-encoded). */
    url: z.string().min(1).optional(),
    tags: fieldPath.optional(),
    authors: fieldPath.optional(),
    publishedAt: fieldPath.optional(),
    modifiedAt: fieldPath.optional(),
    language: fieldPath.optional(),
    draft: fieldPath.optional(),
    metadata: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/), fieldPath).optional(),
  }),
});

export type JsonOptions = z.infer<typeof optionsSchema>;

class RecordError extends Error {
  readonly code: string;
  constructor(message: string, code = 'JSON_RECORD_INVALID') {
    super(message);
    this.code = code;
  }
}

/** JSON adapter: records from `.json` files mapped to documents (CONTENT_MODEL section 6.3). */
export const jsonAdapter: ContentAdapter<JsonOptions> = {
  name: 'json',
  version: VERSION,
  capabilities: ['filesystem'],
  parseOptions(raw: unknown): JsonOptions {
    const parsed = optionsSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`invalid json options:${formatIssues(parsed.error)}`);
    return parsed.data;
  },
  async *load(context: AdapterContext<JsonOptions>): AsyncIterable<DocumentDraft> {
    const options = context.source.options;
    const accept = (path: string): boolean => path.toLowerCase().endsWith('.json');
    for await (const file of readSourceFiles(
      context,
      'json',
      accept,
      context.limits.jsonFileBytes,
    )) {
      let data: unknown;
      try {
        data = JSON.parse(file.text, (key: string, value: unknown) => {
          if (FORBIDDEN.has(key))
            throw new RecordError(`the key ${JSON.stringify(key)} is not allowed`);
          return value;
        });
      } catch (error) {
        context.logger.invalid({
          code: error instanceof RecordError ? 'JSON_FORBIDDEN_KEY' : 'JSON_SYNTAX_ERROR',
          location: file.path,
          message: error instanceof Error ? error.message : String(error),
        });
        continue;
      }

      let records: unknown[];
      let basePointer: string;
      let single = false;
      if (options.records !== undefined) {
        const segments = options.records.split('.');
        const value = segments.reduce<unknown>((v, s) => ownProperty(v, s), data);
        if (!Array.isArray(value)) {
          context.logger.invalid({
            code: 'JSON_RECORDS_NOT_ARRAY',
            location: file.path,
            message: `records path ${JSON.stringify(options.records)} is not an array`,
          });
          continue;
        }
        records = value;
        basePointer = segments.map((s) => `/${escapePointer(s)}`).join('');
      } else if (Array.isArray(data)) {
        records = data;
        basePointer = '';
      } else {
        records = [data];
        basePointer = '';
        single = true;
      }
      if (records.length > context.limits.jsonRecordsPerFile) {
        context.logger.error({
          code: 'JSON_TOO_MANY_RECORDS',
          location: file.path,
          message: `${records.length} records exceed the limit of ${context.limits.jsonRecordsPerFile}`,
        });
        continue;
      }

      for (let i = 0; i < records.length; i++) {
        if (context.signal.aborted) return;
        const pointer = single ? '' : `${basePointer}/${i}`;
        try {
          yield mapRecord(context, file, records[i], pointer);
        } catch (error) {
          if (!(error instanceof RecordError)) throw error;
          context.logger.invalid({
            code: error.code,
            location: file.path,
            ...(pointer === '' ? {} : { pointer }),
            message: error.message,
          });
        }
      }
    }
  },
};

function mapRecord(
  context: AdapterContext<JsonOptions>,
  file: { path: string; key: string },
  record: unknown,
  pointer: string,
): DocumentDraft {
  if (typeof record !== 'object' || record === null || Array.isArray(record)) {
    throw new RecordError('record must be an object');
  }
  const { map, contentFormat } = context.source.options;
  const str = (path: string | undefined, field: string): string | undefined => {
    if (path === undefined) return undefined;
    const value = resolvePath(record, path);
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    throw new RecordError(`${field} (${path}) must be a string, got ${describe(value)}`);
  };
  const texts = (
    paths: string | readonly string[] | undefined,
    field: string,
  ): string | undefined => {
    if (paths === undefined) return undefined;
    const parts: string[] = [];
    for (const path of typeof paths === 'string' ? [paths] : paths) {
      const value = resolvePath(record, path);
      for (const item of Array.isArray(value) ? (value as unknown[]) : [value]) {
        if (item === undefined || item === null) continue;
        if (typeof item === 'string' || (typeof item === 'number' && Number.isFinite(item)))
          parts.push(String(item));
        else throw new RecordError(`${field} (${path}) must be text, got ${describe(item)}`);
      }
    }
    if (parts.length === 0) return undefined;
    const text = parts.join('\n');
    if (contentFormat !== 'markdown') return text;
    try {
      return markdownToText(text, context.limits.astDepth);
    } catch (error) {
      if (!(error instanceof MarkdownTooComplexError)) throw error;
      const label = typeof paths === 'string' ? paths : paths.join(', ');
      throw new RecordError(`${field} (${label}): ${error.message}`, 'MARKDOWN_TOO_COMPLEX');
    }
  };

  const title = str(map.title, 'title');
  if (title === undefined) throw new RecordError(`title (${map.title}) is missing`);
  const explicitId = str(map.id, 'id');
  const description = str(map.description, 'description');
  const content = texts(map.content, 'content') ?? '';
  const code = texts(map.code, 'code');
  const url = map.url === undefined ? undefined : mapUrlField(record, map.url);
  const type = str(map.type, 'type');
  const language = str(map.language, 'language') ?? context.source.options.language;
  const publishedAt = str(map.publishedAt, 'publishedAt');
  const modifiedAt = str(map.modifiedAt, 'modifiedAt');

  let tags: string[] | undefined;
  if (map.tags !== undefined) {
    const value = resolvePath(record, map.tags);
    if (typeof value === 'string') tags = value.split(',').map((t) => t.trim());
    else if (
      Array.isArray(value) &&
      value.every((v) => typeof v === 'string' || typeof v === 'number')
    )
      tags = value.map(String);
    else if (value !== undefined && value !== null)
      throw new RecordError(`tags (${map.tags}) must be a string or a list of strings`);
  }
  const authors =
    map.authors === undefined
      ? undefined
      : authorsOf(resolvePath(record, map.authors), () => {
          throw new RecordError(
            `authors (${map.authors ?? ''}) must be names or {name, url} objects`,
          );
        });
  let draft: boolean | undefined;
  if (map.draft !== undefined) {
    const value = resolvePath(record, map.draft);
    if (typeof value === 'boolean') draft = value;
    else if (value !== undefined && value !== null)
      throw new RecordError(`draft (${map.draft}) must be true or false`);
  }
  let metadata: Record<string, unknown> | undefined;
  if (map.metadata !== undefined) {
    metadata = Object.create(null) as Record<string, unknown>;
    for (const [key, path] of Object.entries(map.metadata)) {
      const value = resolvePath(record, path);
      if (value !== undefined) metadata[key] = value;
    }
  }

  return {
    id:
      explicitId === undefined
        ? `${context.source.id}:${file.key}${pointer === '' ? '' : `#${pointer}`}`
        : `${context.source.id}:${explicitId}`,
    ...(type === undefined ? {} : { type }),
    title,
    ...(description === undefined ? {} : { description }),
    content,
    ...(code === undefined ? {} : { code }),
    ...(url === undefined ? {} : { url }),
    ...(tags === undefined ? {} : { tags }),
    ...(authors === undefined ? {} : { authors }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(modifiedAt === undefined ? {} : { modifiedAt }),
    ...(language === undefined ? {} : { language }),
    ...(metadata === undefined || Object.keys(metadata).length === 0 ? {} : { metadata }),
    ...(draft === true ? { draft: true } : {}),
    source: { location: file.path, format: 'json', ...(pointer === '' ? {} : { pointer }) },
  };
}

/** A field path, or a template whose `{path}` placeholders are filled URL-encoded. */
function mapUrlField(record: object, spec: string): string {
  if (!spec.includes('{')) {
    const value = resolvePath(record, spec);
    if (typeof value !== 'string') throw new RecordError(`url (${spec}) must be a string`);
    return value;
  }
  return spec.replace(/\{([^{}]+)\}/g, (_, path: string) => {
    if (!path.split('.').every((s) => SEGMENT.test(s) && !s.endsWith('[]') && !FORBIDDEN.has(s)))
      throw new RecordError(`url template placeholder {${path}} is not a field path`);
    const value = resolvePath(record, path);
    if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value)))
      throw new RecordError(`url template value {${path}} is missing or not text`);
    return encodeURIComponent(String(value));
  });
}

/** Resolve a field path over own properties only; `[]` maps over arrays and flattens. */
function resolvePath(value: unknown, path: string): unknown {
  let current: unknown[] = [value];
  let mapped = false;
  for (const raw of path.split('.')) {
    const many = raw.endsWith('[]');
    const segment = many ? raw.slice(0, -2) : raw;
    const next: unknown[] = [];
    for (const item of current) {
      const child = ownProperty(item, segment);
      if (child === undefined) continue;
      if (many) {
        if (!Array.isArray(child)) throw new RecordError(`${path}: ${segment} is not an array`);
        next.push(...(child as unknown[]));
      } else next.push(child);
    }
    mapped ||= many;
    current = next;
  }
  return mapped ? current : current[0];
}

function ownProperty(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null || FORBIDDEN.has(key)) return undefined;
  return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}

function describe(value: unknown): string {
  if (Array.isArray(value)) return 'an array';
  return value === null ? 'null' : `a ${typeof value}`;
}

function escapePointer(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}
