import type { ResolvedLimits } from '@yoursearch/config';
import type {
  Author,
  DocumentDraft,
  Heading,
  MetadataValue,
  SearchDocument,
  SourceFormat,
} from '@yoursearch/core';

import { canonicalJson, sha256 } from './canonical.ts';
import { hasControl } from './chars.ts';
import { codePointLength, normalizeBlock, normalizeLine, truncateAtWord } from './text.ts';
import { checkUrl } from './url.ts';
import { validateDocument } from './validate.ts';

/** Fixed per-field limits (CONTENT_MODEL section 2.1). Content and code come from config. */
export const FIELD_LIMITS = {
  idChars: 256,
  typeChars: 64,
  titleChars: 512,
  descriptionChars: 2_000,
  urlChars: 2_048,
  headings: 500,
  headingChars: 256,
  anchorChars: 256,
  tags: 50,
  tagChars: 64,
  authors: 20,
  authorNameChars: 256,
  metadataKeys: 32,
  metadataValueChars: 1_000,
  metadataArrayItems: 50,
} as const;

const FORMATS = new Set<SourceFormat>(['markdown', 'mdx', 'json', 'pdf', 'html', 'text']);
const METADATA_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LANGUAGE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;

export interface NormalizeContext {
  readonly sourceId: string;
  readonly adapter: string;
  readonly sourceType: string | undefined;
  readonly limits: ResolvedLimits;
  readonly allowHttp: boolean;
  /** Records a warning about this document (truncation, dropped value). */
  readonly warn: (code: string, message: string) => void;
}

/** Per-document truncation record for the publication report. */
export interface Truncation {
  readonly contentChars: { readonly original: number; readonly indexed: number };
  readonly descriptionChars: { readonly original: number; readonly published: number };
  readonly headingChars: { readonly original: number; readonly published: number };
  readonly truncated: boolean;
}

export type NormalizeResult =
  | { readonly ok: true; readonly document: SearchDocument; readonly truncation: Truncation }
  | {
      readonly ok: false;
      readonly reason: 'INVALID' | 'LIMIT_EXCEEDED';
      readonly code: string;
      readonly message: string;
      readonly documentId?: string;
    };

class Invalid extends Error {
  readonly reason: 'INVALID' | 'LIMIT_EXCEEDED';
  readonly code: string;
  constructor(reason: 'INVALID' | 'LIMIT_EXCEEDED', code: string, message: string) {
    super(message);
    this.reason = reason;
    this.code = code;
  }
}

function invalid(code: string, message: string): never {
  throw new Invalid('INVALID', code, message);
}

/** Location of a draft, validated: project-relative POSIX or an absolute http(s) URL. */
export function draftLocation(draft: DocumentDraft): { location: string; pointer?: string } {
  const source = draft.source as Partial<DocumentDraft['source']> | undefined;
  const location = typeof source?.location === 'string' ? source.location : '';
  const pointer = typeof source?.pointer === 'string' ? source.pointer : undefined;
  return { location, ...(pointer === undefined ? {} : { pointer }) };
}

/**
 * Normalize, bound, and validate one draft into a `SearchDocument` (CONTENT_MODEL 4.2-4.10).
 * Drafts come from adapters, which are trusted code but may still emit wrong runtime
 * types, so every field is checked before use.
 */
export function normalizeDraft(draft: DocumentDraft, ctx: NormalizeContext): NormalizeResult {
  let documentId: string | undefined;
  try {
    const { location, pointer } = draftLocation(draft);
    if (location === '' || hasControl(location))
      invalid('SOURCE_LOCATION_INVALID', 'source.location must be a non-empty string');
    if (location.includes('\\') || location.startsWith('/') || /^[A-Za-z]:/.test(location))
      invalid('SOURCE_LOCATION_INVALID', 'source.location must be a project-relative POSIX path');
    const format = draft.source.format;
    if (!FORMATS.has(format))
      invalid('SOURCE_FORMAT_INVALID', `unknown source format ${show(format)}`);
    if (pointer !== undefined && !(pointer === '' || pointer.startsWith('/')))
      invalid('SOURCE_POINTER_INVALID', 'source.pointer must be a JSON Pointer');
    const page = draft.source.page;
    if (page !== undefined && !(Number.isInteger(page) && page >= 1))
      invalid('SOURCE_PAGE_INVALID', 'source.page must be a positive integer');

    // Id: explicit or derived from the location (CONTENT_MODEL 4.1).
    const rawId =
      draft.id ??
      `${ctx.sourceId}:${location.replace(/\.[^./]+$/, '')}${pointer === undefined || pointer === '' ? '' : `#${pointer}`}`;
    if (typeof rawId !== 'string') invalid('ID_INVALID', 'id must be a string');
    const id = rawId.normalize('NFC');
    documentId = id;
    if (id.trim() === '' || hasControl(id))
      invalid('ID_INVALID', 'id must be printable and non-empty');
    if (codePointLength(id) > FIELD_LIMITS.idChars)
      throw new Invalid(
        'LIMIT_EXCEEDED',
        'ID_TOO_LONG',
        `id is longer than ${FIELD_LIMITS.idChars} characters`,
      );

    const type = normalizeLine(stringField(draft.type ?? ctx.sourceType ?? 'page', 'type'));
    if (type === '') invalid('TYPE_INVALID', 'type must not be empty');
    if (codePointLength(type) > FIELD_LIMITS.typeChars)
      throw new Invalid(
        'LIMIT_EXCEEDED',
        'TYPE_TOO_LONG',
        `type is longer than ${FIELD_LIMITS.typeChars} characters`,
      );

    if (draft.title === undefined) invalid('TITLE_MISSING', 'title is missing');
    const title = bounded(
      normalizeLine(stringField(draft.title, 'title')),
      FIELD_LIMITS.titleChars,
      'title',
      ctx,
    );
    if (title === '') invalid('TITLE_MISSING', 'title is empty after normalization');

    const rawDescription =
      draft.description === undefined
        ? ''
        : normalizeLine(stringField(draft.description, 'description'));
    const description = bounded(rawDescription, FIELD_LIMITS.descriptionChars, 'description', ctx);

    if (typeof draft.content !== 'string') invalid('CONTENT_INVALID', 'content must be a string');
    const rawContent = normalizeBlock(draft.content);
    const content = bounded(rawContent, ctx.limits.contentChars, 'content', ctx);

    const rawCode = draft.code === undefined ? '' : normalizeBlock(stringField(draft.code, 'code'));
    const code = bounded(rawCode, ctx.limits.codeChars, 'code', ctx);

    if (draft.url === undefined) invalid('URL_MISSING', 'url is missing');
    const url = checkUrl(stringField(draft.url, 'url'), ctx.allowHttp);
    if (!url.ok) invalid('URL_INVALID', url.message);
    if (codePointLength(url.url) > FIELD_LIMITS.urlChars)
      throw new Invalid(
        'LIMIT_EXCEEDED',
        'URL_TOO_LONG',
        `url is longer than ${FIELD_LIMITS.urlChars} characters`,
      );

    const tags = normalizeTags(draft.tags, ctx);
    const { headings, original: headingOriginal } = normalizeHeadings(draft.headings, ctx);
    const authors = normalizeAuthors(draft.authors, ctx);
    const publishedAt = normalizeDate(draft.publishedAt, 'publishedAt', ctx);
    const modifiedAt = normalizeDate(draft.modifiedAt, 'modifiedAt', ctx);
    const language = normalizeLanguage(draft.language, ctx);
    const metadata = normalizeMetadata(draft.metadata, ctx);

    const hashed = {
      type,
      title,
      ...(description === '' ? {} : { description }),
      content,
      ...(code === '' ? {} : { code }),
      url: url.url,
      tags,
      headings,
      authors,
      ...(publishedAt === undefined ? {} : { publishedAt }),
      ...(modifiedAt === undefined ? {} : { modifiedAt }),
      ...(language === undefined ? {} : { language }),
      ...(metadata === undefined ? {} : { metadata }),
    };
    const document: SearchDocument = {
      id,
      ...hashed,
      source: {
        sourceId: ctx.sourceId,
        adapter: ctx.adapter,
        format,
        location,
        ...(pointer === undefined ? {} : { pointer }),
        ...(page === undefined ? {} : { page }),
        contentHash: sha256(canonicalJson(hashed)),
      },
    };
    const problem = validateDocument(document);
    if (problem !== undefined) invalid('DOCUMENT_INVALID', problem);

    const headingPublished = headings.reduce((n, h) => n + codePointLength(h.text), 0);
    const truncation: Truncation = {
      contentChars: { original: codePointLength(rawContent), indexed: codePointLength(content) },
      descriptionChars: {
        original: codePointLength(rawDescription),
        published: codePointLength(description),
      },
      headingChars: { original: headingOriginal, published: headingPublished },
      truncated:
        content !== rawContent ||
        description !== rawDescription ||
        headingPublished !== headingOriginal,
    };
    return { ok: true, document, truncation };
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    return {
      ok: false,
      reason: error.reason,
      code: error.code,
      message: error.message,
      ...(documentId === undefined ? {} : { documentId }),
    };
  }
}

/** A short, safe rendering of an untrusted value for diagnostics. */
function show(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value instanceof Date) return value.toString();
  if (typeof value === 'object' && value !== null) return 'an object';
  // JSON.stringify returns undefined for functions, symbols, and undefined.
  const json = JSON.stringify(value) as string | undefined;
  return json ?? typeof value;
}

function stringField(value: unknown, field: string): string {
  if (typeof value !== 'string')
    invalid(`${field.toUpperCase()}_INVALID`, `${field} must be a string`);
  return value;
}

function bounded(value: string, max: number, field: string, ctx: NormalizeContext): string {
  const { text, truncated } = truncateAtWord(value, max);
  if (truncated) ctx.warn('FIELD_TRUNCATED', `${field} was truncated to ${max} characters`);
  return text;
}

function normalizeTags(input: unknown, ctx: NormalizeContext): string[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) return invalid('TAGS_INVALID', 'tags must be an array of strings');
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input as unknown[]) {
    if (typeof raw !== 'string') invalid('TAGS_INVALID', 'tags must be an array of strings');
    let tag = normalizeLine(raw);
    if (tag === '') continue;
    if (codePointLength(tag) > FIELD_LIMITS.tagChars) {
      tag = Array.from(tag).slice(0, FIELD_LIMITS.tagChars).join('').trimEnd();
      ctx.warn('TAG_TRUNCATED', `a tag was truncated to ${FIELD_LIMITS.tagChars} characters`);
    }
    const folded = tag.toLowerCase();
    if (seen.has(folded)) continue;
    seen.add(folded);
    tags.push(tag);
  }
  if (tags.length > FIELD_LIMITS.tags) {
    ctx.warn(
      'TAGS_DROPPED',
      `${tags.length - FIELD_LIMITS.tags} tags over the limit of ${FIELD_LIMITS.tags} were dropped`,
    );
    return tags.slice(0, FIELD_LIMITS.tags);
  }
  return tags;
}

/**
 * Headings (CONTENT_MODEL 4.6): limits are applied once, here, before the list feeds both
 * the searchable field and the stored list. Duplicate anchors keep the first occurrence.
 */
function normalizeHeadings(
  input: unknown,
  ctx: NormalizeContext,
): { headings: Heading[]; original: number } {
  if (input === undefined) return { headings: [], original: 0 };
  if (!Array.isArray(input)) return invalid('HEADINGS_INVALID', 'headings must be an array');
  const headings: Heading[] = [];
  const anchors = new Set<string>();
  let original = 0;
  let dropped = 0;
  for (const raw of input as unknown[]) {
    if (typeof raw !== 'object' || raw === null)
      invalid('HEADINGS_INVALID', 'each heading must be an object');
    const { depth, text, anchor } = raw as { depth?: unknown; text?: unknown; anchor?: unknown };
    if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 1 || depth > 6) {
      ctx.warn('HEADING_DROPPED', 'a heading with an invalid depth was dropped');
      continue;
    }
    if (typeof text !== 'string') invalid('HEADINGS_INVALID', 'heading text must be a string');
    const normalized = normalizeLine(text);
    if (normalized === '') continue;
    original += codePointLength(normalized);
    if (headings.length >= FIELD_LIMITS.headings) {
      dropped++;
      continue;
    }
    const bounded = truncateAtWord(normalized, FIELD_LIMITS.headingChars);
    if (bounded.truncated)
      ctx.warn(
        'HEADING_TRUNCATED',
        `a heading was truncated to ${FIELD_LIMITS.headingChars} characters`,
      );
    let finalAnchor: string | undefined;
    if (anchor !== undefined) {
      const a = typeof anchor === 'string' ? anchor.normalize('NFC').replace(/^#/, '') : '';
      if (
        a === '' ||
        /\s/.test(a) ||
        hasControl(a) ||
        codePointLength(a) > FIELD_LIMITS.anchorChars
      ) {
        ctx.warn(
          'ANCHOR_INVALID',
          `heading anchor ${JSON.stringify(anchor)} is invalid and was dropped`,
        );
      } else if (anchors.has(a)) {
        ctx.warn(
          'ANCHOR_DUPLICATE',
          `duplicate heading anchor ${JSON.stringify(a)}: kept the first`,
        );
      } else {
        anchors.add(a);
        finalAnchor = a;
      }
    }
    headings.push({
      depth: depth as Heading['depth'],
      text: bounded.text,
      ...(finalAnchor === undefined ? {} : { anchor: finalAnchor }),
    });
  }
  if (dropped > 0)
    ctx.warn(
      'HEADINGS_DROPPED',
      `${dropped} headings over the limit of ${FIELD_LIMITS.headings} were dropped`,
    );
  return { headings, original };
}

function normalizeAuthors(input: unknown, ctx: NormalizeContext): Author[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) return invalid('AUTHORS_INVALID', 'authors must be an array');
  const authors: Author[] = [];
  for (const raw of input as unknown[]) {
    const entry = typeof raw === 'string' ? { name: raw } : raw;
    if (
      typeof entry !== 'object' ||
      entry === null ||
      typeof (entry as { name?: unknown }).name !== 'string'
    )
      invalid('AUTHORS_INVALID', 'each author must be a name or { name, url }');
    const { name, url } = entry as { name: string; url?: unknown };
    const normalizedName = truncateAtWord(normalizeLine(name), FIELD_LIMITS.authorNameChars).text;
    if (normalizedName === '') continue;
    let authorUrl: string | undefined;
    if (url !== undefined) {
      const checked = typeof url === 'string' ? checkUrl(url, ctx.allowHttp) : undefined;
      if (checked?.ok === true) authorUrl = checked.url;
      else
        ctx.warn(
          'AUTHOR_URL_INVALID',
          `author url for ${normalizedName} is invalid and was dropped`,
        );
    }
    authors.push({ name: normalizedName, ...(authorUrl === undefined ? {} : { url: authorUrl }) });
  }
  if (authors.length > FIELD_LIMITS.authors) {
    ctx.warn('AUTHORS_DROPPED', `authors over the limit of ${FIELD_LIMITS.authors} were dropped`);
    return authors.slice(0, FIELD_LIMITS.authors);
  }
  return authors;
}

const DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;

/**
 * Dates (CONTENT_MODEL 4.4): ISO 8601 strings, `YYYY-MM-DD`, and `Date` objects, converted
 * to UTC `YYYY-MM-DDTHH:mm:ss.sssZ`. A date-time without an offset is read as UTC, never as
 * local time, so the time zone of the build machine cannot change the output.
 */
export function parseDate(value: unknown): string | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  if (typeof value !== 'string') return undefined;
  const m = DATE.exec(value.trim());
  if (m === null) return undefined;
  const [, y, mo, d, h = '0', mi = '0', s = '0', frac = '0', zone] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const ms = Number(frac.padEnd(3, '0').slice(0, 3));
  let time = Date.UTC(year, month - 1, day, Number(h), Number(mi), Number(s), ms);
  const check = new Date(time);
  if (
    year < 1 ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    Number(h) > 23 ||
    Number(mi) > 59 ||
    Number(s) > 59
  )
    return undefined;
  if (zone !== undefined && zone.toUpperCase() !== 'Z') {
    const sign = zone.startsWith('-') ? -1 : 1;
    const digits = zone.slice(1).replace(':', '');
    const offset = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || '0');
    if (offset > 18 * 60) return undefined;
    time -= sign * offset * 60_000;
  }
  return new Date(time).toISOString();
}

function normalizeDate(value: unknown, field: string, ctx: NormalizeContext): string | undefined {
  if (value === undefined) return undefined;
  const parsed = parseDate(value);
  if (parsed === undefined)
    ctx.warn('DATE_INVALID', `${field} ${show(value)} is not a valid date; omitted`);
  return parsed;
}

function normalizeLanguage(value: unknown, ctx: NormalizeContext): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && LANGUAGE.test(value.trim())) return value.trim();
  ctx.warn('LANGUAGE_INVALID', `language ${show(value)} is not a BCP 47 tag; omitted`);
  return undefined;
}

/** Metadata (CONTENT_MODEL 4.7): flat primitives, safe keys, null-prototype copy. */
function normalizeMetadata(
  input: unknown,
  ctx: NormalizeContext,
): Record<string, MetadataValue> | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return invalid('METADATA_INVALID', 'metadata must be an object');
  const out = Object.create(null) as Record<string, MetadataValue>;
  let count = 0;
  for (const key of Object.keys(input)) {
    if (!METADATA_KEY.test(key) || FORBIDDEN_KEYS.has(key)) {
      ctx.warn(
        'METADATA_KEY_INVALID',
        `metadata key ${JSON.stringify(key)} is not allowed; dropped`,
      );
      continue;
    }
    const value = primitiveValue((input as Record<string, unknown>)[key]);
    if (value === undefined) {
      ctx.warn(
        'METADATA_VALUE_INVALID',
        `metadata.${key} must be a primitive or an array of primitives; dropped`,
      );
      continue;
    }
    if (count >= FIELD_LIMITS.metadataKeys) {
      ctx.warn(
        'METADATA_DROPPED',
        `metadata keys over the limit of ${FIELD_LIMITS.metadataKeys} were dropped`,
      );
      break;
    }
    out[key] = boundMetadata(value, key, ctx);
    count++;
  }
  return count === 0 ? undefined : out;
}

function primitiveValue(value: unknown): MetadataValue | undefined {
  const ok = (v: unknown): v is string | number | boolean =>
    typeof v === 'string' ||
    typeof v === 'boolean' ||
    (typeof v === 'number' && Number.isFinite(v));
  if (value === null || ok(value)) return value;
  if (Array.isArray(value) && value.every(ok)) return value;
  return undefined;
}

function boundMetadata(value: MetadataValue, key: string, ctx: NormalizeContext): MetadataValue {
  const text = (v: string): string => {
    const normalized = normalizeLine(v);
    const { text: bounded, truncated } = truncateAtWord(
      normalized,
      FIELD_LIMITS.metadataValueChars,
    );
    if (truncated) ctx.warn('METADATA_TRUNCATED', `metadata.${key} was truncated`);
    return bounded;
  };
  if (typeof value === 'string') return text(value);
  if (!Array.isArray(value)) return value;
  let items = value as ReadonlyArray<string | number | boolean>;
  if (items.length > FIELD_LIMITS.metadataArrayItems) {
    ctx.warn(
      'METADATA_TRUNCATED',
      `metadata.${key} has more than ${FIELD_LIMITS.metadataArrayItems} items; extra items dropped`,
    );
    items = items.slice(0, FIELD_LIMITS.metadataArrayItems);
  }
  return items.map((v) => (typeof v === 'string' ? text(v) : v));
}
