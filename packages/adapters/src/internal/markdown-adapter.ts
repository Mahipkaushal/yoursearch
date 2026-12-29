import type { AdapterContext, ContentAdapter, DocumentDraft, SourceFormat } from '@yoursearch/core';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified, type Data, type Processor } from 'unified';
import { z } from 'zod';

import { VERSION } from '../version.ts';
import { readSourceFiles, fileSourceShape } from './file-source.ts';
import { parseFrontmatter } from './frontmatter.ts';
import { extract, type ExtractOptions, type MdNode } from './markdown-extract.ts';
import {
  checkMarkdownWork,
  markdownWorkMessage,
  type MarkdownWorkExcess,
} from './markdown-work.ts';
import { budgetedAcorn, mdxAcornWorkMessage, withMdxWorkBudget } from './mdx-acorn-budget.ts';
import { formatIssues } from './options.ts';
import { truncateWords } from './text.ts';
import { mapUrl, type UrlMapping } from './url-mapping.ts';

/** Frontmatter fields read for each document field, first match wins (CONTENT_MODEL 6.1). */
const DEFAULT_ALIASES = {
  id: ['id'],
  title: ['title'],
  description: ['description', 'summary', 'excerpt'],
  tags: ['tags', 'keywords'],
  authors: ['author', 'authors'],
  publishedAt: ['date', 'publishedAt', 'published'],
  modifiedAt: ['updated', 'modifiedAt', 'lastmod'],
  language: ['lang', 'language'],
  draft: ['draft'],
  permalink: ['permalink'],
  slug: ['slug'],
} as const;

type AliasField = keyof typeof DEFAULT_ALIASES;
const ALIAS_FIELDS = Object.keys(DEFAULT_ALIASES) as AliasField[];
const DESCRIPTION_FROM_PARAGRAPH_CHARS = 300;

const frontmatterKey = z.string().regex(/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/);

export const markdownOptionsShape = {
  ...fileSourceShape,
  /** Fenced code blocks: own `code` field (default), folded into `content`, or dropped. */
  code: z.enum(['field', 'content', 'drop']).optional(),
  /** Heading anchors: GitHub-compatible slugs (matches rehype-slug), or none. */
  anchors: z.enum(['github', 'none']).optional(),
  /** Read a document field from a different frontmatter key, e.g. `{ tags: 'categories' }`. */
  frontmatter: z
    .strictObject(Object.fromEntries(ALIAS_FIELDS.map((f) => [f, frontmatterKey.optional()])))
    .optional(),
};

export interface MarkdownOptions {
  readonly include: readonly string[];
  readonly exclude?: readonly string[] | undefined;
  readonly root?: string | undefined;
  readonly url?: UrlMapping | undefined;
  readonly language?: string | undefined;
  readonly code?: 'field' | 'content' | 'drop' | undefined;
  readonly anchors?: 'github' | 'none' | undefined;
  readonly frontmatter?: Readonly<Partial<Record<AliasField, string | undefined>>> | undefined;
}

export interface MarkdownLikeSpec<Options extends MarkdownOptions> {
  readonly name: string;
  readonly format: SourceFormat;
  readonly extensions: ReadonlySet<string>;
  readonly mdx: boolean;
  readonly schema: z.ZodType<Options>;
  readonly jsx?: (options: Options) => ExtractOptions['jsx'];
}

type FromMarkdownExtensions = NonNullable<Data['fromMarkdownExtensions']>;

/**
 * Drops the mdast tree transforms that the remark plugins register (with the pinned versions,
 * only `remark-gfm`'s literal-autolink transform). That transform walks the tree recursively,
 * so a deeply nested document overflows the call stack at a depth that depends on the CPU
 * architecture: the same file was indexed on x64 and rejected on arm64. Parsing without it
 * uses no recursion proportional to nesting depth. Extraction flattens links to their text,
 * so the extracted output is unchanged (TECHNICAL_DECISIONS TD-26 item 19).
 */
function withoutTreeTransforms(this: Processor): void {
  const data = this.data();
  const strip = (extensions: FromMarkdownExtensions): FromMarkdownExtensions =>
    extensions.map((extension) =>
      Array.isArray(extension)
        ? extension.map((one) => ({ ...one, transforms: [] }))
        : { ...extension, transforms: [] },
    );
  data.fromMarkdownExtensions = strip(data.fromMarkdownExtensions ?? []);
}

const markdownParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  .use(withoutTreeTransforms);
const mdxParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  // Metered acorn: bounds the JavaScript parsing MDX does while tokenizing (mdx-acorn-budget.ts).
  .use(remarkMdx, { acorn: budgetedAcorn })
  .use(withoutTreeTransforms);

/** Markdown whose estimated parsing work exceeds a fixed limit (`MARKDOWN_TOO_COMPLEX`). */
export class MarkdownTooComplexError extends Error {
  readonly excess: MarkdownWorkExcess;
  constructor(excess: MarkdownWorkExcess) {
    super(markdownWorkMessage(excess));
    this.excess = excess;
  }
}

/**
 * Plain text of a Markdown string (used by the JSON adapter's `contentFormat: 'markdown'`).
 * Throws `MarkdownTooComplexError` before parsing when the work estimate is over a limit.
 */
export function markdownToText(markdown: string, maxDepth: number): string {
  const excess = checkMarkdownWork(markdown, false);
  if (excess !== undefined) throw new MarkdownTooComplexError(excess);
  const tree = markdownParser.parse(markdown) as MdNode;
  return extract(tree, { code: 'content', anchors: 'none', maxDepth }).blocks.join('\n');
}

export function createMarkdownLikeAdapter<Options extends MarkdownOptions>(
  spec: MarkdownLikeSpec<Options>,
): ContentAdapter<Options> {
  const parser = spec.mdx ? mdxParser : markdownParser;
  return {
    name: spec.name,
    version: VERSION,
    capabilities: ['filesystem'],
    parseOptions(raw: unknown): Options {
      const parsed = spec.schema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(`invalid ${spec.name} options:${formatIssues(parsed.error)}`);
      }
      return parsed.data;
    },
    async *load(context: AdapterContext<Options>): AsyncIterable<DocumentDraft> {
      const options = context.source.options;
      const accept = (path: string): boolean =>
        spec.extensions.has(path.slice(path.lastIndexOf('.')).toLowerCase());
      for await (const file of readSourceFiles(
        context,
        spec.name,
        accept,
        context.limits.markdownFileBytes,
      )) {
        // Deterministic work budget before the parser runs (SECURITY_AND_PERFORMANCE 2.4).
        const excess = checkMarkdownWork(file.text, spec.mdx);
        if (excess !== undefined) {
          context.logger.invalid({
            code: 'MARKDOWN_TOO_COMPLEX',
            location: file.path,
            message: markdownWorkMessage(excess),
            line: excess.line,
          });
          continue;
        }
        let tree: MdNode;
        try {
          if (spec.mdx) {
            // Exact in-parse bound on MDX's JavaScript parsing, retries included.
            const parsed = withMdxWorkBudget(() => parser.parse(file.text) as MdNode);
            if (!parsed.ok) {
              context.logger.invalid({
                code: 'MARKDOWN_TOO_COMPLEX',
                location: file.path,
                message: mdxAcornWorkMessage(parsed.excess),
                ...(parsed.excess.line === undefined ? {} : { line: parsed.excess.line }),
                ...(parsed.excess.column === undefined ? {} : { column: parsed.excess.column }),
              });
              continue;
            }
            tree = parsed.value;
          } else {
            tree = parser.parse(file.text) as MdNode;
          }
        } catch (error) {
          const place = error as {
            line?: number;
            column?: number;
            reason?: string;
            message?: string;
          };
          const message = place.reason ?? place.message ?? String(error);
          // Some messages carry their position only in the text, e.g. "(3:1-3:10)".
          const inText = /\((\d+):(\d+)(?:-\d+:\d+)?\)/.exec(message);
          const line = place.line ?? (inText === null ? undefined : Number(inText[1]));
          const column = place.column ?? (inText === null ? undefined : Number(inText[2]));
          context.logger.invalid({
            code: spec.mdx ? 'MDX_SYNTAX_ERROR' : 'MARKDOWN_PARSE_ERROR',
            location: file.path,
            message,
            ...(line === undefined ? {} : { line }),
            ...(column === undefined ? {} : { column }),
          });
          continue;
        }
        const extraction = extract(tree, {
          code: options.code ?? 'field',
          anchors: options.anchors ?? 'github',
          maxDepth: context.limits.astDepth,
          ...(spec.jsx === undefined ? {} : { jsx: spec.jsx(options) }),
        });
        if (extraction.depthExceeded) {
          context.logger.warn({
            code: 'AST_DEPTH_EXCEEDED',
            location: file.path,
            message: `content nested deeper than ${context.limits.astDepth} levels was dropped`,
          });
        }

        let fm: Readonly<Record<string, unknown>> = {};
        if (extraction.frontmatter !== undefined) {
          const parsed = parseFrontmatter(extraction.frontmatter.value, context.limits);
          if (!parsed.ok) {
            context.logger.invalid({
              code: parsed.code,
              location: file.path,
              message: parsed.message,
              line: extraction.frontmatter.line + (parsed.line ?? 0),
            });
            continue;
          }
          fm = parsed.data;
        }

        yield buildDraft(context, spec, file, extraction, fm);
      }
    },
  };
}

function buildDraft<Options extends MarkdownOptions>(
  context: AdapterContext<Options>,
  spec: MarkdownLikeSpec<Options>,
  file: { path: string; key: string },
  extraction: ReturnType<typeof extract>,
  fm: Readonly<Record<string, unknown>>,
): DocumentDraft {
  const options = context.source.options;
  const consumed = new Set<string>();
  const pick = (field: AliasField): unknown => {
    const alias = options.frontmatter?.[field];
    const keys = alias === undefined ? DEFAULT_ALIASES[field] : [alias];
    for (const key of keys) {
      consumed.add(key);
      if (Object.hasOwn(fm, key) && fm[key] !== null && fm[key] !== undefined) return fm[key];
    }
    return undefined;
  };
  const warnField = (field: string, expected: string): void => {
    context.logger.warn({
      code: 'FRONTMATTER_FIELD_INVALID',
      location: file.path,
      message: `frontmatter ${field} must be ${expected}; ignored`,
    });
  };
  const text = (field: AliasField): string | undefined => {
    const value = pick(field);
    if (value === undefined) return undefined;
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    warnField(field, 'a string');
    return undefined;
  };
  const list = (field: AliasField): string[] | undefined => {
    const value = pick(field);
    if (value === undefined) return undefined;
    if (typeof value === 'string') return value.split(',').map((t) => t.trim());
    if (Array.isArray(value) && value.every((v) => typeof v === 'string' || typeof v === 'number'))
      return value.map(String);
    warnField(field, 'a string or a list of strings');
    return undefined;
  };

  const id = text('id');
  let title = text('title');
  let headings = extraction.headings;
  if (title === undefined && extraction.firstH1 !== undefined) {
    title = headings[extraction.firstH1]?.text;
    headings = headings.filter((_, i) => i !== extraction.firstH1);
  }
  title ??= fileTitle(file.key);

  const description =
    text('description') ??
    (extraction.firstParagraph === undefined
      ? undefined
      : truncateWords(
          extraction.firstParagraph.replace(/\s+/g, ' ').trim(),
          DESCRIPTION_FROM_PARAGRAPH_CHARS,
        ));
  const tags = list('tags');
  const authors = authorsOf(pick('authors'), () => {
    warnField('authors', 'a name, {name, url}, or a list');
  });
  const publishedAt = text('publishedAt');
  const modifiedAt = text('modifiedAt');
  const language = text('language') ?? options.language;
  const draftValue = pick('draft');
  if (draftValue !== undefined && typeof draftValue !== 'boolean')
    warnField('draft', 'true or false');
  const permalink = text('permalink');
  const slug = text('slug');
  const url = permalink ?? mapUrl(file.key, options.url ?? {}, slug);

  const metadata: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(fm)) if (!consumed.has(key)) metadata[key] = fm[key];

  return {
    id: id ?? `${context.source.id}:${file.key}`,
    title,
    ...(description === undefined ? {} : { description }),
    content: extraction.blocks.join('\n'),
    ...(extraction.code.length === 0 ? {} : { code: extraction.code.join('\n') }),
    url,
    ...(tags === undefined ? {} : { tags }),
    headings,
    ...(authors === undefined ? {} : { authors }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(modifiedAt === undefined ? {} : { modifiedAt }),
    ...(language === undefined ? {} : { language }),
    ...(Object.keys(metadata).length === 0 ? {} : { metadata }),
    ...(draftValue === true ? { draft: true } : {}),
    source: { location: file.path, format: spec.format },
  };
}

/** File-name title: the last key segment, or the directory name for `index` files. */
function fileTitle(key: string): string {
  const segments = key.split('/');
  const name = segments.at(-1) ?? key;
  return name === 'index' && segments.length > 1 ? (segments.at(-2) ?? name) : name;
}

export function authorsOf(
  value: unknown,
  onInvalid: () => void,
): Array<string | { name: string; url?: string }> | undefined {
  if (value === undefined || value === null) return undefined;
  const items = Array.isArray(value) ? (value as unknown[]) : [value];
  const out: Array<string | { name: string; url?: string }> = [];
  for (const item of items) {
    if (typeof item === 'string') out.push(item);
    else if (
      typeof item === 'object' &&
      item !== null &&
      typeof (item as { name?: unknown }).name === 'string'
    ) {
      const { name, url } = item as { name: string; url?: unknown };
      out.push(typeof url === 'string' ? { name, url } : { name });
    } else {
      onInvalid();
      return undefined;
    }
  }
  return out;
}
