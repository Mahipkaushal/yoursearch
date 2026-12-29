# YourSearch: Content Model

> Status: Accepted (Task 0, revision 2), maintained with the implementation. M0-M3 are implemented and accepted (M2: 2026-12-10; M3: 2026-12-12, merged to `main` by PR #4). M4 (the UI) is accepted (2026-12-23) and merged to `main` by PR #6. M5 (the v0.1.0 release) is planned (TECHNICAL_DECISIONS TD-31) and not implemented yet. Sections marked *As implemented* record deviations.
> Related: [ARCHITECTURE.md](./ARCHITECTURE.md), [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md), [SECURITY_AND_PERFORMANCE.md](./SECURITY_AND_PERFORMANCE.md)

This document defines the normalized document contract, the path every document takes from source to index, and the `ContentAdapter` plugin interface. It also specifies how each built-in adapter produces documents. The types live in `@yoursearch/core` as type-only exports. Zod validation schemas for them live in `@yoursearch/indexing`, so the browser bundle never ships Zod.

---

## 1. Concepts

```mermaid
flowchart LR
  S["Source<br/>config entry with id"] --> A["Adapter<br/>markdown, mdx, json, pdf, url, custom"]
  A -->|"emits"| D["DocumentDraft<br/>partial, adapter-shaped"]
  D --> P["Indexing pipeline<br/>normalize, validate, limit, dedupe"]
  P -->|"produces"| SD["SearchDocument<br/>complete, validated"]
  SD --> IX["Inverted index<br/>searchable fields"]
  SD --> DS["Document store<br/>StoredDocument"]
```

- An **adapter** extracts content. It never decides final IDs, limits, deduplication, or ranking. Those are pipeline concerns, which keeps every adapter consistent.
- A **SearchDocument** is what gets indexed. A **StoredDocument** is the subset published for display and snippets.

---

## 2. `SearchDocument`

```ts
interface SearchDocument {
  /** Stable, unique within a build. See section 4.1. */
  id: string;
  /** Semantic kind, e.g. 'doc' | 'post' | 'project' | 'page' | 'resume'. Open set, configured per source. */
  type: string;
  title: string;
  description?: string;
  /** Plain-text body: prose only, whitespace-normalized, no markup. */
  content: string;
  /** Plain-text code from code blocks and inline code (developer-focused field). */
  code?: string;
  /** Root-relative ('/docs/intro') or absolute http(s) URL. */
  url: string;
  tags: string[];
  headings: Heading[];
  authors: Author[];
  /** ISO 8601, normalized to UTC 'YYYY-MM-DDTHH:mm:ss.sssZ'. */
  publishedAt?: string;
  modifiedAt?: string;
  /** BCP 47 tag, e.g. 'en', 'pt-BR'. */
  language?: string;
  source: SourceInfo;
  /** Small, flat, JSON-primitive metadata for filtering and display. Not searchable by default. */
  metadata?: Record<string, MetadataValue>;
}

interface Heading {
  depth: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  /** Fragment id without '#', e.g. 'install-the-cli'. */
  anchor?: string;
}

interface Author {
  name: string;
  url?: string;
}

interface SourceInfo {
  /** Config source id, e.g. 'docs'. */
  sourceId: string;
  /** Adapter name, e.g. 'mdx'. */
  adapter: string;
  format: 'markdown' | 'mdx' | 'json' | 'pdf' | 'html' | 'text';
  /** Project-relative POSIX path, or absolute URL for the url adapter. Never an absolute local path. */
  location: string;
  /** JSON Pointer (RFC 6901) into a JSON file, if applicable. */
  pointer?: string;
  /** 1-based page, when the pdf adapter splits by page. */
  page?: number;
  /** sha256 of the canonical searchable fields (section 4.10). */
  contentHash: string;
}

type MetadataValue = string | number | boolean | null | Array<string | number | boolean>;
```

### 2.1 Field Roles

Weights are defaults and can be configured (see [TECHNICAL_DECISIONS.md TD-08](./TECHNICAL_DECISIONS.md#td-08-relevance-model-and-defaults)).

| Field | Required | Searchable (weight) | Stored | Filterable | Limit (default) |
| --- | --- | --- | --- | --- | --- |
| `id` | yes | no | yes | no | 256 chars |
| `type` | yes (defaults to source `type` or `'page'`) | no | yes | yes | 64 chars |
| `title` | yes | **4.0** | yes | no | 512 chars |
| `headings[].text` | no | **2.5** (joined with `\n`, used for scoring only) | yes, complete ordered list with anchors, used for `bestHeading` ([ARCHITECTURE section 7.3](./ARCHITECTURE.md#73-heading-matching-and-bestheading)) | no | 500 headings, 256 chars each, applied once before both |
| `tags` | no | **2.0** | yes | yes | 50 tags, 64 chars each |
| `description` | no | **1.5** | yes | no | 2,000 chars |
| `authors[].name` | no | **1.0** | yes | yes (`authors`) | 20 authors |
| `content` | yes (may be empty) | **1.0** | truncated, for snippets | no | 200,000 chars indexed, 20,000 stored |
| `code` | no | **0.5** | no | no | 100,000 chars |
| `url` | yes | no | yes | no | 2,048 chars |
| `publishedAt`, `modifiedAt` | no | no | yes | no (recency signal only) | ISO 8601 |
| `language` | no | no | yes | yes | BCP 47 |
| `source.sourceId` | yes | no | yes (as `source`) | yes (`source`) | 64 chars |
| `source.*` (rest) | yes | no | **no** (build report only) | no | - |
| `metadata` | no | no | allowlisted keys only | allowlisted keys only (`metadata.<key>`) | 32 keys, 1,000 chars per value |

What happens when a limit is exceeded is defined in [SECURITY_AND_PERFORMANCE.md section 3](./SECURITY_AND_PERFORMANCE.md#3-default-limits). Text fields are truncated at a word boundary with a warning. Count limits drop the excess with a warning. Required-field violations follow `onInvalid`.

---

## 3. `StoredDocument` (Published Fields)

The document store is public. It holds only what the UI needs:

```ts
interface StoredDocument {
  id: string;
  type: string;
  title: string;
  description?: string;
  url: string;
  tags: string[];
  headings: Heading[];
  authors: Author[];
  publishedAt?: string;
  modifiedAt?: string;
  language?: string;
  source: string;                         // sourceId only
  metadata?: Record<string, MetadataValue>; // only keys listed in config store.metadata
  /** Snippet source. Omitted when store.content = 'none'. */
  content?: string;
}
```

`store.content` options: `'excerpt'` (default, first 20,000 characters), `'full'`, or `'none'`. With `'none'`, snippets fall back to `description`. This trades snippet quality against artifact size and how much content is exposed.

`headings` are always stored, in full and in index order, whatever `store.content` is. Heading selection needs them (ARCHITECTURE section 7.3).

> **Public by construction.** Every stored field above can be downloaded by anyone who can reach the site. `store.content: 'none'` removes the readable text but **not** the indexed terms: the inverted index still holds every term of `title`, `headings`, `tags`, `description`, `authors`, `content` (up to the indexing limit), and `code` for each document, from which the content can be partly reconstructed. The **publication report** (ARCHITECTURE section 3.4, `yoursearch inspect --publication`) lists exactly which documents and fields are published, their sizes, truncations, and excluded documents with reasons. See [SECURITY_AND_PERFORMANCE.md section 2.10](./SECURITY_AND_PERFORMANCE.md#210-content-exposure).

---

## 4. Document Lifecycle

```mermaid
flowchart TD
  D["DocumentDraft from adapter"] --> X{"draft: true and<br/>includeDrafts off?"}
  X -- yes --> SKIP1["Skip, info diagnostic"]
  X -- no --> N["Normalize<br/>text, dates, tags, urls, defaults"]
  N --> I["Derive id if missing"]
  I --> L["Apply limits<br/>truncate or drop with warning"]
  L --> V{"Zod validate<br/>SearchDocument"}
  V -- invalid --> POL{"onInvalid"}
  POL -- error --> FAIL["Fail build with<br/>source location"]
  POL -- skip --> SKIP2["Skip, warning"]
  V -- valid --> H["Compute contentHash"]
  H --> DD["Deduplicate<br/>id, canonical url, content"]
  DD --> SORT["Sort by id, code-point order"]
  SORT --> OUT["SearchDocument array<br/>to core.buildIndex"]
```

### 4.1 Document IDs

IDs must be **stable across builds** so that analytics, bookmarks, and golden tests stay valid.

1. An explicit ID from the content wins (frontmatter `id`, the JSON field mapped to `id`).
2. Otherwise the adapter's natural key is used, prefixed with the source ID:
   - files: `"<sourceId>:<path relative to source root, POSIX, extension removed>"` -> `docs:guide/install`
   - JSON records: `"<sourceId>:<mapped key or JSON pointer>"`
   - PDF page split: `"<sourceId>:<path>#page=<n>"`
   - URL: `"<sourceId>:<canonical URL>"`
3. IDs are NFC-normalized, may contain any printable characters except control characters, and are compared by exact code points.
4. **Duplicate IDs fail the build** by default (`dedupe.ids: 'error'`). `'first'` keeps the first one in source order and warns.

*Clarified at M2 (TD-26):* rules 1 and 2 disagree about JSON. As implemented, a JSON field mapped to `id` is prefixed like a natural key (`map.id: 'slug'` gives `projects:my-slug`), which avoids collisions between sources. Unmapped JSON records get `<sourceId>:<file key>#<JSON pointer>`. Markdown and MDX frontmatter `id` is used as-is.

### 4.2 URLs

- Allowed: root-relative paths (`/docs/intro`), and absolute `https:` URLs (`http:` only when `allowHttp: true`). Rejected: `javascript:`, `data:`, `vbscript:`, `file:`, protocol-relative `//host`, and any URL containing userinfo.
- With `site.baseUrl` set, root-relative URLs stay root-relative in artifacts (portable across environments). `baseUrl` is used only for canonical-URL comparison and the URL adapter.
- Each source maps its natural key to a URL through `url` options (section 6). Frontmatter `permalink` or `slug` overrides that.
- Fragments are removed from document URLs. Heading anchors are added at query time (`bestHeading.url`).

### 4.3 Text Normalization

The same normalization applies to every text field:

1. Decode to a JavaScript string (UTF-8. A BOM is stripped. Invalid sequences become U+FFFD, plus a warning).
2. CRLF and CR become LF. Unicode NFC.
3. Remove C0/C1 control characters except `\n` and `\t`. Remove zero-width characters and bidi overrides (U+202A-U+202E, U+2066-U+2069).
4. Collapse runs of whitespace (paragraph breaks are kept as a single `\n` in `content` to help snippet windowing).
5. Trim.

This is *storage* normalization. *Search* normalization (case folding, diacritic folding, tokenization) belongs to the analyzer in `core` and is applied the same way at index time and query time.

### 4.4 Dates

Accepted inputs are ISO 8601 strings, `YYYY-MM-DD`, `Date` objects (from YAML), and PDF date strings. All are converted to UTC ISO strings. Date-only values become `T00:00:00.000Z`. An unparseable date produces a warning and the field is omitted. Dates are never filled in from the file system's modification time by default, because mtime isn't reproducible across checkouts. Opting in (`dates.fromGit: true`) is a roadmap item.

### 4.5 Tags

Tags are trimmed, NFC-normalized, deduplicated case-insensitively (the first spelling is kept for display), and kept in first-seen order. Filter matching is case-insensitive.

### 4.6 Headings and Anchors

Adapters extract headings in document order. Anchors are:

- taken from explicit IDs when the source has them (`{#custom-id}` syntax is not parsed in v0.1; HTML `id` attributes are, for the URL adapter), or
- generated with the configured slugger (default `github`, which matches `rehype-slug` and GitHub). The `none` option omits anchors.

Because the site renderer produces the anchors, a site with a different slug algorithm must configure the matching option. This is documented as a common integration problem.

Further rules, needed for `bestHeading` (ARCHITECTURE section 7.3):

- **Unique per document.** Repeated heading text gets distinct anchors in the slugger's usual way (`usage`, `usage-1`, `usage-2`), which matches what `rehype-slug` renders. Duplicate *explicit* anchors keep the first one and drop the anchor from later duplicates, with a warning.
- **Position is identity.** The ordered heading list is the record of headings. Its limits (count and length) are applied once, before the list is used both to build the searchable `headings` field and to fill `StoredDocument.headings`, so the two always agree.
- When the first depth-1 heading becomes the `title`, it is removed from the list before limits are applied. *Changed at M2 (TD-26):* anchors are generated **before** it is removed, in document order, because `rehype-slug` slugs the title heading on the rendered page too. Generating them afterwards would give a later `## Usage` the anchor `usage` where the page renders `usage-1`.

### 4.7 Metadata

Metadata values must be JSON primitives or arrays of primitives, so nested objects are rejected with a warning. Keys must match `^[A-Za-z][A-Za-z0-9_.-]{0,63}$`. The keys `__proto__`, `constructor`, and `prototype` are rejected. Values are copied into null-prototype objects. Only keys listed in `store.metadata` are published, and only keys listed in `filters` are filterable.

### 4.8 Validation Policy

`onInvalid: 'error' | 'skip'` (default `'error'`). Every diagnostic carries `{ level, code, sourceId, location, pointer?, message }`. `yoursearch build --strict` also turns warnings (truncations, dropped tags, unparseable dates) into errors, for CI.

### 4.9 Deduplication

| Key | Default policy | Notes |
| --- | --- | --- |
| `id` | `error` | Hard identity. |
| Canonical URL | `first` + warning | Canonical form: lowercase scheme and host, default port removed, fragment removed, trailing slash normalized as configured, query parameters sorted, `utm_*` removed. Catches the same page coming from Markdown and from the URL adapter. |
| `contentHash` | `warn` | The same content under different IDs and URLs is often intentional (versioned docs), so it is reported but kept. |

"First" means first in **source order as listed in the config**, then by ID. That is deterministic and lets users rank one source above another.

*Clarified at M2 (TD-26):* duplicate content is compared on `title`, `description`, `content`, and `code`. `contentHash` (section 4.10) includes `url`, so it could never match the same content under different URLs.

### 4.10 `contentHash`

`sha256` of canonical JSON containing `type, title, description, content, code, url, tags, headings, authors, publishedAt, modifiedAt, language, metadata`. It is used for deduplication and future incremental builds. It is not published. `buildId` is derived from the published artifacts instead (ARCHITECTURE section 6.3).

---

## 5. `ContentAdapter` Interface

```ts
interface ContentAdapter<Options = unknown> {
  /** Unique adapter name used in config, e.g. 'markdown'. */
  readonly name: string;
  /** Adapter version. Recorded in manifest generator.adapters (so part of buildId) and in inputFingerprint. */
  readonly version: string;
  /** Capabilities the pipeline must grant through the context. */
  readonly capabilities: ReadonlyArray<'filesystem' | 'network'>;
  /** Validate and default raw config options. Throws a diagnostic-friendly error. */
  parseOptions(raw: unknown): Options;
  /** Stream drafts. Must honour context.signal and context.limits. */
  load(context: AdapterContext<Options>): AsyncIterable<DocumentDraft>;
}

interface AdapterContext<Options> {
  source: { id: string; type?: string; options: Options };
  limits: ResolvedLimits;
  logger: DiagnosticLogger;         // info / warn / error with location
  signal: AbortSignal;
  fs?: SafeFileSystem;              // present when 'filesystem' is declared
  fetcher?: SafeFetcher;            // present when 'network' is declared (added with the URL adapter, M7)
  cache: AdapterCache;              // namespaced per source under .yoursearch/cache (used from M7)
}

interface SafeFileSystem {
  /** Sorted, root-confined glob. Never follows symlinks outside the project root. */
  glob(patterns: string[], options?: { ignore?: string[] }): Promise<string[]>;
  /** Reads at most maxBytes, otherwise throws FILE_TOO_LARGE. */
  readFile(path: string, options: { maxBytes: number }): Promise<Uint8Array>;
  stat(path: string): Promise<{ size: number }>;
}

interface SafeFetcher {
  /** SSRF-guarded GET. See SECURITY_AND_PERFORMANCE.md section 2.3. */
  get(url: string, options?: { accept?: string[]; maxBytes?: number }): Promise<FetchedResource>;
}

interface DocumentDraft {
  id?: string;
  type?: string;
  title?: string;
  description?: string;
  content: string;
  code?: string;
  url?: string;
  tags?: string[];
  headings?: Array<{ depth: number; text: string; anchor?: string }>;
  authors?: Array<string | { name: string; url?: string }>;
  publishedAt?: string | Date;
  modifiedAt?: string | Date;
  language?: string;
  metadata?: Record<string, unknown>;
  draft?: boolean;
  source: { location: string; format: SourceInfo['format']; pointer?: string; page?: number };
}
```

**Adapter rules:**

1. Adapters are **trusted code**. The context passes guarded I/O so that well-behaved adapters are safe by construction, but it is not a sandbox. Third-party adapters must be reviewed like any other dependency.
2. Adapters emit plain text. Markup must be converted with the shared helpers (`mdast -> text`, `hast -> text`).
3. Adapters must not compute final IDs from absolute paths, timestamps, or anything random.
4. Adapters should emit drafts in a stable order. The pipeline sorts anyway, but stable emission makes diagnostics reproducible.
5. CPU-heavy or crash-prone parsing (PDF) runs in a `worker_threads` worker with a timeout and `resourceLimits`. See [SECURITY_AND_PERFORMANCE.md section 2.1](./SECURITY_AND_PERFORMANCE.md#21-pdf-parsing).

**Custom adapter sketch (config file):**

```ts
import { defineConfig } from '@yoursearch/config';
import { changelogAdapter } from './search/changelog-adapter';

export default defineConfig({
  adapters: [changelogAdapter],              // registered alongside the built-ins
  sources: [{ id: 'changelog', adapter: 'changelog', type: 'release', options: { file: 'CHANGELOG.md' } }],
});
```

---

## 6. Built-in Adapters

| Adapter | Package | Milestone | Release |
| --- | --- | --- | --- |
| `markdown`, `mdx`, `json` | `@yoursearch/adapters` | M2 | **v0.1** |
| `pdf` | `@yoursearch/adapter-pdf` | M6 | after v0.1 |
| `url` | `@yoursearch/adapters` | M7 | after v0.1 |

The PDF and URL specifications below are designs for their milestones. v0.1 doesn't ship or stub them.

All file-based adapters share these source options: `include` (globs), `exclude` (globs; dotfiles and `node_modules` are always excluded), `root` (base for natural keys), `type`, and `url` mapping:

```ts
interface UrlMapping {
  base?: string;                  // '/docs'
  pattern?: string;               // '/docs/{path}' with {path}, {slug}, {dir}, {name}
  trailingSlash?: 'never' | 'always' | 'preserve';
  index?: 'strip' | 'keep';       // 'guide/index.md' -> '/docs/guide'
}
```

Template values are URL-encoded per path segment. A mapping that produces a disallowed URL (section 4.2) is a validation error.

### 6.1 Markdown (`markdown`)

- **Inputs:** `.md`, `.markdown`.
- **Pipeline:** `unified` -> `remark-parse` -> `remark-gfm` -> `remark-frontmatter` (YAML) -> walk mdast. Frontmatter is parsed with `yaml` using strict limits (see SECURITY section 2.4).
- **Extraction:**

| SearchDocument field | Source (first match wins) |
| --- | --- |
| `id` | frontmatter `id` -> natural key |
| `title` | frontmatter `title` -> first depth-1 heading -> file name |
| `description` | frontmatter `description` / `summary` / `excerpt` -> first paragraph (truncated to 300 chars) |
| `content` | text of paragraphs, lists, tables, blockquotes, and headings |
| `code` | fenced code blocks (`code: 'field'`, the default), folded into `content` (`'content'`), or dropped (`'drop'`). *Changed at M2 (TD-26):* inline code stays in the prose `content`, so sentences in snippets stay whole. |
| `headings` | all headings with slug anchors. The first depth-1 heading is excluded when it became the title. |
| `tags` | frontmatter `tags` / `keywords` (string or array) |
| `authors` | frontmatter `author` / `authors` |
| `publishedAt` / `modifiedAt` | frontmatter `date` / `publishedAt` / `published`, `updated` / `modifiedAt` / `lastmod` |
| `language` | frontmatter `lang` / `language` -> source option `language` |
| `draft` | frontmatter `draft: true` |
| `metadata` | remaining frontmatter keys that pass section 4.7 rules |
| `url` | frontmatter `permalink` / `slug` -> `UrlMapping` |

- **Raw HTML in Markdown:** parsed with `rehype-parse` (fragment mode) and reduced to text. `script`, `style`, `template`, `iframe`, and `noscript` content is dropped. The same elements are also dropped when they are written as JSX in MDX, or inline inside a paragraph (where the parser splits `<script>`, its text, and `</script>` into separate nodes). Other inline tags (`<span>x</span>`) keep their text, as plain text.
- **Field aliases** are configurable (`frontmatter: { title: 'heading', tags: 'categories' }`).
- **Parsing work budget (M5):** before parsing, a deterministic estimate of the parser's work rejects pathological structure (thousands of separate lists or setext headings, nested emphasis, deeply nested lists, huge tables, or tens of thousands of short blocks, such as a 100,000-item list) as an invalid document: `MARKDOWN_TOO_COMPLEX`, with the line and the estimate that passed its fixed limit, handled by `onInvalid` (SECURITY_AND_PERFORMANCE section 2.4).

### 6.2 MDX (`mdx`)

- **Inputs:** `.mdx`.
- **Pipeline:** the same as Markdown plus `remark-mdx`. **MDX is parsed, never compiled or executed.**
- **Node handling:**

| MDX node | Default handling | Option |
| --- | --- | --- |
| `mdxjsEsm` (import/export) | Dropped | - |
| `mdxFlowExpression`, `mdxTextExpression` (`{...}`) | Dropped | - |
| JSX element (`<Callout>...</Callout>`) | Children's text is indexed | `jsx.excludeComponents: ['Playground']` drops a component's children |
| JSX attributes | Ignored | `jsx.indexAttributes: { Callout: ['title'] }` indexes listed string-literal attributes |

- **Limitation (documented):** content that components generate at render time (imported data, computed props) can't be indexed statically. Users who need it should index the rendered site with the URL adapter.
- **Syntax errors:** an MDX parse error is a document-level diagnostic with line and column, handled by `onInvalid`.
- **Parsing work budget (M5):** the Markdown budget of section 6.1 applies, with a lower limit for many short blocks, plus nested expression braces (`MARKDOWN_TOO_COMPLEX`). MDX is always counted in full, code blocks included. While it parses, the JavaScript in expressions, attributes, and import/export blocks also has a fixed budget per file, retries included: a file over it is invalid (`MARKDOWN_TOO_COMPLEX`, with the line and column of the expression). Large inline data belongs in an import/export block, and long code samples in fenced code blocks.

### 6.3 JSON (`json`)

- **Inputs:** `.json` files (one or more via `include`). JSON Lines is a roadmap item.
- **Record selection:** `records` is a dot path to an array (`'projects'`, `'data.items'`). If omitted, the root must be an array, or the root object is treated as a single record. No JSONPath dependency.
- **Mapping:** each `SearchDocument` field maps from a record field path, a list of paths (concatenated with `\n`), or a template:

```ts
{
  id: 'slug',
  title: 'name',
  description: 'summary',
  content: ['summary', 'body', 'highlights'],
  contentFormat: 'text',               // or 'markdown': run through the Markdown-to-text pipeline
  url: '/projects/{slug}',             // template; values are URL-encoded
  tags: 'stack',
  authors: 'team[].name',              // '[]' maps over an array
  publishedAt: 'startedAt',
  metadata: { category: 'category', stars: 'github.stars' },
}
```

- **Source location:** `source.pointer` is the record's RFC 6901 JSON Pointer (`/projects/3`). Diagnostics use it.
- **Markdown content:** with `contentFormat: 'markdown'`, the mapped text of each record passes the Markdown parsing work budget (section 6.1) before it is parsed; a record over it is invalid (`MARKDOWN_TOO_COMPLEX`, with the record's JSON Pointer) and the other records are kept.
- **Safety:** parsing happens after the size check. Mapped values have to be the expected primitive types, so an object where a string is expected is a validation error. Unmapped fields are ignored, never spread into documents.

### 6.4 PDF (`pdf`, package `@yoursearch/adapter-pdf`, M6, after v0.1)

- **Inputs:** local `.pdf` files only. Remote PDFs aren't fetched.
- **Engine:** `pdfjs-dist` (the legacy Node build), text extraction only, in a `worker_threads` worker with hardened options (SECURITY section 2.1).
- **Granularity:** `split: 'document'` (default) gives one document per file. `'page'` gives one document per page, with the URL `.../file.pdf#page=N` and the ID suffix `#page=N`.

| SearchDocument field | Source (first match wins) |
| --- | --- |
| `title` | `titles[path]` from config -> PDF `Title` metadata (if it isn't junk like `Microsoft Word - doc1.docx`) -> file name |
| `description` | PDF `Subject` -> first 300 chars of content |
| `content` | text items joined in reading order. Line-end hyphenation is joined. NFKC is applied for ligatures. |
| `headings` | the PDF outline (bookmarks), when present, mapped to depth by nesting, with no anchors |
| `authors` | PDF `Author` (split on `;` and `,` only when `splitAuthors: true`) |
| `tags` | PDF `Keywords` (split on `,` and `;`) |
| `publishedAt` / `modifiedAt` | PDF `CreationDate` / `ModDate` |
| `url` | `UrlMapping` (where the site serves the file) |

- **Not supported (diagnostic, not failure):** encrypted or password-protected PDFs, and image-only or scanned PDFs (extracted text below `minTextChars` gives the warning `PDF_NO_TEXT`; OCR is out of scope). XFA forms are ignored.

### 6.5 URL (`url`, M7, after v0.1)

- **Inputs:** an explicit list. `urls: string[]` or `urls: Array<{ url: string; type?: string; title?: string }>`. **No link following, no crawling.** Each URL is fetched at most once per build.
- **Fetching:** through `SafeFetcher` only (SSRF guard, DNS pinning, size and time caps, redirect policy). See SECURITY sections 2.2-2.3.
- **robots.txt:** respected by default (`robots: 'respect'`). A per-source opt-out (`robots: 'ignore'`) exists for one's own sites. It's recorded in the build report and printed as a warning. A disallowed URL is excluded with reason `ROBOTS_DISALLOWED`. See SECURITY section 2.2 for the RFC 9309 behaviour.
- **Accepted content types:** `text/html`, `application/xhtml+xml`, `text/plain`, `text/markdown`. Markdown responses go through the Markdown pipeline.
- **HTML extraction:** `rehype-parse` -> hast. Content root: `contentSelector` (`hast-util-select`) -> `main` -> `[role=main]` -> `article` -> `body`. Always removed: `script, style, noscript, template, iframe, object, embed, svg, canvas, form, nav, header, footer, aside`, plus `excludeSelectors`.

| SearchDocument field | Source (first match wins) |
| --- | --- |
| `id` | `"<sourceId>:<canonical URL>"` |
| `url` | the configured URL (canonicalized). `<link rel=canonical>` is used only when it's on the same origin and allowed by the policy. |
| `title` | config `title` -> `og:title` -> `<title>` -> first `h1` |
| `description` | `meta[name=description]` -> `og:description` -> first paragraph |
| `content` / `code` | text of the content root. `pre` and `code` go to `code`. |
| `headings` | `h1`-`h6` in the content root, with anchors from `id` attributes |
| `authors` | `meta[name=author]` |
| `publishedAt` / `modifiedAt` | `article:published_time` / `article:modified_time` -> first `time[datetime]` |
| `language` | `<html lang>` |
| `tags` | `article:tag` / `meta[name=keywords]` |

- **Reproducibility:** remote content changes, so artifact determinism holds *given the fetched snapshots*. Each response is stored in `.yoursearch/cache/<sourceId>/` with its ETag and Last-Modified. Builds send conditional requests. `yoursearch build --offline` uses only the cache and fails on a cache miss, which gives fully reproducible CI builds from a committed or restored cache.

---

## 7. Example Source Configuration

This example shows the target configuration, including the `resume` (PDF) and `talks` (URL) sources that only become available after v0.1. A v0.1 project uses only the `mdx`, `markdown`, and `json` sources.

```ts
import { defineConfig } from '@yoursearch/config';

export default defineConfig({
  outDir: 'public/yoursearch',
  site: { baseUrl: 'https://example.dev' },
  sources: [
    { id: 'docs', adapter: 'mdx', type: 'doc',
      options: { include: ['content/docs/**/*.mdx'], root: 'content/docs', url: { base: '/docs', index: 'strip' } } },
    { id: 'blog', adapter: 'markdown', type: 'post',
      options: { include: ['content/blog/**/*.md'], url: { pattern: '/blog/{slug}' } } },
    { id: 'projects', adapter: 'json', type: 'project',
      options: { include: ['data/projects.json'], records: 'projects',
                 map: { id: 'slug', title: 'name', content: ['summary', 'body'], url: '/projects/{slug}', tags: 'stack' } } },
    { id: 'resume', adapter: 'pdf', type: 'resume',
      options: { include: ['public/resume.pdf'], url: { base: '' } } },
    { id: 'talks', adapter: 'url', type: 'talk',
      options: { urls: ['https://example.dev/talks/edge-search'] } },
  ],
  store: { content: 'excerpt', metadata: ['category'] },
  filters: ['type', 'tags', 'source', 'metadata.category'],
});
```
