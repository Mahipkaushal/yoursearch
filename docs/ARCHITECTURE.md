# YourSearch: Architecture

> Status: Accepted (Task 0, revision 2), maintained with the implementation. M0-M3 are implemented and accepted (M2: 2026-12-10; M3: 2026-12-12, merged to `main` by PR #4). M4 (section 3.8, TECHNICAL_DECISIONS TD-29) is accepted (2026-12-23), after the full CI tier passed on `1c6fd61`, and merged to `main` by PR #6 (merge commit `166270d`, 2026-12-23). Manual screen-reader validation is deferred, not a release prerequisite (TD-30). M5 (the v0.1.0 release) is planned (TD-31) and not implemented yet. Sections marked *As implemented* record deviations.
> Related: [PRODUCT_VISION.md](./PRODUCT_VISION.md), [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md), [CONTENT_MODEL.md](./CONTENT_MODEL.md), [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md), [SECURITY_AND_PERFORMANCE.md](./SECURITY_AND_PERFORMANCE.md)

This document describes the target architecture. API signatures are **design sketches** that fix names, responsibilities, and data shapes. The final TypeScript will be written milestone by milestone (see [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md)).

---

## 1. Architectural Overview

YourSearch has two phases.

1. **Build time (Node.js).** Adapters read sources and emit document drafts. The indexing pipeline normalizes, validates, bounds, deduplicates, and sorts them, then uses the search core to produce **static index artifacts**: a manifest, index files, and document-store chunks.
2. **Query time (any runtime).** A runtime loads those artifacts into the search core and answers queries. The same core and the same artifacts are used in the browser main thread and a Web Worker. They will also be used by the optional Node server, which is delivered after the first static release (dashed in the diagram).

**Release boundary.** The first usable release (v0.1) is the **static product**: Markdown, MDX, and JSON sources, static artifacts, browser search in a Worker with main-thread fallback, and the UI. PDF, URL ingestion, the server, and hybrid execution come in later milestones ([IMPLEMENTATION_ROADMAP.md section 2](./IMPLEMENTATION_ROADMAP.md#2-milestones-and-release-boundaries)). Their designs appear here only as compatibility constraints. They are not v0.1 APIs.

```mermaid
flowchart LR
  subgraph Build["Build time - Node.js"]
    SRC["Sources<br/>md, mdx, json, pdf, urls"] --> ADP["Adapters"]
    ADP --> PIPE["Indexing pipeline<br/>normalize, validate,<br/>limit, dedupe, sort"]
    CFG["yoursearch.config"] --> PIPE
    PIPE --> CORE1["Search core<br/>analyzer + engine"]
    CORE1 --> OUT["Static artifacts<br/>manifest.json<br/>index + docstore files"]
  end

  subgraph Query["Query time"]
    OUT --> HOST["Static host or CDN"]
    HOST --> BR["runtime-browser<br/>main thread or Worker"]
    OUT -.-> SRV["runtime-server<br/>Node + Fastify<br/>post-v0.1"]
    BR --> UI["UI<br/>React or vanilla"]
    SRV -. HTTP JSON .-> BR
  end
```

### 1.1 Invariants

These are the properties the design exists to protect. Every package and every review is checked against them.

| ID | Invariant |
| --- | --- |
| **I1** | `@yoursearch/core` has no dependency on any UI framework, Node built-in, DOM API, or network API. It runs unchanged in browsers, Workers, and Node. |
| **I2** | Everything that affects relevance (analyzer, field weights, ranking signals, query defaults and caps) is fixed at build time and written into the manifest. Runtimes read it from the manifest and cannot silently diverge. |
| **I3** | Given identical source bytes, effective configuration, dependency lockfile, Node.js version, and YourSearch version, the generated artifacts are byte-identical on every supported operating system (Linux, macOS, Windows). See section 6.3. |
| **I4** | The same query on the same index produces the same ranked IDs in every runtime. Scores are compared after rounding (see section 9.1). |
| **I5** | Static search never needs a backend. Server and hybrid modes are opt-in and are delivered only after the static product has been validated. |
| **I6** | No content is ever rendered as HTML. Every text field that leaves the core is plain text plus highlight ranges. |
| **I7** | No database, no paid service, no mandatory external API, no LLM or vector dependency. |

---

## 2. Repository Structure

### 2.1 Refined Layout

```text
yoursearch/
|- packages/
|  |- core/               @yoursearch/core            isomorphic search core
|  |- config/             @yoursearch/config          config schema, defineConfig, loader
|  |- indexing/           @yoursearch/indexing        build pipeline and artifact writer
|  |- adapters/           @yoursearch/adapters        markdown, mdx, json (v0.1); url (post-v0.1)
|  |- adapter-pdf/        @yoursearch/adapter-pdf     pdf adapter, isolated heavy dependency (post-v0.1)
|  |- runtime-browser/    @yoursearch/runtime-browser client, loader, Worker, main-thread fallback
|  |- runtime-server/     @yoursearch/runtime-server  search service and Fastify server (post-v0.1)
|  |- ui/                 @yoursearch/ui              framework-free controller and React components
|  `- cli/                yoursearch                  CLI binary: init, build, validate, query, inspect
|- examples/
|  |- m1-playground/      terminal prompt for manually testing core (M1, dev aid, public API only)
|  |- basic/              vanilla HTML/TS, no framework (proves I1 and I5)
|  |- documentation/      React docs site indexing this repo's docs/ (dogfooding)
|  `- developer-portfolio/ mixed sources: md, json, pdf, urls (post-v0.1)
|- benchmarks/            corpora generators, benchmark harness, results schema
|- docs/                  these documents, then user documentation
|- scripts/               repo maintenance scripts (runtime and ui builds with size checks, dependency
|                         boundaries, determinism reports, the licence and packed-package
|                         checks of M5 S2, the release and provenance checks of M5 S3)
|- fixtures/              shared test corpora (self-authored or CC0)
|- pnpm-workspace.yaml
|- tsconfig.base.json
`- package.json
```

### 2.2 Changes from the Proposed Structure

| Proposed | Decision | Reason |
| --- | --- | --- |
| `apps/demo` | **Dropped for now.** `examples/documentation` is the demo. | A demo app next to three examples would duplicate one of them. The documentation example dogfoods the repo's own docs. `apps/` can come back if a hosted demo needs things the examples shouldn't carry. |
| `packages/adapters` (one package) | **Split** into `adapters` and `adapter-pdf`. | `pdfjs-dist` is large and only PDF users need it. Markdown, MDX, JSON, and URL share the unified ecosystem and fit together. |
| *(none)* | **Added** `packages/cli` (npm name `yoursearch`). | The CLI wires config, indexing, adapters, and server together. Putting it in `indexing` would make the programmatic build API depend on CLI concerns. |
| `packages/config` | **Kept.** | The CLI, indexing, and server all need the config schema. Without a separate package, `runtime-server` would depend on the CLI. |
| `examples/*` | **Kept, created in stages.** | Each example is created in the milestone that delivers the features it shows, so there are no empty example folders. |
| *(none)* | **Added** `benchmarks/` and `fixtures/`. | The benchmark strategy and parity tests need shared, versioned corpora. |

### 2.3 Package Creation Policy

A package is created only in the milestone that puts real code in it (see [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md)). No empty packages and no stub exports. A package is split only when a second real consumer or a heavy dependency calls for it. For example, `ui` gets split into `ui-core` and `ui-react` only when a second framework binding exists.

Deferred features (PDF, URL ingestion, server, hybrid execution, partitions) get **no** packages, exports, options, types, or stubs before their milestone. The v0.1 code must leave room for them by keeping the seams described here (`ContentAdapter`, `SearchClient`, the `partitions` array in the manifest), not by shipping placeholder APIs.

---

## 3. Package Responsibilities, Dependencies, and APIs

### 3.1 Dependency Graph

```mermaid
flowchart TD
  core["@yoursearch/core<br/>deps: minisearch"]
  config["@yoursearch/config<br/>deps: zod"]
  adapters["@yoursearch/adapters<br/>deps: unified ecosystem, yaml, zod"]
  pdf["@yoursearch/adapter-pdf<br/>deps: pdfjs-dist, zod"]
  indexing["@yoursearch/indexing"]
  rb["@yoursearch/runtime-browser"]
  rs["@yoursearch/runtime-server<br/>deps: fastify"]
  ui["@yoursearch/ui<br/>peer: react"]
  cli["yoursearch CLI"]

  config --> core
  adapters --> core
  pdf --> core
  indexing --> core
  indexing --> config
  rb --> core
  rs --> core
  rs --> config
  ui --> rb
  cli --> config
  cli --> indexing
  cli --> adapters
  cli --> rs
  cli -. optional dynamic import .-> pdf
```

Arrows point from a dependent package to its dependency. This is the target graph. In v0.1 `adapter-pdf` and `runtime-server` don't exist yet, `adapters` contains no `url` adapter, and `cli` doesn't depend on `runtime-server`.

**Dependency rules (enforced in CI by a dependency check in `scripts/`):**

1. `core` depends only on `minisearch`. It has no `node:*` imports, no DOM globals (`window`, `document`), and no `fetch`.
2. `runtime-browser` has no `node:*` imports.
3. `indexing` never imports `adapters`. Adapters are injected, which keeps the graph acyclic and the plugin model honest: built-in adapters are just plugins.
4. No cycles. No package imports another package's internals. Only paths listed in `package.json#exports` are importable.
5. Only `ui` may depend on React, and only as a `peerDependency`. *Approved for M4 (TD-29, M4-D17):* the rule applies to published packages. Private examples may depend on React as applications (`examples/documentation`). `scripts/check-deps.ts` rule 2 enforces this since step S8: React outside `ui` is accepted only in a private package under `examples/`.

### 3.2 `@yoursearch/core`

**Responsibility:** the shared language of the system and the single implementation of search semantics.

| Area | Contents |
| --- | --- |
| Contracts (types) | `SearchDocument`, `StoredDocument`, `DocumentDraft`, `ContentAdapter`, `AdapterContext`, `SearchRequest`, `SearchResponse`, `SearchResult`, `Snippet`, `SuggestRequest`, `SuggestResponse`, `IndexManifest`, `YourSearchError` codes. |
| Analysis | Unicode normalization, code-aware tokenization, offsets for snippets, analyzer fingerprint. |
| Engine abstraction | The `SearchEngine` interface, plus the MiniSearch implementation as the only one in v0.1. |
| Index building | Turns sorted `SearchDocument[]` into a serialized index plus document-store chunks. Does no I/O. |
| Index opening | Turns loaded artifacts into a `SearchIndex` that can be queried. |
| Query pipeline | Request normalization and caps, ranking signals, filters, facets, stable sort, pagination, hydration, snippets, highlighting. |
| Manifest | Type and a hand-written structural validator. No Zod, so browser bundles stay small. |

**Public API sketch:**

```ts
// Analysis
export function createAnalyzer(options: AnalyzerOptions): Analyzer;

// Build side (pure, no I/O)
export function buildIndex(
  documents: readonly SearchDocument[],      // already normalized and sorted by id
  settings: IndexSettings                    // fields, analyzer, ranking, filters, store, partitions
): BuiltIndex;                               // { manifestDraft, partitions: BuiltPartition[] }

// Query side
export function openIndex(input: {
  manifest: IndexManifest;
  partitions: ReadonlyMap<PartitionId, SerializedPartition>;  // opaque: parsed index files
  docStore: DocStoreReader;                                   // async chunk loader supplied by the runtime
}): SearchIndex;

/** Opaque, branded type. Its structure is not part of the public API. */
export type SerializedPartition = { readonly __brand: 'SerializedPartition' };

export interface SearchIndex {
  readonly manifest: IndexManifest;
  search(request: SearchRequest, options?: { signal?: AbortSignal }): Promise<SearchResponse>;
  suggest(request: SuggestRequest): Promise<SuggestResponse>;
}

export interface DocStoreReader {
  getChunk(partition: PartitionId, chunk: number): Promise<readonly StoredDocument[]>;
}

export function parseManifest(input: unknown): IndexManifest;  // throws YourSearchError(INDEX_FORMAT_UNSUPPORTED)
```

**Internal modules (not exported):** `analysis/tokenize`, `analysis/normalize`, `engine/minisearch/*`, `query/normalize`, `query/rank`, `query/facets`, `query/headings`, `snippet/*`, `serialize/*`. `package.json#exports` exposes only `.` and `./package.json`.

**Completion dictionary (M1 decision, TD-25).** The partition file also carries a build-time completion dictionary (`data.completions`, own version 1). It is built from the analyzer's index terms independently of the engine, and holds each term's document frequency and field-weighted document frequency, sorted by code point. Suggestions take their candidates from it. It is part of the opaque partition format, now version 2.

**Index serialization is opaque.** A `*.index.*.json` file contains MiniSearch's serialization plus YourSearch's internal stored fields. It is **not** a public or stable API. Only `buildIndex` produces it and only `openIndex` consumes it. Compatibility is governed by `formatVersion` and `engine.serializationVersion` (section 6.4), and no MiniSearch type appears in any exported signature. The public, documented formats are the manifest (section 6.2), document-store chunks (`StoredDocument[]`), and the request and response contracts (section 7.1).

**`SearchEngine` interface:** this is internal for v0.1. It is exported only once a second engine exists, so the abstraction isn't frozen too early.

```ts
interface SearchEngine {
  readonly id: string;                      // 'minisearch'
  readonly formatVersion: number;           // engine serialization version
  build(docs: readonly IndexableRecord[]): void;
  serialize(): unknown;                      // JSON-safe
  query(terms: AnalyzedQuery, opts: EngineQueryOptions): EngineHit[];  // unsorted, unfiltered
  suggest(prefix: AnalyzedQuery, opts: EngineSuggestOptions): EngineSuggestion[];
}
```

#### 3.2.1 Implemented API (M1) and Differences from the Sketch

`packages/core/src/index.ts` is the source of truth. The M1 public API:

| Export | Kind | Notes |
| --- | --- | --- |
| `buildIndex(documents, settings?)` | function | Returns `BuiltIndex { manifest: ManifestDraft; partitions: BuiltPartition[] }`. Each partition carries the **text** of its index file and of each document-store chunk. Sorts input by `id` itself (code point) and rejects duplicates. |
| `assembleManifest(draft, generator, files)` | function | **Added.** Combines the draft with generator info and hashed `FileRef`s. Core has no SHA-256 (no Node or DOM crypto, invariant I1), so the build pipeline hashes, then computes `buildId = sha256(serializeManifest(result))`. |
| `serializeManifest(manifest)` | function | **Added.** Canonical JSON text, used both to compute `buildId` and to write `manifest.json`. |
| `parseManifest(input)` | function | As designed. Settings sections must be in complete, canonical form. |
| `parseSerializedPartition(text)` | function | **Added.** Parses an index file into the opaque `SerializedPartition`. |
| `openIndex({ manifest, partitions, docStore })` | function | As designed. Rejects manifests with more than one partition in v0.1. |
| `SearchIndex.search(request, { signal?, explain? })` | method | `explain: true` attaches `ResultExplanation` (engine score, multipliers, field matches, heading candidates) for `query --explain` in M2. |
| `SearchIndex.suggest(request, { signal? })` | method | Completes the **last** query term using the build-time completion dictionary (TD-25). Single-term suggestions without filters are ranked by field-weighted document frequency. With earlier terms or filters, the dictionary candidates are ranked by the relevance of matching documents. Only between equal scores, the completion needing fewer additional characters comes first, followed by the previous deterministic order. Suggestions are normalized (lowercased, folded) query text. |
| `createAnalyzer(options?)` | function | Returns the public `Analyzer` (index terms, query terms, tokens with offsets). |
| `YourSearchError`, `ErrorCode` | class, type | Codes used in M1: `QUERY_INVALID`, `INVALID_SETTINGS`, `INVALID_DOCUMENTS`, `CHUNK_TOO_LARGE`, `INDEX_FORMAT_UNSUPPORTED`, `ANALYZER_MISMATCH`, `DOCSTORE_INVALID`, `ABORTED`. The network loading codes are added with the browser runtime (M3). *As implemented (M3):* they are defined by `@yoursearch/runtime-browser` (`SearchClientError`, `ClientErrorCode`); core's `ErrorCode` is unchanged (TD-28 M3-D2). M3 also added the subpath `@yoursearch/core/errors` (same `YourSearchError` class as the root). |
| Contract types | types | `SearchDocument`, `StoredDocument`, `IndexManifest`, `ManifestDraft`, `FileRef`, request and response types, settings types. |

Other implementation notes:

- `SearchEngine` was implemented as a smaller internal interface than sketched: an engine **builder** (`addAll`, `toJSON`) and a loaded **searcher** (`query` returning the complete match set). Suggestions are computed in `core` from `query` results, so the engine needs no `suggest` method.
- `ContentAdapter`, `AdapterContext`, and `DocumentDraft` (CONTENT_MODEL section 5) are **not** in M1. They would be type-only placeholders until adapters exist, so they move to M2.
- *M2 addition (approved, TD-26):* the adapter contract is exported from core as **types only**: `ContentAdapter`, `AdapterContext`, `DocumentDraft`, `SafeFileSystem`, `DiagnosticLogger`, `AdapterDiagnostic`, `IngestionLimits`, `AdapterCapability` (`'filesystem'` only in v0.1), and `SkipReason`. Core's runtime exports, algorithms, and manifest format are unchanged; `packages/core/test/adapter-contract.test.ts` asserts this and compiles a third-party adapter against the types.
- Out-of-range `limit`, `offset`, filter fields, or filter value counts raise `QUERY_INVALID` rather than being clamped.
- *M1 review:* `SearchIndex` keeps a single-entry cache of the last engine result, keyed by the exact engine query. A type-ahead keystroke runs `search(q)` then `suggest(q)`, and paging or toggling filters repeats the same engine query. The engine is pure, so reuse is output-identical, which a test asserts. Measurements are in TD-25. Over-long query text and excess terms are truncated and reported with `truncated: true`.

### 3.3 `@yoursearch/config`

**Responsibility:** the schema of `yoursearch.config.*`, the `defineConfig` helper, config loading, and resolution of defaults and limits.

```ts
export function defineConfig(config: UserConfig): UserConfig;             // identity, for typing
export async function loadConfig(options: { cwd: string; file?: string }): Promise<ResolvedConfig>;
export function resolveConfig(raw: unknown, ctx: { projectRoot: string }): ResolvedConfig; // Zod validation
export const configJsonSchema: object;  // generated with z.toJSONSchema, published for editor autocomplete
```

- Supported files: `yoursearch.config.json` (data only, the default), and `yoursearch.config.ts`, `.mts`, `.mjs`, `.js` (code, trusted, **explicit opt-in only** since M2). See [SECURITY_AND_PERFORMANCE.md section 2.9](./SECURITY_AND_PERFORMANCE.md#29-untrusted-configuration).
- Adapter `options` are left as opaque `unknown` here and are validated by each adapter's own `parseOptions`. That keeps `config` independent of `adapters`.

**As implemented (M2):**

```ts
export function defineConfig(config: UserConfig): UserConfig;
export async function loadConfig(options: {
  cwd: string; file?: string;
  allowCodeConfig?: boolean;            // CLI --allow-code-config; never implied by a file's presence
  allowUnsafeLimits?: boolean;          // CLI --allow-unsafe-limits
  allowHttp?: boolean;                  // CLI --allow-http (confirms site.allowHttp under --strict)
  beforeExecute?: (file: string) => void; // called before a code config runs (the CLI prints a warning)
}): Promise<LoadedConfig>;             // ResolvedConfig & { configFile: { path, kind: 'json' | 'code' } }
export function resolveConfig(raw: unknown, ctx: { projectRoot: string; allowUnsafeLimits?: boolean; allowHttp?: boolean }): ResolvedConfig;
export const configJsonSchema: Record<string, unknown>;  // also packages/config/schema/yoursearch.config.schema.json and its copy in packages/cli/schema/
export class ConfigError extends Error { code; issues: { path; message }[] }
```

- Discovery: exactly one of `yoursearch.config.json` or a code config in `cwd`, or `--config <file>`. Several files are `CONFIG_AMBIGUOUS`. A code file without the opt-in is `CONFIG_CODE_NOT_ALLOWED` and is not executed. A broken JSON file never falls back to a code file.
- `ResolvedConfig` holds the absolute `projectRoot` (never written to artifacts), a project-relative `outDir`, resolved `sources`, `index` (the `IndexSettings` for core), `site`, `includeDrafts`, `onInvalid`, `dedupe`, `limits`, `budgets`, custom `adapters`, and non-fatal `warnings`.
- Zod validates shape and types. Numeric ranges of index settings are left to core's own resolver, so the two never disagree. The JSON Schema file is generated (`pnpm config-schema`), and a test fails if it drifts. The same file ships in the CLI package (`yoursearch/schema.json`), where `yoursearch init` points `$schema` (M5 S2, TD-31 B-17); a test keeps the copy identical.

### 3.4 `@yoursearch/indexing`

**Responsibility:** the programmatic build pipeline. It runs injected adapters, applies the document lifecycle from [CONTENT_MODEL.md section 4](./CONTENT_MODEL.md#4-document-lifecycle), calls `core.buildIndex`, and publishes artifacts with the manifest-commit protocol (section 6.6).

```ts
export async function build(options: {
  config: ResolvedConfig;
  adapters: AdapterRegistry;                 // name -> ContentAdapter, supplied by the caller
  signal?: AbortSignal;
  logger?: Logger;
  offline?: boolean;                         // URL adapter must use its cache only
}): Promise<BuildResult>;                    // { buildId, outDir, manifest, report }

export function createAdapterRegistry(adapters: readonly ContentAdapter[]): AdapterRegistry;
```

Internal modules: `pipeline/normalize`, `pipeline/validate` (Zod `SearchDocument` schema), `pipeline/limits`, `pipeline/dedupe`, `io/safe-fs` (root-confined file access), `io/publish` (section 6.6), `report/*`. It also provides the guarded `SafeFileSystem` implementation passed to adapters through `AdapterContext`. `SafeFetcher` is added with the URL adapter in a later milestone.

The **build report** (`.yoursearch/build-report.json`) is written **outside** `outDir` and is never published. It has three sections:

| Section | Contents |
| --- | --- |
| `diagnostics` | Errors, warnings, and info, each with source location |
| `identity` | `buildId`, `inputFingerprint`, and the input factors behind it (section 6.3) |
| `publication` | The **publication report**: exactly what the public artifacts expose (below) |

**Publication report.** It shows what anyone who can reach the site can download ([SECURITY_AND_PERFORMANCE.md section 2.10](./SECURITY_AND_PERFORMANCE.md#210-content-exposure)):

- **Included documents:** for each one, `id`, `url`, `source`, `type`, the published stored fields with their byte sizes, the metadata keys published, and the indexed fields. Indexed fields are recoverable as terms from the inverted index even when they aren't stored.
- **Truncation:** for each document, original and published character counts for `content` (indexed and stored), `description`, and `headings`, with a `truncated` flag.
- **Totals:** published bytes per field across all documents, total stored bytes in the document store, inverted-index bytes, and total artifact bytes (uncompressed, gzip, brotli).
- **Size budgets:** each budget with its limit, the measured value, and its status. That is uncompressed index bytes against `budgets.maxIndexRawBytes`, compressed (gzip) index bytes against `budgets.maxIndexTransferBytes`, and the largest document-store chunk against `maxChunkBytes` ([SECURITY_AND_PERFORMANCE.md section 3.4](./SECURITY_AND_PERFORMANCE.md#34-browser-loading-and-memory)). Uncompressed and compressed sizes are always reported separately.
- **Excluded documents:** each with location and a reason code: `DRAFT`, `INVALID`, `DUPLICATE_ID`, `DUPLICATE_URL`, `NOT_TEXT`, `FILE_TOO_LARGE`, `LIMIT_EXCEEDED`, plus adapter-specific codes added with their adapters (for example `PDF_NO_TEXT`, `ROBOTS_DISALLOWED`).

`yoursearch build` prints a summary of it. `yoursearch inspect --publication` renders the full report as a table, Markdown, or JSON, so it can be reviewed in CI.

**As implemented (M2):**

```ts
export async function build(options: { config: ResolvedConfig; adapters: AdapterRegistry; signal?: AbortSignal; strict?: boolean }): Promise<BuildResult>;
export async function validate(options: same): Promise<BuildResult>;   // whole pipeline in memory, writes nothing
export function createAdapterRegistry(adapters: readonly ContentAdapter[]): AdapterRegistry;
export async function openIndexFromDirectory(dir: string): Promise<LoadedIndex>; // verified Node loader for query/inspect
export async function inspectArtifacts(dir: string): Promise<IndexInspection>;
export async function readBuildReport(projectRoot: string): Promise<BuildReport | undefined>;
// BuildResult: { ok, status: 'published' | 'unchanged' | 'failed' | 'validated', buildId?, manifest?, report, reportFile?, files? }
```

- `build` never throws for build problems. They are diagnostics with `ok: false`, and the previous output is untouched. `--strict` turns warnings into errors *before* anything is published.
- Order: lock -> collect (adapters run concurrently, results combined in config order) -> lifecycle -> `core.buildIndex` -> hash and name files -> `assembleManifest` -> `buildId` -> budgets and publication report -> stage -> **self-check on the staged generation** -> move-in -> manifest commit -> GC -> build report -> unlock.
- The build report also has a `status` and is written for failed builds, so `inspect --publication` can show what a failed build would have published.

**Atomic publication (as implemented):** as designed in section 6.6, with two refinements (TD-26):
- An identical rebuild rewrites neither the artifacts nor `manifest.json` (status `unchanged`).
- An unreadable previous manifest (held open on Windows) still lets the commit retry, and that build's GC keeps every existing artifact.

The section 6.6 scenario table is covered by `packages/indexing/test/publish.test.ts`, which injects faults through internal hooks that are not exported.

### 3.5 `@yoursearch/adapters` and `@yoursearch/adapter-pdf`

**Responsibility:** turn a configured source into a stream of `DocumentDraft`s. The full contract and per-adapter behaviour are in [CONTENT_MODEL.md sections 5-6](./CONTENT_MODEL.md#5-contentadapter-interface).

```ts
// @yoursearch/adapters (v0.1)
export const markdownAdapter: ContentAdapter<MarkdownOptions>;
export const mdxAdapter: ContentAdapter<MdxOptions>;
export const jsonAdapter: ContentAdapter<JsonOptions>;
export const builtinAdapters: readonly ContentAdapter[];

// Added in later milestones (not present in v0.1):
// @yoursearch/adapters      urlAdapter: ContentAdapter<UrlOptions>   (M7)
// @yoursearch/adapter-pdf   pdfAdapter: ContentAdapter<PdfOptions>   (M6)
```

Subpath exports (`@yoursearch/adapters/markdown`, `/json`, ...) allow importing a single adapter. Shared internals (`mdast-to-text`, `hast-to-text`, `headings`, `url-mapping`) are not exported.

*As implemented (M2):* exactly the three v0.1 adapters plus `builtinAdapters` and `VERSION`, with subpaths `/markdown`, `/mdx`, and `/json`. The walkers are iterative and bounded by `limits.astDepth`. The deviations from CONTENT_MODEL section 4.1, section 4.6, and section 6.1 (JSON ids, anchor order, inline code) are listed in TECHNICAL_DECISIONS TD-26.

### 3.6 `@yoursearch/runtime-browser`

**Responsibility (v0.1):** load static artifacts over HTTP, enforce loading limits, verify integrity, and run queries in a Worker with automatic main-thread fallback. It exposes one `SearchClient` interface. That interface is the seam where server and hybrid execution plug in later (section 5.3), without changing callers.

```ts
export function createSearchClient(options: SearchClientOptions): SearchClient;

export interface SearchClientOptions {
  manifestUrl: string | URL;
  worker?: boolean | (() => Worker);                   // default: true when Worker is available
  preload?: 'eager' | 'idle' | 'intent' | 'none';      // default 'intent'
  integrity?: 'verify' | 'skip';                       // default 'verify'
  maxIndexRawBytes?: number;                           // default 25 MiB uncompressed (SECURITY_AND_PERFORMANCE section 3.4)
  maxIndexTransferBytes?: number;                      // default 5 MiB compressed (gzip estimate)
  docStoreCacheBytes?: number;                         // default 8 MiB raw (SECURITY_AND_PERFORMANCE section 3.4)
  fetch?: typeof fetch;
}

export interface SearchClient {
  search(request: SearchRequest, options?: { signal?: AbortSignal }): Promise<SearchResponse>;
  suggest(request: SuggestRequest, options?: { signal?: AbortSignal }): Promise<SuggestResponse>;
  /** Starts loading. Called again in the 'error' state, it is the retry action. */
  preload(): Promise<void>;
  readonly state: ClientState;
  subscribe(listener: (state: ClientState) => void): () => void;
  destroy(): void;
}

export type ClientState =
  | { status: 'idle' }
  | { status: 'loading'; loadedBytes: number; totalBytes: number }
  | { status: 'ready'; execution: 'worker' | 'main-thread'; integrity: 'verified' | 'skipped' | 'unavailable' }
  | { status: 'error'; error: { code: ErrorCode; message: string; retryable: boolean } };
```

**Changes from the first Task 0 draft (explicit):** the `mode`, `server`, and `hybrid` options are removed until hybrid execution is built (M9). The `degraded` state is replaced by `ready` with `execution: 'main-thread'`. `ClientState` is now a discriminated union with loading progress and a `retryable` flag.

**Loading, error, and retry behaviour (v0.1):**

| Error code | Typical cause | `retryable` | Client behaviour |
| --- | --- | --- | --- |
| `INDEX_FETCH_FAILED` | Network error, 404 during a deploy | yes | Enters `error`. Searches reject with this error until `preload()` is called again. |
| `INDEX_INTEGRITY_FAILED` | Hash mismatch (corruption, mixed deploy) | yes | As above. A retry re-fetches the manifest with `cache: 'no-cache'`. |
| `INDEX_TOO_LARGE` | Manifest declares, or the download exceeds, `maxIndexRawBytes`; or the declared compressed estimate exceeds `maxIndexTransferBytes` | no | Enters `error` before or during the download. |
| `INDEX_FORMAT_UNSUPPORTED` / `ANALYZER_MISMATCH` | Runtime and artifacts come from incompatible versions | no | Enters `error`. The message names both versions. |
| Worker start-up or `init` failure | CSP `worker-src`, no Worker support | - | Not an error. Loads on the main thread and reports `execution: 'main-thread'`. |

There are no automatic retry loops, backoff timers, or circuit breakers in v0.1. A retry always starts from a fresh manifest fetch, because most failures mid-deploy are fixed by the new manifest.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading: preload, intent, or first search
  loading --> ready: artifacts within limits and verified
  loading --> error: fetch, size, integrity, or format failure
  error --> loading: preload again if retryable
  ready --> ready: search and suggest
```

The Worker entry is `@yoursearch/runtime-browser/worker`. Bundlers resolve it with `new Worker(new URL('@yoursearch/runtime-browser/worker', import.meta.url), { type: 'module' })`. A prebuilt, self-contained Worker file is also shipped for setups without a bundler (`examples/basic`).

**As implemented (M3, TD-28):** the sketch above differs from the implementation in these points. The [M3 implementation report](./reviews/M3_IMPLEMENTATION_REPORT.md) section 2 lists the API.

- **Options (M3-D10):** `manifestUrl`, `worker` (`false` or a factory; the default is the bundled Worker), `preload` (`'none'` default, `'eager'`, `'idle'`), `maxIndexRawBytes` (also bounds each document-store chunk's declared size), `docStoreCacheBytes`. There is no `integrity` option (no `'skip'`, M3-D4), no `maxIndexTransferBytes` (M3-D1), no `fetch`, no `'intent'` (a UI calls `preload()` on focus), and no `worker: true`. `preload()` never rejects.
- **`ClientState`:** `loading.totalBytes` is `null` until the manifest is read. `ready.integrity` is `'verified' | 'unavailable'`, and `ready` has an optional `fallback` (`'unsupported' | 'blocked' | 'failed' | 'mismatch'`). `error.code` is `ErrorCode | ClientErrorCode` (M3-D2): core codes only for errors core raised, client codes otherwise.
- **Errors (M3-D2):** client-side failures are `SearchClientError` with `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED`, `INTERNAL_ERROR`, or `REQUEST_NOT_CLONEABLE`. Core-raised errors reach callers as their own `YourSearchError`. `INDEX_TOO_LARGE` comes only from declared sizes (and the 1 MiB manifest cap); a download longer than declared is `INDEX_INTEGRITY_FAILED`. A Worker failure before `ready` is a fallback, not an error (planning review section 7.4). A crash or protocol violation after `ready` is `WORKER_FAILED`, retryable.
- **States:** `ready -> error` exists. A chunk 404 or 410, a chunk size or SHA-256 mismatch, invalid UTF-8, or a malformed chunk invalidates the generation, and every outstanding request rejects with the same error (M3-D5, planning review section 7.5). `WORKER_FAILED` after `ready` does the same. `destroy()` freezes the state; later calls reject with `ABORTED`.
- **Caching (M3-D16):** the manifest is always fetched with `cache: 'no-cache'`, not only on retry. Artifacts that failed size, hash, or UTF-8 checks are refetched with `cache: 'reload'` on the next attempt.
- **Worker URL (M3-D9):** the client creates the bundled Worker from the relative `new URL('./worker.js', import.meta.url)`, not from a bare package specifier. `./worker` is exported for custom factories.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading: preload, eager or idle strategy, or first call
  loading --> ready: loaded and verified (Worker, or main thread after a fallback)
  loading --> error: fetch, size, integrity, or format failure
  ready --> error: generation lost, or Worker failed after ready
  error --> loading: preload() if retryable (new generation)
  idle --> destroyed: destroy()
  loading --> destroyed: destroy()
  ready --> destroyed: destroy()
  error --> destroyed: destroy()
```

(`destroyed` is not a `ClientState` value: the state stays frozen at its last value, and calls reject with `ABORTED`.)

### 3.7 `@yoursearch/runtime-server` (deferred to M8, post-v0.1)

**Responsibility:** optional Node.js execution of the same core over the same artifacts. The package doesn't exist before M8. The sketch below is a design target that v0.1 must not rule out, not a commitment to these exact signatures.

```ts
// No Fastify import on this path: it can be embedded in any Node framework.
export async function createSearchService(options: {
  indexDir: string;
  limits?: Partial<QueryLimits>;           // can only tighten the caps in the manifest
  watch?: boolean;                          // hot reload on manifest change
}): Promise<SearchService>;

export interface SearchService {
  search(request: SearchRequest): Promise<SearchResponse>;
  suggest(request: SuggestRequest): Promise<SuggestResponse>;
  health(): HealthStatus;                   // { status, buildId, documentCount }
  reload(): Promise<void>;                  // validate, then swap atomically; keeps the old index on failure
  close(): Promise<void>;
}

// @yoursearch/runtime-server/fastify
export async function createServer(options: ServerOptions): Promise<FastifyInstance>;
```

### 3.8 `@yoursearch/ui`

**Responsibility:** an accessible search experience.

- `@yoursearch/ui/controller`: a **framework-free** state machine. It owns query state, debouncing, cancellation, the active-option index, the selected filters, and ARIA ID generation. It depends only on the `SearchClient` interface.
- `@yoursearch/ui/react`: thin React bindings. `SearchProvider`, `useSearch`, `SearchBox`, `SearchDialog` (Ctrl/Cmd+K), `SearchResults`, `SearchFilters`, `Highlight`.
- `@yoursearch/ui/styles.css`: an optional default theme built on CSS custom properties inside `@layer yoursearch`. Components also run unstyled (headless) through `className` and render-prop overrides.

Rendering rule (I6): highlights are rendered by splitting text at highlight ranges into React text nodes and `<mark>` elements. `dangerouslySetInnerHTML` is banned by lint rule. Result `href`s are re-checked against an `http(s)`-or-relative allowlist before rendering.

**Approved for M4 (planning, 2026-12-12; TD-29):** the [M4 planning review](./reviews/M4_PLANNING_REVIEW.md) (revision 2) refines this sketch. In summary:

- The package exports `./controller`, `./react`, `./styles.css`, and `./base.css`, with no root export.
- The controller does not cancel engine work itself. It debounces, guards rendering with its own request records, and relies on the runtime's latest-wins.
- It receives its client through `connect(client)` and never creates or destroys one.
- It is shared by every component of one `SearchProvider`: one controller per client per search session.
- `useSearch` became `useSearchController`, `useSearchState`, and `useSearchClient`.
- The modal is a native `<dialog>`.
- Listbox options are non-interactive.
- The theme uses `@layer yoursearch.base` and `yoursearch.theme`.

**As implemented (M4; accepted 2026-12-23):** see the [M4 implementation report](./reviews/M4_IMPLEMENTATION_REPORT.md) and the package [README](../packages/ui/README.md).

- **Exports:** `./controller`, `./react`, `./styles.css`, `./base.css` (and `./package.json`); no root export.
  - `./controller`: `createSearchController`, `splitHighlights`, `safeHref`, `resultHref`, and their types. DOM-free and framework-free (lint and the built-package scan).
  - `./react`: `SearchProvider`, `useSearchClient`, `useSearchController`, `useSearchState`, `SearchBox`, `SearchResults` (with `renderResult`, which returns a result's `title` and `details`), `SearchFilters`, `SearchDialog`, `Highlight`, and their props types. It never imports `react-dom`.
- **Dependencies:** `@yoursearch/core` (types only), `@yoursearch/runtime-browser` as a peer (types only; the application creates the client), and `react` `^18.3 || ^19` as an optional peer. React 18.3 is tested in its own lane.
- **Controller:** `connect`, `activate`, `setQuery`, `submit`, filters, `loadMore` (up to offset 500), `retry`, the keyboard model (`handleKeyDown`), `select` with modifiers, ARIA attribute getters, and `dispose`. 120 ms debounce, one request per key, and results announced once stable for 500 ms (provisional; the manual validation that decides it is deferred, TD-30).
- **Rendering rule (I6):** unchanged. Highlights are text nodes and `<mark>` elements; no `dangerouslySetInnerHTML` in the package or the example, and none in the built output.
- **Results:** each result is a row: the option holds the title alone, so its accessible name is its visible text (WCAG 2.5.3), and the details beside it (heading, snippet) are its description. The listbox scrolls and is not a Tab stop; it is reached from the input through `aria-activedescendant`. Inline, the results stay open while focus moves between the input, Clear search, and the panel's buttons (Load more, Try again).
- **Dialog:** a native modal `<dialog>`. On close, focus returns to the opener unless the application has already moved it, so a single-page app can focus the page it navigates to.
- **Styles:** `@layer yoursearch.base` and `yoursearch.theme`, `--ys-*` tokens, `data-ys-theme` for a forced scheme. `base.css` does not rely on browser default margins, so CSS resets (Tailwind's included) do not move the dialog.
- **Sizes:** measured, not budgeted (M4-D20): `ui/react` 9,573 and the first load with the runtime 15,541 gzip bytes at acceptance. The M3 runtime bundles are unchanged.

### 3.9 `yoursearch` (CLI)

Arguments are parsed with Node's built-in `util.parseArgs`, so there is no CLI-framework dependency.

| Command | Purpose |
| --- | --- |
| `yoursearch init` | Writes a starter `yoursearch.config.ts` or `.json`, detecting common content folders. |
| `yoursearch build [--strict]` | Runs the pipeline, publishes artifacts (section 6.6), writes the build report, and prints the publication summary. |
| `yoursearch validate` | Validates config and content and reports diagnostics without writing artifacts. |
| `yoursearch query "<q>" [--explain] [--json]` | Runs a query against built artifacts. `--explain` prints per-field term matches, the chosen heading, and ranking factors. |
| `yoursearch inspect [--publication] [--format table\|md\|json]` | Prints index stats (documents by type and source, term count, file sizes raw/gzip/brotli, largest documents) or the full publication report. |

Added with later milestones: `build --offline` (URL cache, M7) and `serve` (M8).

Adapter resolution: built-ins come from `@yoursearch/adapters`. Custom adapters are adapter objects passed directly in a code config, which the CLI loads only with `--allow-code-config`. A custom adapter may not reuse a built-in name. From M6, `pdf` is loaded from `@yoursearch/adapter-pdf` by dynamic import, with an actionable error if it isn't installed.

*As implemented (M2):*
- All commands accept `-c, --config <file>` and `--allow-code-config`. `build` and `validate` also accept `--allow-unsafe-limits`, `--allow-http`, and `-v` (print info diagnostics). `query` accepts `--limit`, `--offset`, `--filter field=value` (repeatable), and `--index <dir>`. `inspect` accepts `--index <dir>`.
- `init` writes `yoursearch.config.json` by default. `--format ts` writes a TS starter whose header says that it runs as code and needs `--allow-code-config`.
- Exit codes: 0 success, 1 build or validation failure, 2 usage or configuration error.

---

## 4. Build Order

TypeScript project references (`tsc -b`) define the build graph. pnpm runs workspace scripts in topological order.

| Level | Packages |
| --- | --- |
| 0 | `core` |
| 1 | `config`, `adapters`, `runtime-browser` (+ `adapter-pdf` from M6) |
| 2 | `indexing`, `ui` (+ `runtime-server` from M8) |
| 3 | `cli` |
| 4 | `examples/*`, `benchmarks` |

Output is ESM only, targets ES2022, and ships `.d.ts` and declaration maps. Asset steps that `tsc` can't do (copying `styles.css`, bundling the standalone Worker file) are small scripts in `scripts/`.

---

## 5. Execution Modes: Static (v0.1), Server and Hybrid (Deferred)

### 5.1 Boundaries

| Concern | Static indexing | Browser search | Server search (M8) | Hybrid client (M9) |
| --- | --- | --- | --- | --- |
| Runs in | Node (CLI or CI) | Browser main thread or Worker | Node process | Browser |
| Reads | Sources and config | Artifacts over HTTP | Artifacts from local disk | Both, through a policy |
| Owns | Artifact production | Loading, limits, integrity, local execution, loading/error/retry state | HTTP API, rate limits, reload | Mode selection and fallback |
| Search semantics | Fixed into the manifest | `core` | `core` | Delegates; adds none of its own |
| Needs a backend | No | No | Is the backend | Optional |

The server is **not** a different search engine. It is another host for `core.openIndex` over the **same files**. Both runtimes read relevance settings from the manifest (I2), so their results can't drift unless they serve different `buildId`s.

### 5.2 Static Search Flow (Worker)

```mermaid
sequenceDiagram
  participant UI as UI controller
  participant C as SearchClient (main thread)
  participant W as Worker
  participant H as Static host

  UI->>C: input focus, preload intent
  C->>W: init(manifestUrl)
  W->>H: GET manifest.json (no-cache)
  H-->>W: manifest
  W->>W: parseManifest, check formatVersion, engine, analyzer
  W->>H: GET default.index.HASH.json (immutable)
  H-->>W: index JSON
  W->>W: verify sha256, openIndex
  W-->>C: ready
  UI->>C: search(q)
  C->>W: search(id=7, request)
  W->>W: core.search, hits ranked
  W->>H: GET docstore chunk(s) for top results
  H-->>W: chunk JSON, verified
  W-->>C: SearchResponse(id=7)
  C-->>UI: results with snippets and highlight ranges
```

Only the final page of hydrated results crosses `postMessage`, so payloads stay small whatever the index size. If the Worker can't start, the same sequence runs on the main thread (section 8.1). Loading, error, and retry states are defined in section 3.6.

*As implemented (M3):* the Worker first posts `hello`; the client sends `init` only to a compatible Worker. `ready` and every result carry the manifest `buildId`, which the client checks (protocol v1, section 8.1). The index is fetched with `cache: 'default'` (or `'reload'` after a failed check), not with a fixed `immutable` request mode; `immutable` describes how hosts should serve it (section 6.1).

### 5.3 Server and Hybrid Execution (Deferred Design Outline)

**Not part of v0.1.** Server execution is built in M8 and hybrid execution in M9, and neither starts until the static runtime has been validated (the M5 release gate). Circuit breakers, cooldowns, fallback policies, and stale-build reconciliation **aren't designed in detail or built** until then. They'll be specified in M9 using data from v0.1. This outline only records the constraints v0.1 must keep:

1. **One client interface.** Server and hybrid modes will be new `SearchClient` implementations or options. UI code written against `SearchClient` in v0.1 must work unchanged.
2. **One response contract.** The server returns the same `SearchResponse` as `core`. Fields that only make sense with more than one execution path (such as which path answered, or a build-mismatch flag) are added in M8 and M9, when they have a consumer.
3. **Same artifacts.** The server opens the files that `yoursearch build` publishes. There is no separate server index format.
4. **Identifiable builds.** Every response carries `buildId` (already in v0.1), so a future hybrid client can detect static and server artifacts from different builds.
5. **Candidate policies to evaluate in M9:** *static-first* (serve queries from the server while a large static index loads, or when static loading fails) and *server-first* (fall back to the static index when the server is unreachable). Numeric defaults will be chosen from measured data.

---

## 6. Index Artifacts

### 6.1 Output Layout

```text
<outDir>/                              default: public/yoursearch
|- manifest.json                       mutable entry point; short cache
|- default.index.3f9a1c2b7d4e5f60.json  serialized inverted index for partition "default"
|- default.docs.0000.9b1e44c0aa12d3f8.json  document-store chunk 0
|- default.docs.0001.c07d5e2f19ab8e41.json  document-store chunk 1
`- ...
.yoursearch/                           never deployed; add to .gitignore
|- build-report.json                   diagnostics, identity, publication report (section 3.4)
|- build.lock                          present only while a build is running (section 6.6)
|- staging/                            new artifacts before they move into outDir (section 6.6)
`- cache/                              URL adapter snapshots, from M7 (CONTENT_MODEL.md section 6.5)
```

- File names include the first 16 hex characters of the file's SHA-256, so every file except `manifest.json` is **immutable** and can be cached as `Cache-Control: public, max-age=31536000, immutable`.
- `manifest.json` should be served with `Cache-Control: no-cache` (revalidate). It is the only file whose contents change under a fixed name.
- A partially deployed build can't mix generations. An old manifest points only to old hashes and a new manifest points only to new hashes. A missing file gives a clear 404 (`INDEX_FETCH_FAILED`), never silently mismatched data.

### 6.2 Manifest Schema (formatVersion 1)

```ts
interface IndexManifest {
  format: 'yoursearch-index';
  formatVersion: 1;
  buildId: string;                           // sha256 of this manifest without buildId, see 6.3
  generator: {
    name: 'yoursearch';
    version: string;
    adapters: Array<{ name: string; version: string }>;  // every adapter that produced documents, sorted by name
  };
  engine: { id: 'minisearch'; version: string; serializationVersion: number };
  analyzer: { id: 'default'; version: number; options: AnalyzerOptions; fingerprint: string };
  fields: {
    searchable: Record<SearchableField, number>;   // weights, e.g. { title: 4, content: 1, ... }
    stored: StoredField[];
  };
  ranking: RankingSettings;                  // type boosts, recency, exact-title boost
  store: StoreSettings;                      // content mode ('excerpt' | 'full' | 'none'), excerpt length, metadata allowlist
  query: QueryDefaults & QueryLimits;        // prefix, fuzzy, combineWith, caps
  filters: FilterField[];                    // e.g. ['type', 'tags', 'source', 'metadata.category']
  partitions: PartitionDescriptor[];         // exactly one ("default") in v0.1
  stats: {
    documentCount: number;
    byType: Record<string, number>;
    referenceDate?: string;                  // for recency; latest document date, never wall-clock time
  };
}

interface PartitionDescriptor {
  id: string;                                // 'default'
  selector: { sources?: string[]; types?: string[]; language?: string };  // empty means everything
  documentCount: number;
  index: FileRef;
  docStore: { chunkTargetBytes: number; chunks: FileRef[] };  // chunk boundaries by size, in id order
}

interface FileRef { path: string; bytes: number; sha256: string }
```

The partition list exists in v0.1 so that adding partitions later is a feature, not a format break.

Each document's chunk number is kept as an internal stored field in the inverted index, next to its filter values. Hydration therefore knows which chunk to fetch without a separate lookup file. Chunks are cut, in `id` order, whenever the next document would push a chunk past `chunkTargetBytes` (default 256 KiB uncompressed), so chunk boundaries are deterministic.

### 6.3 Reproducibility Contract and Build Identity

**Guarantee.** Given identical

1. source bytes,
2. effective configuration (the fully resolved config after defaults, including adapter options),
3. dependency lockfile,
4. Node.js version, and
5. YourSearch version,

`yoursearch build` produces **byte-identical artifacts**, meaning every file in `outDir` including `manifest.json`, on Linux, macOS, and Windows. Outside those conditions the output may differ. When it does, `buildId` differs too, because `buildId` is derived from the output.

The Node.js version is part of the contract because `String.prototype.normalize` and the Unicode property tables in regexes depend on the Unicode version bundled with Node's ICU. Line endings are *not* part of it: CRLF is normalized, so a Windows checkout with `core.autocrlf` produces the same artifacts as an LF checkout.

**How it is achieved:**

1. **Discovery:** paths are made POSIX-relative, NFC-normalized (macOS can return NFD names), and sorted by code point, never with `localeCompare`. Two paths that differ only by case are a build error, because they can't coexist on default Windows and macOS file systems.
2. **Adapter concurrency:** adapters may run concurrently. Their outputs are collected and **sorted by document `id`**, and diagnostics are sorted by `(sourceId, location, code)`.
3. **Text normalization:** as in [CONTENT_MODEL.md section 4.3](./CONTENT_MODEL.md#43-text-normalization) (LF, NFC, control characters stripped). Dates are converted to UTC.
4. **Paths in output:** POSIX and relative only. Absolute paths, drive letters, backslashes, user names, and host names never appear in artifacts.
5. **Serialization:** JSON owned by YourSearch (manifest, document-store chunks) goes through one **canonical writer**. It uses a fixed key order, no insignificant whitespace, UTF-8 without BOM, ECMAScript's shortest round-trip number formatting, `-0` written as `0`, and rejects `NaN`, `Infinity`, and `undefined`. Engine output is written in the engine's own order, which is deterministic because input is sorted by `id`. Determinism tests verify it.
6. **No ambient inputs:** no timestamps, random values, locale, or time zone. `stats.referenceDate` comes from document dates. `SOURCE_DATE_EPOCH` is honoured if a timestamp is ever needed.

**Build identity.** There are two identifiers with different jobs:

| Identifier | Definition | Published | Purpose |
| --- | --- | --- | --- |
| `buildId` | SHA-256 of the canonical manifest **with the `buildId` field omitted**. The manifest contains the SHA-256 of every other artifact, the generator and adapter versions, engine and serialization versions, analyzer fingerprint, and all relevance, query, filter, store, partition, and chunk settings. | Yes, in the manifest and in every `SearchResponse` | Identifies the *output* exactly. Any changed byte gives a new `buildId`; identical artifacts give the same `buildId`. |
| `inputFingerprint` | SHA-256 of canonical JSON of: YourSearch version, Node.js version, `process.versions.unicode`, lockfile hash (`pnpm-lock.yaml`, `package-lock.json`, or `yarn.lock` at the project root, otherwise `none`), the effective-config hash (the resolved config minus the keys documented as not affecting output, such as log level), each adapter's name, version, and options hash, and the sorted source list with each source's SHA-256 | No, build report only | Explains *why* two builds differ and enables future incremental builds. |

**Contract test:** the same `inputFingerprint` must give the same `buildId` on every OS. Any violation is a determinism bug and fails CI.

**Cross-platform determinism tests** run on Linux, macOS, and Windows. A final CI job collects `buildId` and per-file hashes from each OS and asserts they're equal. *Temporarily (TECHNICAL_DECISIONS TD-27):* that full matrix and the comparison job run on demand and are required before milestone acceptance and release candidates. Ordinary pull requests run Linux and Windows only.

| Area | Test |
| --- | --- |
| File ordering | Fixture tree with mixed case, digits, Unicode names, nested directories, and `index` files. Asserts discovery and document order. Case-colliding names produce the expected error. |
| Unicode normalization | NFC and NFD file names and content, combining marks, full-width characters, emoji, and RTL text all produce identical artifacts. |
| JSON serialization | Canonical-writer unit tests (key order, numbers, `-0`, escaping, non-BMP characters) plus golden artifact bytes. |
| Path normalization | Backslash inputs, `./` and confined `..` in globs, symlinks. No drive letters or absolute paths in any artifact or in `source.location`. |
| Adapter output ordering | Adapters with randomized async delays and concurrency produce identical output over 20 repeated builds. |
| Line endings and environment | CRLF and LF copies of the fixtures, and different `TZ`, `LANG`, and `LC_ALL` values, produce identical artifacts. |
| Build identity | Identical inputs give identical `buildId` on every OS. Changing any output-affecting setting changes `buildId`. Changing a non-output setting (log level) leaves it unchanged. Same `inputFingerprint` implies same `buildId`. |

*Change from the first Task 0 draft:* `buildId` was a hash of selected inputs. It is now derived from the output, so it accounts for every setting and adapter version that affects published bytes by construction. Input attribution moves to `inputFingerprint` (TECHNICAL_DECISIONS TD-21).

### 6.4 Versioning

| Version | Bumped when | Runtime behaviour on mismatch |
| --- | --- | --- |
| `formatVersion` | The container layout or manifest semantics change incompatibly | Refuse: `INDEX_FORMAT_UNSUPPORTED` |
| `engine.serializationVersion` | MiniSearch's JSON format changes | Refuse: `INDEX_FORMAT_UNSUPPORTED` |
| `analyzer.version` / `fingerprint` | Tokenization or normalization changes | Refuse: `ANALYZER_MISMATCH` (query tokens would not match index tokens) |
| `generator.version` | Every release | Informational only |

A runtime declares the `formatVersion` range it supports. Format changes are documented as breaking and require a rebuild.

### 6.5 Loading and Consumption

- **Browser:** fetch the manifest -> validate it -> check the declared uncompressed size against `maxIndexRawBytes` **before** downloading -> stream the index file, aborting if it exceeds its declared size or the limit -> verify SHA-256 (`crypto.subtle`, where available) -> parse -> `openIndex`. Document-store chunks are fetched lazily for the documents on the current result page. *As implemented (M3):* the manifest carries no compressed estimate, so there is no client-side `maxIndexTransferBytes`; the compressed budget stays a build-time gate (TD-28 M3-D1). The download is cut at the declared size, so a longer body is `INDEX_INTEGRITY_FAILED`, never `INDEX_TOO_LARGE`.
- **CLI `query` / `inspect`:** a Node file loader in `indexing` reads the same files and verifies them.
- **Server (M8):** will read the same files from disk with the same verification.

**Whole-index loading versus lazy hydration (v0.1):**

| | Inverted index (`*.index.*.json`) | Document store (`*.docs.*.json`) |
| --- | --- | --- |
| What it holds | Terms, postings, field statistics, internal stored fields (filter values, chunk number) | Display and snippet data (`StoredDocument`) |
| When it loads | **All of it, before the first local query** | On demand, only the chunks needed for the current results page |
| Why | MiniSearch can only be queried after its *entire* serialized index has been parsed and deserialized. It has no partial or streaming load. | Results need display fields only for the visible page |
| Memory | Peak during load is about the response text, the parsed JSON object, and the deserialized index together. The first two are released afterwards. | Bounded by an LRU byte budget (`docStoreCacheBytes`). Chunks for the current page are pinned. |
| Size limit | Uncompressed: `maxIndexRawBytes` (client), `budgets.maxIndexRawBytes` (build). Compressed: `maxIndexTransferBytes` (client), `budgets.maxIndexTransferBytes` (build). | `chunkTargetBytes` / `maxChunkBytes` (build), `docStoreCacheBytes` (client) |

So lazy hydration reduces the initial download and the steady-state memory used by stored fields, but **does nothing for inverted-index size**. v0.1 always has exactly one partition, so there is **no lazy index loading in v0.1**. Collection partitions could later provide it, if benchmarks justify them ([SECURITY_AND_PERFORMANCE.md section 4.6](./SECURITY_AND_PERFORMANCE.md#46-lazy-loaded-partitions-designed-now-built-after-benchmarks)). Limits and their defaults are in [SECURITY_AND_PERFORMANCE.md section 3.4](./SECURITY_AND_PERFORMANCE.md#34-browser-loading-and-memory).

### 6.6 Atomic Artifact Publication

**Problem with the first draft.** "Write a temporary directory, then rename it onto `outDir`" doesn't work for a non-empty `outDir`. POSIX `rename(2)` fails with `ENOTEMPTY`/`EEXIST`, and Windows fails with `EPERM`/`EACCES`, also when any file inside is open (dev servers, antivirus, search indexers). Renaming the old directory aside first leaves a moment with no `outDir` at all and still isn't atomic.

**Decision: content-addressed files plus a single manifest commit point.** The directory is never renamed or deleted. Only one file, `manifest.json`, is ever replaced in place.

```mermaid
flowchart TD
  L["Acquire .yoursearch/build.lock"] --> S["Write new artifacts to<br/>.yoursearch/staging, fsync"]
  S --> M["Move each artifact into outDir<br/>under its content-hashed name"]
  M --> W["Write manifest to a temp name<br/>in outDir, fsync"]
  W --> C{"Rename over manifest.json<br/>COMMIT POINT"}
  C -- success --> G["Garbage-collect unreferenced<br/>YourSearch artifacts"]
  C -- failure --> F["Build fails.<br/>Previous manifest and files intact"]
  G --> U["Release lock, clear staging"]
```

1. **Lock.** Create `.yoursearch/build.lock` exclusively, recording the process ID and start time. A lock whose process is no longer running is taken over with a warning. A live lock makes a concurrent build fail fast.
2. **Stage.** Write each new artifact to `.yoursearch/staging/<random>/` and fsync it.
3. **Move in.** Rename each staged file into `outDir` under its final hashed name. If a file with that name already exists, its hash is verified. If it matches, the file is skipped (identical content). If it doesn't match, it's replaced through a temporary name. None of these names is referenced by the current manifest, so no reader can observe a partial file. If staging and `outDir` are on different volumes (`EXDEV`), the file is copied to `outDir/.ys-tmp-<random>` and then renamed.
4. **Commit.** Write the new manifest to `outDir/.ys-tmp-manifest-<random>.json`, fsync it, and rename it over `manifest.json`. On POSIX this replacement is atomic. On Windows, Node's `fs.rename` replaces existing files (`MoveFileEx` with `MOVEFILE_REPLACE_EXISTING`), but fails with `EPERM`/`EBUSY`/`EACCES` while another process holds the file open without delete sharing. The build retries with bounded exponential backoff (about 2 s in total) and then fails, leaving the previous output intact. On POSIX the directory is then fsynced. Windows doesn't support directory fsync, so that step is skipped there.
5. **Garbage-collect.** Delete files in `outDir` that match the YourSearch artifact name pattern and are referenced by neither the new manifest nor the **previous** one. One previous generation is kept so that clients that fetched the old manifest moments earlier can still load its files. Stale `.ys-tmp-*` files are deleted too. Files that don't match the pattern are never deleted (the build warns that `outDir` should be dedicated). A GC failure is a warning, not a build failure.
6. **Release** the lock and clear staging.

**Guarantees:**

- A failed or interrupted build at any point before the commit leaves `manifest.json` and every file it references unchanged. The previous successful output stays fully usable.
- Readers (dev servers, the CLI, a deploy step copying `outDir`) see either the complete old manifest or the complete new one. Every manifest references only files that are fully written and verified.
- Partial data only exists under `.yoursearch/staging/` or `.ys-tmp-*` names, which no manifest references. Deployment guidance: deploy after the build finishes, and exclude `.ys-tmp-*`.
- Rebuilding with identical inputs rewrites no artifact files and writes byte-identical manifest content.
- It works with an existing non-empty `outDir` and with tools watching that directory.

**Platform-specific tests** run on Linux, macOS, and Windows:

| Scenario | Expected result |
| --- | --- |
| Fresh empty `outDir`; existing non-empty `outDir` from a previous build | Correct output. Previous generation retained, older ones collected. |
| Rebuild with identical inputs | No artifact file rewritten (unchanged modification times). Byte-identical manifest. |
| Fault injection after *k* files moved, before the commit rename, and during GC (through an internal test hook in `io/publish`, not a public API) | Previous manifest valid, every referenced file present and hash-verified |
| Build process killed mid-publish (SIGKILL / `TerminateProcess`) | Same as above, and the next build takes over the stale lock |
| **Windows:** `manifest.json` held open by another process with no sharing (PowerShell `[IO.File]::Open(path, 'Open', 'Read', 'None')`) | Retries, then fails cleanly with the previous output intact. Succeeds if the handle is released within the retry window. |
| **POSIX:** a reader process reads the manifest and every referenced file in a loop during 50 rebuilds | Never observes an invalid manifest or a missing or mismatched file |
| Concurrent second build | Fails fast on the lock |
| Staging on a different volume (`EXDEV`, injected) | Copy-then-rename fallback produces identical output |
| Foreign files in `outDir` | Never deleted. A warning is emitted. |

---

## 7. Query Pipeline (inside `core`)

```mermaid
flowchart LR
  R["SearchRequest"] --> N["Normalize and cap<br/>length, terms, limit, offset"]
  N --> A["Analyze query<br/>same analyzer as index"]
  A --> E["Engine query<br/>complete match set,<br/>BM25 with field weights"]
  E --> Z{"0 hits and<br/>combineWith AND?"}
  Z -- yes --> E2["Retry with OR<br/>mark relaxed=true"]
  Z -- no --> S
  E2 --> S["Document signals<br/>type boost, recency,<br/>exact title"]
  S --> RD["Round scores"]
  RD --> F["One pass over all matches<br/>filters, total,<br/>disjunctive facets"]
  F --> O["Top offset+limit<br/>score desc, id asc"]
  O --> P["Page"]
  P --> H["Hydrate page<br/>from docstore"]
  H --> SN["Snippets, highlights,<br/>best heading"]
  SN --> RESP["SearchResponse"]
```

Filters apply **after** the engine query, on filter values stored in the index. This allows disjunctive facet counts (the count for a field ignores that field's own selection) from one engine query (section 7.2). Defaults, caps, and the scoring formula are in [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md) TD-07 and TD-08. Limits are in [SECURITY_AND_PERFORMANCE.md section 3](./SECURITY_AND_PERFORMANCE.md#3-default-limits).

### 7.1 Request and Response Contracts

```ts
interface SearchRequest {
  q: string;
  limit?: number;                            // default 10, max 50
  offset?: number;                           // default 0, max 500
  filters?: Record<FilterField, string[]>;   // OR within a field, AND across fields
  prefix?: boolean;                          // default from manifest
  fuzzy?: boolean;                           // default from manifest
  facets?: boolean;                          // default true when filters are configured
}

interface SearchResponse {
  buildId: string;
  query: { q: string; terms: string[]; relaxed: boolean; truncated: boolean };
  total: number;                             // size of the complete filtered match set (section 7.2)
  results: SearchResult[];
  facets?: Record<FilterField, Array<{ value: string; count: number }>>;
}

interface SearchResult {
  id: string;
  score: number;                             // rounded
  document: StoredDocument;                  // see CONTENT_MODEL.md section 3
  snippet: Snippet;                          // { text, highlights: [start, end][] }
  titleHighlights: Array<[number, number]>;
  bestHeading?: { text: string; anchor?: string; url: string };
  matchedTerms: string[];
}
```

Timing data (`tookMs`) is exposed only through the client's debug hook (and later as a `Server-Timing` header), so response bodies stay deterministic. *As implemented (M3, M3-D14):* there is no debug hook yet (deferred to M5). The browser runtime records load-phase User Timing measures only (`yoursearch:manifest`, `yoursearch:index-fetch`, `yoursearch:verify`, `yoursearch:parse`, `yoursearch:open`), with no query text. *Change from the first Task 0 draft:* `execution` and `stale` are removed from `SearchResponse` until server and hybrid execution exist (section 5.3).

### 7.2 Complete Match Evaluation, Filters, and Facets

Totals and facet counts are always computed over the **complete** match set, never over the visible page or a truncated candidate list.

1. **Complete match set.** The engine returns *every* document that satisfies the analyzed query: AND, or OR after relaxation. Nothing caps or ends the engine query early. The internal `SearchEngine` contract requires this, and MiniSearch returns all matches by design. Relaxation is decided on the **unfiltered** match set (AND gives zero matches -> retry with OR), so it doesn't depend on which filters are active.
2. **Signals.** Each hit carries its raw score and its internal stored filter values, so no document-store access is needed. Document signals and rounding are applied to every hit.
3. **One pass for filters, total, and disjunctive facets.** For each hit, the pipeline computes the set of filter fields with an active selection that the document *fails* (OR within a field, AND across fields):
   - fails none -> the document is in the result set *R* and counts toward every facet field
   - fails exactly one field *f* -> counts only toward facet *f* (disjunctive: a field's counts ignore its own selection)
   - fails two or more -> counts toward nothing

   `total = |R|`.
4. **Facet output.** Per field: values sorted by count descending, then value by code point, with the top 50 values returned (SECURITY section 3.3). The *counts* always come from the full pass; only the *list* is shortened. Selected values are always returned, even with a count of 0, so the UI can show and clear them.
5. **Page selection.** Choose the top `offset + limit` documents of *R* by (rounded score descending, `id` ascending) with a bounded heap. The order is total, so pages are deterministic and consecutive pages never overlap or skip.
6. **Hydration, snippets, and headings** run only for the documents on the page.

**Computational trade-offs:**

| Step | Cost | Notes |
| --- | --- | --- |
| Engine query | Depends on query terms and prefix/fuzzy expansion | Bounded by the query caps (SECURITY section 3.3) |
| Signals + filter/facet pass | O(\|M\| * (F + V)) | \|M\| = matches, F = active filter fields, V = filter values per document (such as tags) |
| Page selection | O(\|R\| * log(offset + limit)) | `offset + limit` <= 550 |
| Hydration and snippets | O(page) chunk fetches and window scans | Independent of \|M\| |
| Memory per query | O(\|M\|) hit entries | Released after the query |

The worst case is a broad query (a very common term, or an OR relaxation) where \|M\| approaches the corpus size, so **each keystroke can cost time linear in the number of documents**. That is the price of exact totals and exact disjunctive counts, and it's accepted for v0.1. It's why the benchmarks measure broad and relaxed queries with filters as their own category (SECURITY section 5.3), and why `facets: false` skips counting (but not filtering) for callers that don't need it. v0.1 doesn't approximate counts, truncate candidates, or cache match sets between pages. Caching the last match set for pagination is a possible later optimization, provided it returns identical results.

**Fixtures and tests.** `fixtures/corpus-facets/` is generated deterministically. It has at least 300 documents across several types, sources, and overlapping multi-valued tags, with common terms that match at least 250 documents (far more than the maximum `limit` of 50). Tests compare `core` against an independent **brute-force oracle** written in the test code (naive filtering and counting over all documents):

- `total` for queries with 0, 1, 2, and 3 active filter fields, including multi-valued OR within `tags`
- every page for `limit` in {1, 10, 50} up to `offset` 500: concatenated pages equal the oracle's order with no duplicates or gaps
- facet counts per field match the oracle's disjunctive definition, including selected values with zero count
- relaxed (OR) queries, `offset` beyond `total` (empty page, correct `total`), and `facets: false` (same `total` and page)

### 7.3 Heading Matching and `bestHeading`

Each document stays **one public search record** (no section-level documents in v0.1). A single concatenated heading field is *not* enough to say which heading matched, so per-heading information is kept as follows.

**Kept at index time:**

1. Heading limits (count and length, CONTENT_MODEL section 2.1) are applied **once**, in the pipeline, producing the definitive ordered heading list. Anchors are made unique within the document (CONTENT_MODEL section 4.6).
2. The searchable `headings` field is built from exactly that list, joined with `\n`. The analyzer never joins tokens across a newline, so no token spans two headings. This field is used **only for scoring**.
3. The same ordered list, with `depth`, `text`, and `anchor`, is stored in full in the document store (`StoredDocument.headings`) whatever `store.content` is. A heading's identity is its **position** in that list. Anchors aren't used as identity, because they may be missing or repeated in source text.
4. No per-heading term lists are stored. The analyzer is deterministic and locked to the index by its fingerprint (I2), so re-analyzing a stored heading at query time gives exactly the index-time terms. This keeps the inverted index small.

**Selected at query time (page results only):**

1. From the engine hit, take the matched index terms whose matched fields include `headings`. If there are none (a title-only or body-only match), `bestHeading` is omitted and the result links to the document URL.
2. Analyze each stored heading with the index analyzer, including index-time sub-tokens.
3. Map matched index terms back to the query terms they satisfy (exact, last-term prefix, or fuzzy under the same edit-distance rule). `core` computes this itself and doesn't rely on engine internals.
4. Rank headings by: (a) number of distinct query terms covered, (b) number of those covered by exact matches, (c) earliest position.
5. `bestHeading = { text, anchor, url }`, where `url` is the document URL plus `#anchor` (or the document URL when there's no anchor). `query --explain` prints each candidate heading and its score.

The cost is at most the page size times the headings per document (both bounded), and it happens only for the page, not the match set.

**Tests (`core`, fixture documents written for each case):**

| Case | Expected `bestHeading` |
| --- | --- |
| Title-only match | Omitted. URL is the document URL. |
| Heading-only match (term absent from title and body) | That heading, with its anchor |
| Body-only match | Omitted |
| Body and heading match | The matching heading. The snippet still comes from the body. |
| Multiple matching headings | The heading covering the most distinct query terms. On a tie, exact beats prefix or fuzzy. Then the earliest. |
| Duplicate heading text with different anchors (`## Usage` twice -> `usage`, `usage-1`) | The first occurrence (`usage`). Each stored heading keeps its own anchor. |
| Prefix-only or fuzzy-only heading match vs exact match in another heading | The exact match wins |
| Code sub-token (`## useEffect cleanup`, query `effect`) | That heading |
| Term only in the truncated-away part of an over-long heading | Not matched (no false positive) |

---

## 8. Runtime Internals

### 8.1 Worker Protocol

```ts
type WorkerRequest  = { v: 1; id: number; op: 'init' | 'search' | 'suggest' | 'preload' | 'dispose'; payload: unknown };
type WorkerResponse = { v: 1; id: number; ok: true; result: unknown }
                    | { v: 1; id: number; ok: false; error: { code: ErrorCode; message: string } };
```

- **Latest-wins:** when a newer `search` is queued, older queued searches are dropped and resolve as `ABORTED`. An `AbortSignal` on the main thread maps to the same behaviour.
- **Fallback:** if `Worker` is unavailable, construction fails (for example a CSP `worker-src` restriction), or the Worker throws during `init`, the client runs the same code on the main thread and reports `{ status: 'ready', execution: 'main-thread' }`. Loading errors that aren't Worker-specific (fetch, size, integrity, format) are *not* retried on the main thread. They put the client in the `error` state (section 3.6).
- **Limits** (`maxIndexRawBytes`, `maxIndexTransferBytes`, `docStoreCacheBytes`) are enforced the same way in both execution paths.
- No `eval` or `new Function` anywhere, so a strict CSP without `'unsafe-eval'` works.

**As implemented (M3, protocol v1, TD-28 M3-D7, M3-D8; full contract in the [planning review](./reviews/M3_PLANNING_REVIEW.md) section 6.3 and section 6.5):**

- Main to Worker: `init`, `search`, `suggest`. Worker to main: `hello`, `progress`, `ready`, `released`, `result`, `error`. There are no `preload`, `dispose`, or `cancel` messages: the main thread ends a generation by terminating the Worker. `ready` is the only readiness signal; `ready` and `result` carry `buildId`.
- **Latest-wins** is strict per lane (`search`, `suggest`), with one engine slot: a newer request supersedes both a queued and an in-flight one, and the superseded caller settles with `ABORTED` at once; a late result is dropped. A caller's signal rejects immediately and is never passed to core.
- **Fallback** happens only for Worker-specific failures before `ready`: no `Worker` (`unsupported`), construction throws (`blocked`), an `error` before `hello` or an unexpected failure or protocol violation before `ready` (`failed`), an incompatible `hello` (`mismatch`). A coded loading error from the Worker is final (no main-thread repeat). After `ready`, a crash or protocol violation is `WORKER_FAILED`. Every message is validated; violations fail closed (T2). There is no startup timeout (T3); all three engines report a broken Worker script through its `error` event (T-W6, T-W7).
- **Limits:** `maxIndexRawBytes` and `docStoreCacheBytes` apply the same way in both paths; there is no `maxIndexTransferBytes`.

### 8.2 Server HTTP API (Deferred to M8)

A design target, recorded so that v0.1 contracts stay compatible with it. Nothing here is built before M8.

| Method and path | Purpose | Responses |
| --- | --- | --- |
| `GET /search?q=&limit=&offset=&filter.<field>=<value>&prefix=&fuzzy=` | Search | 200 `SearchResponse`, 400 `QUERY_INVALID`, 429, 503 `INDEX_NOT_READY` |
| `GET /suggest?q=&limit=` | Query completions | 200 `SuggestResponse` |
| `GET /health` | Liveness and readiness | 200 `{ status, buildId, documentCount }` |
| `GET /index/*` *(opt-in, `serveArtifacts: true`)* | Serve the artifacts so one origin serves both modes | Static files with the cache headers from section 6.1 |

Query-string schemas are defined in Zod and converted to JSON Schema (`z.toJSONSchema`) for Fastify's native validator, so one schema source covers both. Responses are always `application/json` with `X-Content-Type-Options: nosniff`. Query text is not logged by default (see [SECURITY_AND_PERFORMANCE.md section 2.8](./SECURITY_AND_PERFORMANCE.md#28-excessive-or-abusive-queries)).

---

## 9. Testing Boundaries

| Layer | Tooling | What is tested | What is **not** tested here |
| --- | --- | --- | --- |
| `core` unit | Vitest (Node) | Analyzer (developer-token matrix in TD-07, Unicode, offsets), ranking signals, stable sort, snippet windows, manifest validation, serialize/open round-trip | I/O, HTTP |
| `core` filters and facets | Vitest + `fixtures/corpus-facets` + brute-force oracle | Totals, pagination, and disjunctive facets over match sets far larger than `limit` (section 7.2) | Performance |
| `core` heading matching | Vitest + case fixtures | The `bestHeading` cases in section 7.3 | - |
| `core` relevance (golden) | Vitest + `fixtures/` | Fixed corpus x query set -> expected ranked IDs. Changes need a reviewed snapshot update. | Performance |
| `config` | Vitest | Schema acceptance and rejection, defaults, path confinement, JSON Schema generation | Adapter options |
| `adapters` (md, mdx, json) | Vitest + fixture files | Draft output per fixture, malformed and adversarial inputs, limits | Indexing, ranking |
| `indexing` integration | Vitest + temp dirs | Fixture project -> artifacts, the publication report, duplicate and invalid-document policies | Browser loading |
| **Determinism** (cross-platform) | Vitest, CI on Linux, macOS, Windows + comparison job | The section 6.3 test matrix and build identity | - |
| **Atomic publication** (platform-specific) | Vitest + child processes, CI on Linux, macOS, Windows | The section 6.6 scenario table | - |
| `runtime-browser` | Playwright (Chromium, Firefox, WebKit) against a static fixture server | Loading, error, and retry states. Size limits (declared and streamed). Integrity failures. Worker and main-thread paths. Cancellation. Document-store cache eviction. | UI |
| `runtime-browser` *(as implemented, M3)* | Vitest in Node (protocol over `MessageChannel`, a scriptable fake Worker, the built package) and Playwright against an in-house fault-injecting server; `examples/basic` has its own Playwright suite | The planning review section 9 matrix; mapping in the [M3 implementation report](./reviews/M3_IMPLEMENTATION_REPORT.md) section 6 | UI |
| `ui` controller | Vitest | State transitions (including loading, error, and retry), debounce, keyboard model, ARIA ID wiring | DOM rendering |
| `ui` React and a11y | Playwright + axe on `examples/documentation` | Keyboard flows, focus management, screen-reader attributes, highlight rendering safety | Search relevance |
| **Cross-runtime parity** | Playwright + Vitest | Same query set -> identical ranked IDs, totals, and facets for `core` in Node, the Worker, and the main thread (the server joins in M8) | - |
| Benchmarks | Vitest bench + custom harness | See [SECURITY_AND_PERFORMANCE.md section 5](./SECURITY_AND_PERFORMANCE.md#5-benchmark-strategy) | Pass/fail correctness |
| *Later:* `adapter-pdf` (M6), URL adapter (M7), `runtime-server` (M8), hybrid (M9) | As in the respective milestones in IMPLEMENTATION_ROADMAP | PDF hardening. The SSRF matrix in SECURITY section 2.3. Fastify `inject()` endpoint tests. Fallback scenarios. | - |

### 9.1 Parity Definition

Two runtimes are at parity for a query when they return the same `total`, the same ordered `results[].id`, the same `facets`, and scores equal after rounding to 6 decimal places. Rounding is needed because ECMAScript allows `Math.log` and similar functions to differ in the last bits between engines. Ties are broken by `id` (code-point order) *after* rounding, so last-bit differences can't reorder results.

---

## 10. Extension Points

| Extension | Mechanism | Stability in v0.1 |
| --- | --- | --- |
| Content adapters | Implement `ContentAdapter` and pass it in a code config | Public, semver-protected |
| Analyzer options | Declarative options in the config (diacritic folding, min token length, preserved tokens) | Public |
| Custom analyzer code | Not supported in v0.1, because a function can't be serialized into the manifest and parity would break | Open question |
| Search engine | Internal `SearchEngine` interface | Internal until a second engine exists |
| UI | Headless controller, render props, CSS custom properties | Public |
