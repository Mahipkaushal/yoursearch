/**
 * Builds the page data of the site (M4 planning review section 9.5, M4-D19): every Markdown,
 * MDX, and JSON document the index holds becomes public/pages/<route>.json, and
 * public/pages/site.json lists them all.
 *
 * - **Routes come from yoursearch.config.json**, the file the CLI builds the index from: the
 *   same sources, files, and URL patterns, so every search result links to a page.
 * - **Parsing** uses the parsers the Markdown and MDX adapters use (unified, remark-parse,
 *   remark-gfm, remark-frontmatter, remark-mdx; same pinned versions).
 * - **Anchors:** headings get github-slugger anchors from the heading text as the Markdown
 *   adapter extracts it, in document order, so they equal the anchors in the index.
 * - **A closed output:** the result has only the node types of src/page-data.ts. Every
 *   other construct is dropped or replaced by a defined fallback, and every fallback is a
 *   warning naming the file and line. Nothing from the source is kept as HTML.
 *
 *   node scripts/build-pages.ts    (after prepare-content.ts)
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { safeHref } from '@yoursearch/ui/controller';
import GithubSlugger from 'github-slugger';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

import {
  PAGE_INDEX_PATH,
  pageDataPath,
  type BlockNode,
  type InlineNode,
  type PageData,
  type PageIndexEntry,
  type Section,
  type TableAlign,
} from '../src/page-data.ts';
import { GENERATED_DIR, REPO_ROOT, type PreparedFile } from './prepare-content.ts';

const exampleDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PAGES_DIR = join(exampleDir, 'public', 'pages');

/** A build warning: a fallback was used. */
export interface Warning {
  readonly file: string;
  readonly line?: number;
  readonly message: string;
}

/** The subset of mdast (plus GFM and MDX nodes) the conversion reads. */
export interface MdNode {
  readonly type: string;
  readonly value?: string;
  readonly depth?: number;
  readonly url?: string;
  readonly alt?: string | null;
  readonly label?: string | null;
  readonly identifier?: string;
  readonly lang?: string | null;
  readonly ordered?: boolean | null;
  readonly start?: number | null;
  readonly checked?: boolean | null;
  readonly align?: ReadonlyArray<TableAlign | undefined> | null;
  readonly name?: string | null;
  readonly attributes?: ReadonlyArray<{
    readonly type: string;
    readonly name?: string;
    readonly value?: unknown;
  }>;
  readonly children?: readonly MdNode[];
  readonly position?: { readonly start: { readonly line: number } };
}

/** Elements whose content is never shown or indexed, in any case (the adapters' set). */
const DROPPED_ELEMENTS = new Set(['script', 'style', 'template', 'iframe', 'noscript']);
/** Never shown, and not a fallback: metadata and MDX code (the MDX adapter drops it too). */
const SILENT = new Set(['yaml', 'toml', 'mdxjsEsm', 'mdxFlowExpression', 'mdxTextExpression']);
/** Not indexed by the adapters' inline text (CONTENT_MODEL section 6.1). */
const NOT_IN_HEADING_TEXT = new Set([
  'mdxjsEsm',
  'mdxFlowExpression',
  'mdxTextExpression',
  'definition',
  'footnoteReference',
  'imageReference',
  'image',
]);

const markdownParser = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter, ['yaml']);
const mdxParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkMdx);

/** Parse Markdown or MDX as the adapters do. */
export function parse(text: string, mdx: boolean): MdNode {
  return (mdx ? mdxParser : markdownParser).parse(text) as MdNode;
}

export interface ConvertOptions {
  /** The file named in warnings (repository-relative). */
  readonly file: string;
  /** A link target as a page link, or undefined when it cannot be linked (fallback). */
  readonly resolveLink: (url: string) => { href: string; internal: boolean } | undefined;
  /** MDX components dropped with their children (the source's `jsx.excludeComponents`). */
  readonly excludeComponents?: ReadonlySet<string>;
  /** String attributes the adapter indexes per component (`jsx.indexAttributes`). */
  readonly indexAttributes?: ReadonlyMap<string, readonly string[]>;
}

export interface Conversion {
  /** The text of the first level-one heading, if any. */
  readonly title: string | undefined;
  readonly body: BlockNode[];
  readonly headings: ReadonlyArray<{
    readonly depth: number;
    readonly text: string;
    readonly id?: string;
  }>;
  readonly warnings: Warning[];
}

const lowerName = (node: MdNode): string => (node.name ?? '').toLowerCase();

/** The text of every descendant (for unknown nodes). */
function plainText(node: MdNode): string {
  if (typeof node.value === 'string') return node.value;
  return (node.children ?? []).map(plainText).join('');
}

/** The string-literal attributes the adapter indexes for this element, joined. */
function attributeText(
  node: MdNode,
  indexAttributes: ReadonlyMap<string, readonly string[]>,
): string {
  const wanted = indexAttributes.get(node.name ?? '');
  if (wanted === undefined) return '';
  return wanted
    .map(
      (name) =>
        node.attributes?.find(
          (a) => a.type === 'mdxJsxAttribute' && a.name === name && typeof a.value === 'string',
        )?.value,
    )
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
}

/**
 * A heading's text exactly as the Markdown adapter extracts it (CONTENT_MODEL section 6.1):
 * text and inline code; a line break is a space; images, references, and MDX code are left
 * out; dropped elements and excluded components are left out with their content; an
 * indexed attribute adds its value. Inline raw HTML contributes its text without tags.
 */
export function headingText(
  heading: MdNode,
  excludeComponents: ReadonlySet<string>,
  indexAttributes: ReadonlyMap<string, readonly string[]>,
): string {
  let out = '';
  let insideDropped: string | undefined;
  const stack = [...(heading.children ?? [])].reverse();
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (NOT_IN_HEADING_TEXT.has(node.type)) continue;
    if (insideDropped !== undefined) {
      if (
        node.type === 'html' &&
        new RegExp(`^</${insideDropped}\\s*>$`, 'i').test((node.value ?? '').trim())
      ) {
        insideDropped = undefined;
      }
      continue;
    }
    if (node.type === 'text' || node.type === 'inlineCode') {
      out += node.value ?? '';
      continue;
    }
    if (node.type === 'break') {
      out += ' ';
      continue;
    }
    if (node.type === 'html') {
      const opened = /^<([A-Za-z]+)(?:\s[^>]*)?>$/
        .exec((node.value ?? '').trim())?.[1]
        ?.toLowerCase();
      if (opened !== undefined && DROPPED_ELEMENTS.has(opened)) insideDropped = opened;
      else out += (node.value ?? '').replace(/<[^>]*>/g, '');
      continue;
    }
    if (node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement') {
      if (DROPPED_ELEMENTS.has(node.name ?? '') || excludeComponents.has(node.name ?? '')) continue;
      const attributes = attributeText(node, indexAttributes);
      if (attributes !== '') out += ` ${attributes} `;
    }
    stack.push(...[...(node.children ?? [])].reverse());
  }
  return out;
}

/** Convert a parsed Markdown or MDX tree into page nodes, with warnings for every fallback. */
export function convert(tree: MdNode, options: ConvertOptions): Conversion {
  const excludeComponents = options.excludeComponents ?? new Set<string>();
  const indexAttributes = options.indexAttributes ?? new Map<string, readonly string[]>();
  const warnings: Warning[] = [];
  const headings: Array<{ depth: number; text: string; id?: string }> = [];
  const slugger = new GithubSlugger();
  let title: string | undefined;

  const warn = (node: MdNode, message: string): void => {
    const line = node.position?.start.line;
    warnings.push({ file: options.file, ...(line === undefined ? {} : { line }), message });
  };

  const inline = (nodes: readonly MdNode[]): InlineNode[] => nodes.flatMap(inlineNode);

  function inlineNode(node: MdNode): InlineNode[] {
    if (SILENT.has(node.type)) return [];
    switch (node.type) {
      case 'text':
        return [{ type: 'text', value: node.value ?? '' }];
      case 'inlineCode':
        return [{ type: 'inlineCode', value: node.value ?? '' }];
      case 'emphasis':
      case 'strong':
      case 'delete':
        return [{ type: node.type, children: inline(node.children ?? []) }];
      case 'break':
        return [{ type: 'break' }];
      case 'link': {
        const target = options.resolveLink(node.url ?? '');
        const children = inline(node.children ?? []);
        if (target === undefined) {
          warn(node, `link to ${JSON.stringify(node.url ?? '')} cannot be linked: shown as text`);
          return children;
        }
        return [{ type: 'link', href: target.href, internal: target.internal, children }];
      }
      case 'linkReference':
        warn(node, `reference link [${node.label ?? ''}]: shown as its text`);
        return inline(node.children ?? []);
      case 'image':
      case 'imageReference':
        warn(node, 'image: shown as its alt text');
        return node.alt === undefined || node.alt === null || node.alt === ''
          ? []
          : [{ type: 'text', value: node.alt }];
      case 'footnoteReference':
        warn(node, `footnote reference [^${node.label ?? ''}]: shown as text`);
        return [{ type: 'text', value: `[^${node.label ?? ''}]` }];
      case 'html':
        warn(node, 'raw HTML: shown as text');
        return [{ type: 'text', value: node.value ?? '' }];
      case 'mdxJsxTextElement':
        return jsxChildren(node, inline);
      default:
        warn(node, `unsupported inline node "${node.type}": shown as text`);
        return [{ type: 'text', value: plainText(node) }];
    }
  }

  /** An MDX element's children, unless the element is dropped; non-allowlisted ones warn. */
  function jsxChildren<T>(node: MdNode, map: (children: readonly MdNode[]) => T[]): T[] {
    if (DROPPED_ELEMENTS.has(lowerName(node))) {
      warn(node, `<${node.name ?? ''}> element: dropped with its content`);
      return [];
    }
    if (excludeComponents.has(node.name ?? '')) return [];
    warn(node, `component <${node.name ?? ''}> is not rendered: its content is shown`);
    return map(node.children ?? []);
  }

  const blocks = (nodes: readonly MdNode[]): BlockNode[] => {
    const out: BlockNode[] = [];
    let pending: MdNode[] = [];
    const flushInline = (): void => {
      if (pending.length === 0) return;
      const children = inline(pending);
      pending = [];
      if (children.length > 0) out.push({ type: 'paragraph', children });
    };
    for (const node of nodes) {
      if (isInline(node)) {
        // Inline content directly in a block container (as in some MDX elements).
        pending.push(node);
        continue;
      }
      flushInline();
      out.push(...blockNode(node));
    }
    flushInline();
    return out;
  };

  function blockNode(node: MdNode): BlockNode[] {
    if (SILENT.has(node.type)) return [];
    switch (node.type) {
      case 'heading': {
        const text = headingText(node, excludeComponents, indexAttributes);
        const slug = slugger.slug(text.trim());
        const depth = Math.min(6, Math.max(1, node.depth ?? 1)) as 1 | 2 | 3 | 4 | 5 | 6;
        if (depth === 1 && title === undefined) title = text.trim();
        headings.push({ depth, text, ...(slug === '' ? {} : { id: slug }) });
        return [
          {
            type: 'heading',
            depth,
            ...(slug === '' ? {} : { id: slug }),
            children: inline(node.children ?? []),
          },
        ];
      }
      case 'paragraph': {
        const children = inline(node.children ?? []);
        return children.length === 0 ? [] : [{ type: 'paragraph', children }];
      }
      case 'blockquote':
        return [{ type: 'blockquote', children: blocks(node.children ?? []) }];
      case 'list':
        return [
          {
            type: 'list',
            ordered: node.ordered === true,
            ...(node.ordered === true && typeof node.start === 'number' && node.start !== 1
              ? { start: node.start }
              : {}),
            items: (node.children ?? []).map((item) => ({
              ...(typeof item.checked === 'boolean' ? { checked: item.checked } : {}),
              children: blocks(item.children ?? []),
            })),
          },
        ];
      case 'table':
        return [
          {
            type: 'table',
            align: (node.align ?? []).map((a) => a ?? null),
            rows: (node.children ?? []).map((row) =>
              (row.children ?? []).map((cell) => inline(cell.children ?? [])),
            ),
          },
        ];
      case 'code':
        return [
          {
            type: 'code',
            ...(node.lang === undefined || node.lang === null ? {} : { lang: node.lang }),
            value: node.value ?? '',
          },
        ];
      case 'thematicBreak':
        return [{ type: 'thematicBreak' }];
      case 'html':
        warn(node, 'raw HTML: shown as text');
        return [{ type: 'paragraph', children: [{ type: 'text', value: node.value ?? '' }] }];
      case 'definition':
        warn(node, `link definition [${node.label ?? ''}]: shown as text`);
        return [
          {
            type: 'paragraph',
            children: [{ type: 'text', value: `[${node.label ?? ''}]: ${node.url ?? ''}` }],
          },
        ];
      case 'footnoteDefinition': {
        warn(node, `footnote definition [^${node.label ?? ''}]: shown as text`);
        const content = blocks(node.children ?? []);
        const marker: InlineNode = { type: 'text', value: `[^${node.label ?? ''}]: ` };
        const [first, ...rest] = content;
        return first?.type === 'paragraph'
          ? [{ type: 'paragraph', children: [marker, ...first.children] }, ...rest]
          : [{ type: 'paragraph', children: [marker] }, ...content];
      }
      case 'mdxJsxFlowElement': {
        // The one allowlisted component: `<Callout title="...">` (M4-D19).
        if (node.name === 'Callout' && !excludeComponents.has('Callout')) {
          const titleAttribute = node.attributes?.find(
            (a) => a.type === 'mdxJsxAttribute' && a.name === 'title',
          );
          for (const attribute of node.attributes ?? []) {
            if (attribute === titleAttribute && typeof attribute.value === 'string') continue;
            warn(node, `attribute ${attribute.name ?? '(spread)'} of <Callout> is ignored`);
          }
          return [
            {
              type: 'callout',
              ...(typeof titleAttribute?.value === 'string' ? { title: titleAttribute.value } : {}),
              children: blocks(node.children ?? []),
            },
          ];
        }
        return jsxChildren(node, blocks);
      }
      default:
        warn(node, `unsupported node "${node.type}": shown as text`);
        return [{ type: 'paragraph', children: [{ type: 'text', value: plainText(node) }] }];
    }
  }

  const body = blocks(tree.children ?? []);
  return { title, body, headings, warnings };
}

const INLINE_TYPES = new Set([
  'text',
  'inlineCode',
  'emphasis',
  'strong',
  'delete',
  'break',
  'link',
  'linkReference',
  'image',
  'imageReference',
  'footnoteReference',
  'mdxJsxTextElement',
  'mdxTextExpression',
]);

function isInline(node: MdNode): boolean {
  return INLINE_TYPES.has(node.type);
}

// ---------------------------------------------------------------------------------------
// The site: pages from the configuration.

interface SourceConfig {
  readonly id: string;
  readonly adapter: string;
  readonly options: {
    readonly include: readonly string[];
    readonly url?: { readonly pattern?: string };
    readonly records?: string;
    readonly map?: { readonly title: string; readonly url?: string };
    readonly jsx?: {
      readonly excludeComponents?: readonly string[];
      readonly indexAttributes?: Readonly<Record<string, readonly string[]>>;
    };
  };
}

const SECTIONS: Readonly<Record<string, Section>> = {
  guide: 'guide',
  docs: 'docs',
  packages: 'packages',
  about: 'about',
  errors: 'reference',
};

/** One page to build, before conversion. */
export interface PlannedPage {
  readonly route: string;
  readonly section: Section;
  /** Repository-relative path of the original file (the generated copy's source). */
  readonly source: string;
  /** False for pages left out of the page lists (one per error code). */
  readonly listed?: boolean;
  readonly build: () => {
    title: string;
    body: BlockNode[];
    warnings: Warning[];
    headings: Conversion['headings'];
  };
}

const toPosix = (path: string): string => path.split(sep).join('/');

/** The files of an include pattern: a file path, or `dir/*.ext` (the only forms this site uses). */
function filesOf(pattern: string): string[] {
  if (!pattern.includes('*')) return [pattern];
  const match = /^([\w./-]+)\/\*(\.\w+)$/.exec(pattern);
  if (match === null) {
    throw new Error(`build-pages supports a file or "dir/*.ext" only: ${pattern}`);
  }
  const [, dir = '', extension = ''] = match;
  return readdirSync(join(exampleDir, dir))
    .filter((name) => name.endsWith(extension))
    .sort()
    .map((name) => `${dir}/${name}`);
}

/** A route from a URL pattern, as the adapters map it for `{name}` (CONTENT_MODEL section 4.5). */
function routeOf(pattern: string, values: Readonly<Record<string, string>>): string {
  return pattern.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`no value for {${key}} in ${pattern}`);
    return value.split('/').map(encodeURIComponent).join('/');
  });
}

/** Plan every page of the site from the configuration and the prepared content. */
export function planPages(
  configPath: string = join(exampleDir, 'yoursearch.config.json'),
  generatedDir: string = GENERATED_DIR,
): PlannedPage[] {
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as { sources: SourceConfig[] };
  const prepared = JSON.parse(
    readFileSync(join(generatedDir, 'sources.json'), 'utf8'),
  ) as PreparedFile[];
  const originalOf = new Map(
    prepared.map((f) => [toPosix(relative(REPO_ROOT, join(generatedDir, f.target))), f.source]),
  );
  const exampleRel = toPosix(relative(REPO_ROOT, exampleDir));
  /** Copied documents in the order prepare-content.ts lists them; other files stay as sorted. */
  const order = new Map([...originalOf.keys()].map((path, index) => [path, index]));
  const position = (file: string): number => order.get(`${exampleRel}/${file}`) ?? order.size;
  const inPreparedOrder = (a: string, b: string): number => position(a) - position(b);
  const pages: Array<
    Omit<PlannedPage, 'build'> & { readonly make: (links: LinkResolver) => PlannedPage['build'] }
  > = [];
  const errorRecords: Array<{ readonly route: string; readonly record: ErrorRecord }> = [];

  for (const source of config.sources) {
    const section = SECTIONS[source.id];
    if (section === undefined) throw new Error(`no site section for source ${source.id}`);
    for (const file of source.options.include.flatMap(filesOf).sort(inPreparedOrder)) {
      const repoPath = `${exampleRel}/${file}`;
      if (source.adapter === 'json') {
        const data = JSON.parse(readFileSync(join(exampleDir, file), 'utf8')) as Record<
          string,
          unknown
        >;
        // This site's own reference file: records of ErrorRecord, at the configured path.
        const records = (source.options.records ?? '')
          .split('.')
          .filter((key) => key !== '')
          .reduce<unknown>(
            (value, key) => (value as Record<string, unknown>)[key],
            data,
          ) as readonly ErrorRecord[];
        for (const record of records) {
          const route = routeOf(
            source.options.map?.url ?? '',
            record as unknown as Readonly<Record<string, string>>,
          );
          errorRecords.push({ route, record });
          pages.push({
            route,
            section,
            source: repoPath,
            listed: false,
            make: () => () => errorPage(record),
          });
        }
        continue;
      }
      const name = posix.basename(file).replace(/\.[^.]+$/, '');
      const route = routeOf(source.options.url?.pattern ?? '/{name}', { name });
      const original = originalOf.get(repoPath) ?? repoPath;
      const mdx = source.adapter === 'mdx';
      pages.push({
        route,
        section,
        source: original,
        make: (links) => () => {
          const tree = parse(readFileSync(join(exampleDir, file), 'utf8'), mdx);
          const result = convert(tree, {
            file: original,
            resolveLink: (url) => links(url, original),
            excludeComponents: new Set(source.options.jsx?.excludeComponents ?? []),
            indexAttributes: new Map(Object.entries(source.options.jsx?.indexAttributes ?? {})),
          });
          return { ...result, title: result.title ?? name };
        },
      });
    }
  }

  // Links resolve against every page, by original path and by route.
  const byOriginal = new Map(pages.map((p) => [p.source, p.route]));
  const routes = new Set(pages.map((p) => p.route));
  routes.add(ERRORS_ROUTE);
  const links: LinkResolver = (url, from) => resolveLink(url, from, byOriginal, routes);
  return [
    ...pages.map(({ make, ...page }) => ({ ...page, build: make(links) })),
    {
      route: ERRORS_ROUTE,
      section: 'reference' as const,
      source: `${exampleRel}/content/reference/errors.json`,
      build: () => errorsOverview(errorRecords),
    },
  ];
}

type LinkResolver = (url: string, from: string) => { href: string; internal: boolean } | undefined;

/** The overview of the error reference (a page of the site, not a document of the index). */
export const ERRORS_ROUTE = '/reference/errors';

/** The repository on GitHub, as the package READMEs link to it (absolute, for npm; M5 S2). */
const REPOSITORY = 'https://github.com/Mahipkaushal/yoursearch/';

/**
 * The site route of a link to this repository's `main` branch on GitHub, when it names a
 * prepared file: `blob/main/<file>` keeps its anchor; `tree/main/<folder>` (with `#readme`,
 * as the READMEs link to other packages) is the page of that folder's README. Anything
 * else stays an external link.
 */
function repositoryLink(url: string, byOriginal: ReadonlyMap<string, string>): string | undefined {
  if (!url.startsWith(REPOSITORY)) return undefined;
  const rest = url.slice(REPOSITORY.length);
  const hashAt = rest.indexOf('#');
  const path = hashAt === -1 ? rest : rest.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : rest.slice(hashAt);
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  if (decoded.startsWith('blob/main/')) {
    const route = byOriginal.get(posix.normalize(decoded.slice('blob/main/'.length)));
    return route === undefined ? undefined : `${route}${fragment}`;
  }
  if (decoded.startsWith('tree/main/')) {
    const folder = posix.normalize(decoded.slice('tree/main/'.length)).replace(/\/$/, '');
    const route = byOriginal.get(`${folder}/README.md`);
    if (route === undefined) return undefined;
    return fragment === '#readme' || fragment === '' ? route : `${route}${fragment}`;
  }
  return undefined;
}

/**
 * A link target: an anchor on the same page; a page of this site (a relative link to a
 * prepared file, resolved from the file's original location, or a site route); or a safe
 * absolute URL (safeHref of @yoursearch/ui). Anything else cannot be linked.
 */
export function resolveLink(
  url: string,
  from: string,
  byOriginal: ReadonlyMap<string, string>,
  routes: ReadonlySet<string>,
): { href: string; internal: boolean } | undefined {
  if (url.startsWith('#')) return url.length > 1 ? { href: url, internal: true } : undefined;
  const repositoryRoute = repositoryLink(url, byOriginal);
  if (repositoryRoute !== undefined) return { href: repositoryRoute, internal: true };
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(url) || url.startsWith('//')) {
    const safe = /^https?:/i.test(url) ? safeHref(url) : undefined;
    return safe === undefined ? undefined : { href: safe, internal: false };
  }
  const hashAt = url.indexOf('#');
  const path = hashAt === -1 ? url : url.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : url.slice(hashAt);
  if (path.startsWith('/')) {
    return routes.has(path) ? { href: `${path}${fragment}`, internal: true } : undefined;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const route = byOriginal.get(posix.normalize(posix.join(posix.dirname(from), decoded)));
  return route === undefined ? undefined : { href: `${route}${fragment}`, internal: true };
}

/** One record of content/reference/errors.json. */
interface ErrorRecord {
  readonly code: string;
  readonly package: string;
  readonly retryable: string;
  readonly summary: string;
  readonly details: string;
}

const text = (value: string): InlineNode[] => [{ type: 'text', value }];

/** The page of one error code: its title is the code, as in the index (`map.title`). */
function errorPage(record: ErrorRecord) {
  const id = new GithubSlugger().slug(record.code);
  const fact = (label: string, value: InlineNode): { children: BlockNode[] } => ({
    children: [{ type: 'paragraph', children: [{ type: 'strong', children: text(label) }, value] }],
  });
  const body: BlockNode[] = [
    { type: 'heading', depth: 1, id, children: [{ type: 'inlineCode', value: record.code }] },
    { type: 'paragraph', children: text(record.summary) },
    { type: 'paragraph', children: text(record.details) },
    {
      type: 'list',
      ordered: false,
      items: [
        fact('Package: ', { type: 'inlineCode', value: record.package }),
        fact('Retryable: ', { type: 'text', value: record.retryable }),
      ],
    },
    {
      type: 'paragraph',
      children: [
        { type: 'link', href: ERRORS_ROUTE, internal: true, children: text('All error codes') },
      ],
    },
  ];
  return {
    title: record.code,
    body,
    warnings: [],
    headings: [{ depth: 1, text: record.code, id }],
  };
}

/** The overview of every error code, with links to their pages. */
function errorsOverview(
  records: ReadonlyArray<{ readonly route: string; readonly record: ErrorRecord }>,
) {
  const title = 'Error codes';
  const rows: Array<ReadonlyArray<readonly InlineNode[]>> = [
    [text('Code'), text('Package'), text('Retryable')],
    ...records.map(({ route, record }) => [
      [
        {
          type: 'link',
          href: route,
          internal: true,
          children: [{ type: 'inlineCode', value: record.code }],
        },
      ] satisfies InlineNode[],
      [{ type: 'inlineCode', value: record.package }] satisfies InlineNode[],
      text(record.retryable),
    ]),
  ];
  const body: BlockNode[] = [
    { type: 'heading', depth: 1, id: 'error-codes', children: text(title) },
    {
      type: 'paragraph',
      children: text(
        'Every error code of the search packages, and whether repeating the operation can help.',
      ),
    },
    { type: 'table', align: [null, null, null], rows },
  ];
  return { title, body, warnings: [], headings: [{ depth: 1, text: title, id: 'error-codes' }] };
}

export interface BuiltSite {
  readonly pages: readonly PageData[];
  readonly warnings: readonly Warning[];
}

/** Build every page in memory; links to missing anchors are warnings too. */
export function buildSite(planned: readonly PlannedPage[] = planPages()): BuiltSite {
  const warnings: Warning[] = [];
  const pages: PageData[] = [];
  const anchors = new Map<string, Set<string>>();
  for (const page of planned) {
    const built = page.build();
    warnings.push(...built.warnings);
    anchors.set(
      page.route,
      new Set(built.headings.flatMap((h) => (h.id === undefined ? [] : [h.id]))),
    );
    pages.push({
      route: page.route,
      title: built.title,
      section: page.section,
      source: page.source,
      listed: page.listed !== false,
      body: built.body,
    });
  }
  for (const page of pages) {
    for (const href of internalLinks(page.body)) {
      const hashAt = href.indexOf('#');
      if (hashAt === -1) continue;
      const route = hashAt === 0 ? page.route : href.slice(0, hashAt);
      const anchor = decodeURIComponent(href.slice(hashAt + 1));
      if (anchors.get(route)?.has(anchor) !== true) {
        warnings.push({ file: page.source, message: `link to a missing anchor: ${href}` });
      }
    }
  }
  return { pages, warnings };
}

function internalLinks(nodes: ReadonlyArray<BlockNode | InlineNode>): string[] {
  const out: string[] = [];
  const visit = (node: BlockNode | InlineNode): void => {
    if (node.type === 'link' && node.internal) out.push(node.href);
    if ('children' in node) for (const child of node.children) visit(child);
    if (node.type === 'list') for (const item of node.items) item.children.forEach(visit);
    if (node.type === 'table')
      for (const row of node.rows) for (const cell of row) cell.forEach(visit);
  };
  nodes.forEach(visit);
  return out;
}

/** Write the page data and the page list. */
export function writeSite(site: BuiltSite, outDir: string = PAGES_DIR): void {
  rmSync(outDir, { recursive: true, force: true });
  for (const page of site.pages) {
    const file = join(outDir, pageDataPath(page.route).slice('/pages/'.length));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(page)}\n`);
  }
  const index: PageIndexEntry[] = site.pages.map(({ route, title, section, listed }) => ({
    route,
    title,
    section,
    listed,
  }));
  writeFileSync(
    join(outDir, PAGE_INDEX_PATH.slice('/pages/'.length)),
    `${JSON.stringify(index, null, 2)}\n`,
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = buildSite();
  writeSite(site);
  for (const w of site.warnings) {
    console.warn(
      `warning: ${w.file}${w.line === undefined ? '' : `:${String(w.line)}`}: ${w.message}`,
    );
  }
  console.log(
    `Wrote ${String(site.pages.length)} pages into ${PAGES_DIR} (${String(site.warnings.length)} warnings)`,
  );
}
