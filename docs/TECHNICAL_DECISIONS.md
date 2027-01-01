# YourSearch: Technical Decisions

> Status: Accepted (Task 0, revision 2), maintained with the implementation. M0-M3 are implemented and accepted (M2: 2026-12-10; M3: 2026-12-12, merged to `main` by PR #4). M4 decisions approved in planning on 2026-12-12 (TD-29); M4 is accepted (2026-12-23) and merged to `main` by PR #6 (merge commit `166270d`, 2026-12-23). Release priorities changed on 2026-12-22 (TD-30): the product comes first; manual screen-reader testing and documentation-site presentation are not release prerequisites. The v0.1.0 release decisions of M5 planning were made on 2026-12-24 (TD-31). The M5 steps S0 to S6 are accepted and merged to `main`. Version 0.1.0 is prepared (2027-01-01), not released. Sections marked *As implemented* record deviations.
> Related: [ARCHITECTURE.md](./ARCHITECTURE.md), [CONTENT_MODEL.md](./CONTENT_MODEL.md), [SECURITY_AND_PERFORMANCE.md](./SECURITY_AND_PERFORMANCE.md)

Each decision follows a short ADR format: context, decision, rationale, trade-offs, and alternatives. Status values are **Adopted** (as proposed), **Adopted with changes**, **Replaced**, **Added** (not in the original proposal), and **Open** (needs a maintainer decision; see the list at the end).

Exact dependency versions were pinned when the repository was scaffolded (M0) and are recorded in the individual decisions (for example TD-01, TD-02, TD-06). The major versions named in the summary are the minimums the design assumes.

---

## Summary: Recommended Stack

| Concern | Proposed | Recommendation | Status |
| --- | --- | --- | --- |
| Language | TypeScript | TypeScript, `strict`, ESM-only, ES2022 target. Node `>=22.18` for build-time and server packages. | Adopted (TD-01) |
| Workspace | pnpm workspaces | pnpm workspaces + catalogs + supply-chain settings | Adopted (TD-02) |
| Library build | - | `tsc -b` project references. esbuild (dev-only) for the standalone Worker bundle and size checks. | Added (TD-03) |
| Search engine | MiniSearch behind abstraction | MiniSearch 7.x behind an internal `SearchEngine` interface | Adopted (TD-04) |
| Validation | Zod | Zod 4, used at build time and on the server only, **not in browser bundles** | Adopted with changes (TD-05) |
| Markdown/MDX | unified ecosystem | remark-parse, remark-gfm, remark-frontmatter, remark-mdx, rehype-parse, hast-util-select, github-slugger, yaml | Adopted (TD-06) |
| Tokenization | - | Custom deterministic analyzer in `core` | Added (TD-07) |
| Relevance | Configurable ranking | BM25+ (MiniSearch) + field weights + small set of document signals, all baked into the manifest | Adopted (TD-08) |
| PDF | pdfjs-dist | pdfjs-dist (legacy Node build), hardened, in `worker_threads`. Built in M6, after v0.1. | Adopted, deferred (TD-09) |
| URL fetching | - | `node:http`/`node:https` with a custom DNS `lookup`, plus an in-house RFC 9309 robots.txt parser. No HTTP client dependency. Built in M7, after v0.1. | Added, deferred (TD-10) |
| Server | Node.js + Fastify | Fastify 5 + `@fastify/cors` + `@fastify/rate-limit`, isolated behind a framework-free `SearchService`. Built in M8, after v0.1. | Adopted, deferred (TD-11) |
| UI | React | React (peer, `^18.3 \|\| ^19`) + a framework-free controller | Adopted with changes (TD-12); M4 design approved (TD-29) |
| UI styling | Tailwind CSS | **Plain CSS with custom properties** in the library. Tailwind only in examples, if anywhere. | **Replaced** (TD-12) |
| Unit/integration tests | Vitest | Vitest (also used for micro-benchmarks via `vitest bench`) | Adopted (TD-13) |
| Browser tests | Playwright | Playwright (Chromium, Firefox, WebKit) + `@axe-core/playwright` | Adopted (TD-13) |
| Index format | - | JSON, content-hashed files, versioned manifest | Added (TD-14) |
| Config loading | - | JSON by default (data only). TS/JS configs only with the explicit `--allow-code-config` opt-in, through Node's native type stripping. No loader dependency. | **Changed** at M2 (TD-15) |
| CLI | - | `node:util` `parseArgs`. No CLI framework. | Added (TD-16) |
| File discovery | - | In-house matcher and walker, no dependency (TD-26 #6) | Added (TD-17), changed at M2 |
| Lint/format | - | ESLint (flat config) + typescript-eslint + Prettier | Adopted (TD-18, Q10 decided) |
| Release | - | Changesets, lockstep versions before 1.0, npm provenance | Adopted (TD-19, decided in TD-31; implemented in M5 S3, no release yet) |
| Hashing | - | `node:crypto` at build time, `crypto.subtle` in browsers | Added (TD-20) |
| Reproducibility and build identity | - | Explicit reproducibility contract. `buildId` derived from output, `inputFingerprint` from inputs. | **Changed** (TD-21) |
| Artifact publication | Temp directory + rename | Content-addressed files plus a single atomic manifest replacement | **Changed** (TD-22) |
| Release scope | None (first Task 0 draft put everything in v0.1) | v0.1 is the static product. PDF, URL, server, and hybrid come after it. | **Changed** (TD-23) |

Runtime dependency count per published package (target): `core` 1, `runtime-browser` 0 beyond `core`, `ui` 0 beyond `runtime-browser` (React is a peer), `config` 1, `adapters` about 10 small unified-ecosystem packages, `cli` 0 beyond workspace packages. Later: `adapter-pdf` 1-2 (M6), `runtime-server` 3 (M8).

---

## TD-01 TypeScript, ESM-only, ES2022

- **Decision:** TypeScript with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `verbatimModuleSyntax`. Packages are published as **ESM only**, targeting ES2022, with `.d.ts` files and declaration maps.
- **Rationale:** Node 22+ supports `require(esm)` from CommonJS, so ESM-only doesn't lock out CJS consumers. ES2022 covers every browser that supports module Workers.
- **Compiler version (decided at M0):** TypeScript **6.0.x** (pinned exactly). TypeScript 7.x (the native compiler) is the newer major, but `typescript-eslint` 8.x supports only `typescript >=4.8.4 <6.1.0`, and type-aware linting is required by TD-18. Moving to TypeScript 7 waits until `typescript-eslint` supports it.
- **Node baseline (decided):** `engines.node: ">=22.18"` for the build-time and server packages: `config`, `indexing`, `adapters`, `cli`, and later `adapter-pdf` and `runtime-server`. 22.18 is the first 22.x release with TypeScript type stripping on by default, which TD-15 relies on. `core`, `runtime-browser`, and `ui` declare no Node engine constraint, because they're isomorphic or browser-only. `core` is still tested on the same Node matrix. CI matrix: Node 22.18+, Node 24, and the newest release line. The Node 22 line is dropped when it reaches end of life, as a documented breaking change.
  - *As implemented (checked 2026-12-23):* the CI matrix runs the latest Node 22.x and Node 24 only; neither the newest release line nor 22.18.0 itself is tested. For v0.1.0, release-candidate validation adds Node 26 and keeps Node 22.18.0 as the minimum (TD-31, D-13). Adding the newest line to the matrix stays optional.
- **Browser baseline:** browsers with module Workers and Unicode property escapes in regexes. In practice that is evergreen Chromium, Firefox, and Safari from mid-2023 on. The exact list will be published as a `browserslist` query.
  - *Not done yet (2026-12-24):* no `browserslist` query is published. The M5 planning review proposes stating the baseline in the user documentation instead; not decided. *Updated 2026-12-27 (M5 S5):* the user guide states it (`docs/guide/installation.md`). There is still no `browserslist` query.
- **Published maps (TD-31, D-4):** the published tarballs contain no source maps or declaration maps, because they do not ship the sources the maps point to. *Implemented in M5 S2:* a separate publishing build (`pnpm build:publish`) deletes the published packages' `dist` folders and compiles without `sourceMap` and `declarationMap`, so no map file and no `sourceMappingURL` comment exists; `files` also excludes `*.map` as a guard. The development build (`pnpm build`) keeps its maps, which take "go to definition" across the workspace packages to `src`.
- **Trade-off:** there is no CJS build for very old toolchains. That's acceptable for a new developer tool.

## TD-02 pnpm Workspaces

- **Decision:** pnpm workspaces, with the exact version pinned through `packageManager` in the root `package.json`. Shared dependency versions go in pnpm **catalogs**, so every package uses the same `zod`, `minisearch`, and so on.
- **Supply-chain settings** (`pnpm-workspace.yaml` / `.npmrc`):
  - Dependency lifecycle scripts are blocked by default (pnpm 10 behaviour). Only packages that need a build step and have been reviewed go into `onlyBuiltDependencies`.
  - Set `minimumReleaseAge` so freshly published (possibly compromised) versions aren't installed straight away.
  - `strict-peer-dependencies`, plus a frozen lockfile in CI.
- **Version pinned at M0: pnpm 11.29.0, not 12.x.** pnpm 12 ships as a native (Rust) executable. On the maintainer's Windows machine, Windows Application Control blocked the downloaded, not-yet-reputable binary. pnpm 11 is maintained, runs on Node.js, and is not subject to executable-blocking policies, so it is the more portable choice for contributors. Revisit when pnpm 12 binaries are reliably signed and trusted.
- **As implemented at M0:** `minimumReleaseAge: 10080` (7 days) and `strictPeerDependencies: true` are set in `pnpm-workspace.yaml`. No dependency currently needs a lifecycle script, so no build-script allowlist exists yet. Catalogs will be introduced when a second package shares a dependency.
- **As implemented later (checked 2026-12-23):** `pnpm-workspace.yaml` now has a catalog with one entry, `zod` 4.6.7, used by `config`, `adapters`, and `indexing` (`"zod": "catalog:"`), and an `allowBuilds` list with one reviewed entry: `esbuild: false`, so esbuild's postinstall is denied (it resolves its platform binary at run time). No dependency lifecycle script runs at install time.
- **File system requirement:** pnpm links workspace packages with symlinks, which exFAT and FAT32 drives can't create, even with `node-linker=hoisted`. Repositories must live on a file system with symlink support (documented in CONTRIBUTING.md).
- **Alternatives:** npm workspaces (no catalogs, weaker isolation, slower) and Yarn (fine, but no advantage here).

## TD-03 Library Build: `tsc -b`, No Bundler for Libraries

- **Decision:** libraries are compiled with `tsc -b` using project references. That gives one tool, correct declarations, and a build order that falls out of the references. Libraries aren't bundled, so consumers' bundlers can tree-shake them.
- **esbuild (dev-only)** has two jobs: (1) produce the **standalone Worker file** (`core` + MiniSearch in one ESM file) for setups without a bundler, and (2) measure **bundle-size budgets** in CI with its metafile.
- **Examples** use Vite as a dev dependency. Vite never becomes a library dependency.
- **Alternatives:** tsup or tsdown (convenient, but another layer over esbuild or rolldown and not needed for plain ESM), and Rollup (heavier configuration).

## TD-04 MiniSearch as the Initial Engine, Behind an Abstraction

**Context.** The engine has to run unchanged in browsers, Workers, and Node. It needs field weights, prefix and fuzzy matching, deterministic serialization, a small bundle, and no native code.

| Candidate | Strengths | Weaknesses for this product |
| --- | --- | --- |
| **MiniSearch** | Zero dependencies, small. BM25+ scoring with tunable parameters. Per-field boosts. Prefix and fuzzy matching (with `maxFuzzy`). `autoSuggest`. Custom `tokenize`/`processTerm` hooks. `toJSON`/`loadJSON`. Returns matched terms per field (enough to build snippets and explanations). Actively maintained. | No positional index, so no phrase queries. No built-in snippets or highlights. Index has to be loaded whole into memory. |
| FlexSearch | Very fast queries, contextual scoring | Scoring model is less standard and harder to explain. Export/import is multi-part and async. More configuration surface. |
| Lunr | Mature query syntax, serializable | Effectively unmaintained. Immutable index. |
| Orama | TypeScript, BM25, facets, typo tolerance | Larger runtime and feature surface (including vector and hybrid features we explicitly don't need). Persistence through a plugin. |
| Pagefind | Excellent chunked static index for large sites | Indexes built HTML through a Rust binary. Isn't an embeddable library for custom sources. A different execution model from a shared JS core. Its chunking design does inform our partitioning roadmap. |

- **Decision:** MiniSearch 7.x, wrapped in an internal `SearchEngine` interface (ARCHITECTURE section 3.2). Snippets, highlighting, filters, facets, and ranking signals are implemented in `core` **outside** the engine, so a future engine swap only touches `engine/`.
- **Determinism requirements:** documents are added in `id` order, and the MiniSearch version and serialization version are recorded in the manifest (a mismatch refuses to load). The MiniSearch dependency is pinned exactly (`7.2.0`), and any upgrade must pass the golden relevance and determinism tests.
  - *Amended in M5 S2 (2026-12-25, maintainer decision S2-D11):* the dependency was a `~` (patch-only) range. `ENGINE_VERSION`, the version manifests record as `engine.version`, is a constant, so a consumer installing a later 7.2.x would have built indexes whose manifests named the wrong engine version. The exact pin makes the recorded version the installed one; a test asserts that the pin equals `ENGINE_VERSION`.
- **Trade-off:** no phrase search in v0.1 (quoted queries are treated as ordinary terms). **Decided (Q6):** no exact-phrase search in v0.1. Quote characters are separators, so quoted words are searched as ordinary terms, and this limitation is documented.
- **Whole-index loading (explicit constraint):** MiniSearch can only be queried after its *entire* serialized index has been parsed and deserialized. It has no partial or streaming load. In v0.1 (one partition) the browser therefore always downloads, parses, and deserializes the whole inverted index before the first local query. Lazy loading applies only to the document store. That's why v0.1 sets hard size limits (SECURITY section 3.4) and makes no claims about large-index browser capacity (ARCHITECTURE section 6.5).
- **Serialization is internal:** the MiniSearch JSON inside `*.index.*.json` is not a public or stable API. Only `core.buildIndex` writes it and `core.openIndex` reads it, through the opaque `SerializedPartition` type. No MiniSearch type appears in exported signatures.

## TD-05 Zod 4 at the Boundaries, Not in the Browser

- **Decision:** Zod 4 validates (a) configuration, (b) `SearchDocument`s in the indexing pipeline, (c) adapter options, and (d) server query strings, via `z.toJSONSchema()` for Fastify's native validator. The config JSON Schema is generated from the same source and published for editor autocompletion.
- **Change from the proposal:** Zod is **not** used in `core` or `runtime-browser`. The browser only needs to validate the manifest, and a small hand-written structural validator does that without adding Zod to every user's search bundle.
- **Trade-off:** there are two validation styles (Zod for build and server, a hand-written guard for the manifest). The manifest guard is covered by tests that run fixtures through both.

## TD-06 unified Ecosystem for Markdown, MDX, and HTML

- **Decision:** `unified`, `remark-parse`, `remark-gfm`, `remark-frontmatter`, `remark-mdx`, `rehype-parse`, `hast-util-select` (content and exclude selectors), `mdast-util-to-string` / `hast-util-to-text` (or tree walkers written in-house where they're simpler), `github-slugger` (anchors compatible with `rehype-slug`), and `yaml` (frontmatter, with alias limits).
- **Rationale:** one AST family (mdast/hast) for Markdown, MDX, raw HTML inside Markdown, and fetched HTML. It's the reference MDX parser and has a robust HTML5 parser.
- **MDX is parsed, never compiled or evaluated.** We don't need `@mdx-js/mdx` or a JSX runtime, and nothing in content can execute code.
- **As implemented (M2):** `@yoursearch/adapters` depends on `unified` 11.0.5, `remark-parse` 11.0.0, `remark-gfm` 4.0.1, `remark-frontmatter` 5.0.0, `remark-mdx` 3.1.1, `rehype-parse` 9.0.1, `github-slugger` 2.0.0, `yaml` 2.9.1, and `zod` (catalog, 4.6.7, shared with `config` and `indexing`). These are exact pins, each at least 7 days old when chosen. None needs an install script. `hast-util-select` waits for the URL adapter (M7). *M5 S1:* `acorn` 8.19.0 and `acorn-jsx` 5.3.2, until then transitive through `remark-mdx`, became direct dependencies so that the adapter can pass `remark-mdx` a metered copy of its default parser (SECURITY_AND_PERFORMANCE section 2.4; maintainer approval, same resolved versions). The mdast and hast walkers are written in-house (iterative and depth-bounded), so no `mdast-util-to-string` or `hast-util-to-text`.
- **Alternatives:** `marked` or `markdown-it` (fast, but no MDX and HTML would need a second parser), and `cheerio` (a second HTML stack; hast covers what we need).

## TD-07 Deterministic Analyzer (Tokenization and Normalization)

- **Decision:** `core` ships its own analyzer, which both index time and query time use through MiniSearch's `tokenize`/`processTerm` hooks.
  1. Unicode NFKC.
  2. **Tokenize** on the original case: runs of `[\p{L}\p{N}_]` with internal joiners `.` `-` `'` `:` (one joiner character between alphanumerics: `vite.config`, `e-mail`, `node:fs`; a double `::` separates, as in `std::vector`). A configurable **preserve list** of literal tokens (default `c++`, `c#`, `f#`, `.net`) is matched first. The list is declarative and serialized in the manifest (Q13: no custom analyzer functions).
  3. **Code-aware sub-tokens at index time:** compounds also emit their parts. camelCase/PascalCase (`useEffect` -> `use`, `effect`), acronym boundaries (`HTTPServer` -> `http`, `server`), and joiners and underscores (`snake_case` -> `snake`, `case`). Queries are *not* expanded, so `useEffect` matches the compound exactly, and `use effect` still finds it through the sub-tokens.
  4. Lowercase with `toLowerCase()` (locale-independent).
  5. Diacritic folding (NFD, strip `\p{Mn}` **following Latin, Greek, or Cyrillic letters**, NFC). On by default, configurable. *Refined at M1:* stripping every `\p{Mn}` would corrupt scripts where combining marks are part of the letter (Devanagari vowel signs and virama, for example), so folding is limited to those three scripts. Tokens also keep `\p{M}` characters for the same reason.
  6. Length bounds: minimum 2 (except digits and preserved tokens), maximum 64 (longer tokens are dropped, which keeps hashes and base64 out of the index).
- **No stemming and no stop words by default.** Prefix and fuzzy matching handle most morphology for English technical text. Stop-word removal hurts queries like `this` or `new` in code contexts. Both are candidates for later opt-in options.
- **Why not `Intl.Segmenter`:** its output depends on the ICU version in each runtime, which could make index tokens (built in Node) differ from query tokens (in the browser), breaking invariant I4. A regex over Unicode properties is far more stable across engines.
- **Versioning:** the analyzer has a `version` and a `fingerprint` (a hash of version and options) in the manifest. Runtimes refuse a mismatched analyzer.
- **Known limitation:** CJK text without spaces becomes long single tokens. A deterministic CJK bigram mode is **Open question Q7**.

**Developer-tokenization test matrix (M1, `core` unit tests).** Index-time terms include the compound and its parts. Query-time analysis emits only the primary tokens. Sigils (`@ $ # / : ( )`) are separators unless the token is in the preserve list. Digits stay attached to adjacent letters (`http2`, `utf8`, `es2022`).

| Category | Input | Expected index-time terms |
| --- | --- | --- |
| camelCase | `useEffect` | `useeffect`, `use`, `effect` |
| PascalCase + acronym | `XMLHttpRequest` | `xmlhttprequest`, `xml`, `http`, `request` |
| Acronym boundary | `HTTPServer` | `httpserver`, `http`, `server` |
| Acronym + digits | `getHTTP2Client` | `gethttp2client`, `get`, `http2`, `client` |
| snake_case | `snake_case_name` | `snake_case_name`, `snake`, `case`, `name` |
| SCREAMING_CASE | `MAX_RETRY_COUNT` | `max_retry_count`, `max`, `retry`, `count` |
| kebab / package | `react-dom` | `react-dom`, `react`, `dom` |
| Scoped package | `@tanstack/react-query` | `tanstack`, `react-query`, `react`, `query` |
| Dotted package / member | `lodash.debounce`, `Array.prototype.map()` | `lodash.debounce`, `lodash`, `debounce`; `array.prototype.map`, `array`, `prototype`, `map` |
| File path | `src/utils/parse-args.ts` | `src`, `utils`, `parse-args.ts`, `parse`, `args`, `ts` |
| Node built-in (preserved) | `node:fs` | `node:fs`, `node`, `fs` |
| Preserved short tokens | `C++`, `C#`, `.NET` | `c++`, `c#`, `.net` |
| Scope operator | `std::vector` | `std`, `vector` |
| CLI flags | `--save-dev` | `save-dev`, `save`, `dev` |
| Sigils | `$ref`, `@media`, `#include` | `ref`, `media`, `include` |
| Versions | `1.2.3` | `1.2.3`, `1`, `2`, `3` |
| Diacritics | `Crème brûlée`, `naïve` | `creme`, `brulee`, `naive` |
| Compatibility forms | `ＡＢＣ`, `ﬁle` | `abc`, `file` |
| Special casing | `İstanbul` | `istanbul` |
| No language-specific folding | `straße` | `straße` (not `strasse`; documented) |
| Emoji and symbols | `🚀 launch` | `launch` |
| Over-long token | 80-character hex string | (dropped) |
| CJK (known limitation) | `東京タワー` | `東京タワー` (one token, Q7) |

Query-side tests: `useEffect` matches the compound, `use effect` matches through sub-tokens, `react query` matches `@tanstack/react-query`, and `naive` matches `naïve`.

## TD-08 Relevance Model and Defaults

- **Engine scoring:** BM25+ as implemented by MiniSearch, with its default parameters. Overrides are allowed in config and recorded in the manifest.
- **Field weights (default):** `title 4`, `headings 2.5`, `tags 2`, `description 1.5`, `authors 1`, `content 1`, `code 0.5`.
- **Query behaviour (defaults, stored in the manifest):**
  - `combineWith: 'AND'`. If that returns zero hits, retry once with `'OR'` and mark the response `relaxed: true`.
  - Prefix matching on the **last** term only, and only when it has at least **3** characters (`query.prefixMinLength`, changed from 2 at the M1 review, TD-25). Shorter terms (one or two characters) still match whole tokens exactly.
  - Fuzzy matching for terms of at least 4 characters: `fuzzy: 0.2` (relative), `maxFuzzy: 2`.
- **Document signals (applied in `core`, after engine scoring, multiplicatively):**
  - `typeBoost: Record<type, number>` (default empty).
  - `exactTitleMatch` (default x1.5 when the normalized query equals the normalized title).
  - `recency` (default **off**): `1 + weight, 0.5^(ageDays / halfLifeDays)`. Age is measured from `stats.referenceDate` (the newest document date in the build), **never from the current time**, so ranking can't change between days without a rebuild.
- **Rounding and ties:** scores are rounded to 6 decimal places, then sorted by score descending and `id` ascending (code-point order).
- **Result-set evaluation:** totals, filters, and disjunctive facet counts are always computed over the complete match set in one pass, never over a page or a truncated candidate list. The cost is linear in the number of matches. This was chosen for correctness over approximation (ARCHITECTURE section 7.2).
- **Heading selection:** `bestHeading` is chosen after ranking by re-analyzing the stored, ordered heading list against the matched terms, because the concatenated `headings` field only provides scoring (ARCHITECTURE section 7.3).
- **Explainability:** `yoursearch query --explain` prints per-term, per-field matches, the engine score, each signal multiplier, the final rounded score, and the heading candidates.
- **Query-time overrides** are limited to `limit`, `offset`, `filters`, `prefix`, `fuzzy`, and `facets`. Weights and signals can't be changed per request, which keeps static and server results identical (invariant I2).

## TD-09 pdfjs-dist for Local PDFs

- **Decision:** `pdfjs-dist` (the legacy build, for Node compatibility), used only for metadata, the outline, and `getTextContent()`. It is hardened as described in [SECURITY_AND_PERFORMANCE.md section 2.1](./SECURITY_AND_PERFORMANCE.md#21-pdf-parsing): `isEvalSupported: false`, no font loading, no XFA, local CMaps only, a minimum version above known advisories, and isolation in `worker_threads` with a timeout and memory limits.
- **Packaging:** a separate `@yoursearch/adapter-pdf` package, because the dependency is large and most users won't need it.
- **Scheduling:** built in M6, after v0.1 (TD-23).
- **Alternatives:** `pdf-parse` (wraps an old, unmaintained pdf.js build, so rejected), `unpdf` (a convenience wrapper around pdf.js; a reasonable alternative later, but a direct dependency gives tighter control over hardening options), and native tools like `pdftotext` (an external binary, poor Windows portability).

## TD-10 URL Fetching with Node Built-ins

- **Decision:** `node:http`/`node:https` with a custom `lookup` function, manual redirect handling, streaming byte caps, and decompression caps. There is no HTTP client dependency.
- **Rationale:** SSRF protection needs control over **DNS resolution and the socket's connect address** (to pin the validated IP and block DNS rebinding) and over each redirect hop. Global `fetch` doesn't expose a connect-time lookup hook without the separate `undici` package. The built-ins do, with no dependency.
- **Trade-off:** more code to write and test (redirects, decompression, timeouts) than with a client library. That code is security-critical, so owning it is reasonable, and it is covered by a local test server and an injected resolver.
- **robots.txt (decided):** respected by default, with a per-source opt-out (SECURITY section 2.2). The parser is written in-house against RFC 9309: user-agent group matching, `Allow`/`Disallow` with longest match winning, `*` and `$` wildcards, and the RFC's error handling. That's about a hundred lines of well-specified logic with exhaustive tests, so it doesn't justify a dependency.
- **Scheduling:** built in M7, after v0.1.

## TD-11 Fastify for the Optional Server

- **Scheduling:** deferred to M8, after the static v0.1 release (TD-23). No server package, options, or placeholder APIs exist before then. The decision below stands for when the server is built.
- **Decision:** Fastify 5, plus `@fastify/cors` (cross-origin hybrid deployments) and `@fastify/rate-limit` (abuse protection). Both are maintained by the Fastify team.
- **Isolation:** `createSearchService` (framework-free) holds all the logic. Fastify lives only in the `@yoursearch/runtime-server/fastify` subpath, so the service can be mounted in Express, Next.js route handlers, or (later) a web-standard `fetch` handler for edge runtimes without Fastify.
- **Honest assessment:** with three GET endpoints, `node:http` alone would work. Fastify is worth it for schema-based validation (shared with Zod through JSON Schema), structured logging, `inject()`-based testing, safe defaults (body and parameter limits, error handling), and maintained CORS and rate-limit plugins.
- **Alternatives:** Hono (web-standard and edge-friendly; a strong candidate for the future `fetch` handler), and Express (slower, weaker validation story).

## TD-12 React UI, Framework-free Controller, and Styling Without Tailwind

- **Decision (React):** `@yoursearch/ui` has a **framework-free controller** (`/controller`) and thin **React bindings** (`/react`), with React `^18.3 || ^19` as a peer dependency. A second framework later only needs a binding to the controller.
- **Decision (styling), which replaces Tailwind:** the library ships an optional `styles.css` written in plain CSS. Theming is done with CSS custom properties (`--ys-color-accent`, `--ys-radius`, ...), all rules sit inside `@layer yoursearch` so consumer styles always win, and stable class hooks (`ys-result`, `ys-highlight`) are provided. Components also accept `className` and render props, so they can run fully headless.
- **Why not Tailwind in the library:**

| Concern | Tailwind in a distributed component library | Plain CSS with custom properties |
| --- | --- | --- |
| Consumer setup | Consumer needs Tailwind with a compatible major version scanning `node_modules`, or we ship precompiled utilities | One optional CSS import, or none |
| Conflicts | Utility and preflight collisions with the consumer's own Tailwind version | Scoped in a layer, overridable |
| Theming | Override by class editing | Override by variables |
| Dependencies | Build-time dependency on Tailwind | None |

- **Trade-off:** we lose Tailwind's authoring speed in the library. The default theme is small (one input, a list, highlights, a dialog), so that cost is low. Examples can still use Tailwind to show how a Tailwind site styles the headless components (Q9, **answered in M4**: `examples/documentation` uses Tailwind CSS as example development dependencies, TD-29 step S9).

## TD-13 Testing: Vitest and Playwright

- **Vitest** handles unit, integration, relevance golden tests, and micro-benchmarks (`vitest bench`).
- **Playwright** handles real-browser runtime tests (Chromium, Firefox, WebKit), cross-runtime parity, UI end-to-end tests, and accessibility via `@axe-core/playwright` (dev-only).
- **Deliberately not adopted at first:** jsdom and Testing Library. UI logic lives in the framework-free controller (unit tested), and rendered behaviour is tested in real browsers. Vitest browser mode can be added later if component-level tests become necessary.
- **Server tests** use Fastify `inject()`, so no ports or flakiness.

## TD-14 Index Artifacts as Content-Hashed JSON

- **Decision:** JSON files named by content hash, with a versioned manifest (ARCHITECTURE section 6).
- **Rationale:** `JSON.parse` is native and fast everywhere. JSON compresses well with the gzip/brotli that static hosts already apply. It needs no decoder dependency, it's debuggable, and MiniSearch serializes to it natively.
- **Alternatives:** MessagePack or CBOR (needs a decoder in the bundle; gains unproven), and a custom binary format (premature). These will be revisited **only** if benchmarks show parse time or transfer size dominating load time.

## TD-15 Configuration Files (Changed at M2)

- **Decision:** `yoursearch.config.json` is the default and is **data only**: it is parsed, validated against the schema (unknown keys are errors), and never executed. `yoursearch.config.{ts,mts,mjs,js}` is supported **only as an explicit opt-in**: the CLI loads it only with `--allow-code-config` (programmatically, `loadConfig({ allowCodeConfig: true })`). A code config is never executed merely because it exists in the project root. TypeScript configs rely on Node's built-in type stripping, so there is no `jiti`/`tsx` dependency.
- **Loading rules (as implemented):**
  - Without `--config`, the project directory must contain exactly one configuration file. Several files (for example JSON and TS side by side) are an error, `CONFIG_AMBIGUOUS`; the user picks one with `--config`.
  - A code config found without the opt-in fails with `CONFIG_CODE_NOT_ALLOWED`, which names the flag and the JSON alternative. It is not executed.
  - An invalid or unreadable JSON config is an error. There is **no fallback** from a broken JSON config to a code config.
  - With the opt-in, the CLI prints a warning *before* executing the file: it runs with the full permissions of the CLI process and is **not sandboxed**. Importing a JavaScript module does not make it safe, and YourSearch makes no sandboxing claim.
  - Custom adapters can be registered in two ways: programmatically, by passing them to `build({ adapters })` (no config execution involved), or through the CLI with a code config (`adapters: [...]`) and `--allow-code-config`. A JSON config that contains `adapters` is rejected.
- **Constraint:** TS configs must use erasable syntax only (no `enum`, `namespace`, or parameter properties). Users who need more can write `.mjs`.
- **Security:** code configs are code. Loading one is equivalent to running a build script, so it must only be done for trusted files. JSON configs can't run code. See SECURITY section 2.9.
- **Change from revision 2:** TS/JS configs were loaded automatically when present. Since M2 they need the explicit opt-in (maintainer decision, 2026-12-08), so a pull request that adds a `.ts` config cannot get code executed by a build that did not ask for it.

## TD-16 CLI Argument Parsing

- **Decision:** `node:util` `parseArgs`, with help text and subcommand dispatch written in-house.
- **Rationale:** six commands with simple flags don't justify `commander`/`yargs`/`cac`.

## TD-17 File Discovery

- **Decision:** `node:fs/promises` `glob`. Its stability status on the minimum Node version will be checked at scaffold time. If it's insufficient, use `tinyglobby` (small, few dependencies). Results are always sorted and root-confined by `SafeFileSystem`.
- **As implemented (M2):** neither. `SafeFileSystem` uses an in-house matcher and walker, so that symbolic-link confinement, exclusions, NFC names, and collision detection are enforced in one place (TD-26 item 6).

## TD-18 Linting and Formatting (Decided)

- **Recommendation:** ESLint (flat config) + `typescript-eslint` (type-aware rules, notably `no-floating-promises` for async-heavy code) + Prettier.
- **Why ESLint matters here:** invariants are enforced with `no-restricted-imports` (no `node:*` or `react` in `core`; no `node:*` in `runtime-browser`), `no-restricted-globals` (no `window`/`document` in `core`), and `react/no-danger` (I6).
- **Alternative:** Biome (one fast tool, fewer dependencies, but less coverage for type-aware rules and import restrictions). Not chosen (Q10 decided at M0/M1 approval).

## TD-19 Versioning and Release (Decided in TD-31)

- **Recommendation:** Changesets. Packages move in **lockstep** (fixed versioning) before 1.0, because `formatVersion` and the analyzer couple `core`, `runtime-*`, and `indexing` closely. Publish with npm provenance from CI only. Pre-1.0, minor versions may break the format, and every break is called out in the changelog.
- **Decided (2026-12-24, TD-31):** Changesets with a fixed group of the seven published packages, adopted for v0.1.0; publication with npm provenance from CI; npm trusted publishing preferred from the first release if it is technically supported. *Implemented (M5 S3, 2026-12-25):* the Changesets configuration, the release workflows, and the verification scripts exist (`RELEASING.md`). Nothing is published, and the npm side is not set up. *Updated 2027-01-01:* the npm names are reserved, and version 0.1.0 is prepared. The trusted publishers are not set up, and no release is published.
- **Open question Q11:** whether the `@yoursearch` npm scope and the `yoursearch` package name are available. *Partly decided (TD-31):* the names are retained; namespace ownership is verified separately before any publication.

## TD-20 Hashing

- **Decision:** SHA-256 via `node:crypto` at build time and `crypto.subtle.digest` in browsers. In non-secure contexts (plain HTTP, not localhost) where `crypto.subtle` is missing, the browser skips verification and reports `integrity: 'unavailable'` in client state. No hashing dependency.
- **As implemented (M3, TD-28 M3-D4):** there is no option to skip verification (no `integrity: 'skip'`). Without `crypto.subtle` the client reports `integrity: 'unavailable'`, and the exact byte length of every artifact is still enforced. There is no JavaScript SHA-256.

---

## TD-21 Reproducibility Contract and Build Identity (Changed)

- **Context:** the first draft promised "same inputs -> identical bytes" without naming the inputs, and derived `buildId` from a selected subset of inputs. That subset could miss settings that change output (chunk size, store options, adapter versions).
- **Decision:** artifacts are byte-identical across Linux, macOS, and Windows given identical **source bytes, effective configuration, dependency lockfile, Node.js version, and YourSearch version** (ARCHITECTURE section 6.3).
  - `buildId` is the SHA-256 of the canonical manifest without its `buildId` field. The manifest includes every artifact's hash, adapter names and versions, engine, analyzer, and all output-affecting settings, so `buildId` changes exactly when published bytes change.
  - `inputFingerprint` (build report only) hashes the inputs named in the contract. Same `inputFingerprint` implies same `buildId`, and CI asserts it.
- **Trade-off:** two identifiers instead of one, and settings that don't change output don't change `buildId`. That is intended: runtimes care about output identity, and people debugging care about input attribution.
- **Tests:** the cross-platform matrix in ARCHITECTURE section 6.3 (file ordering, Unicode normalization, JSON serialization, path normalization, adapter output ordering, build identity) on Linux, macOS, and Windows.

## TD-22 Atomic Publication Through a Manifest Commit Point (Changed)

- **Context:** the first draft renamed a temporary directory onto `outDir`. That fails for a non-empty target on both POSIX (`ENOTEMPTY`) and Windows (`EPERM`/`EACCES`, also with open handles). A rename-aside sequence leaves a moment with no output at all.
- **Decision:** never replace the directory. Write content-hashed artifacts (immutable names), then atomically replace the single file `manifest.json`, which is the commit point. Garbage-collect unreferenced YourSearch artifacts afterwards, keeping one previous generation. A lock file prevents concurrent builds. Windows rename failures from open handles get bounded retries (ARCHITECTURE section 6.6).
- **Trade-offs:** `outDir` briefly holds both generations (bounded by GC). `outDir` should be dedicated to YourSearch, because only files matching the artifact name pattern are ever cleaned up. Durability after power loss is best effort on Windows, which has no directory fsync. Atomic visibility is guaranteed on all platforms.
- **Alternatives rejected:** directory swap through rename-aside (not atomic, breaks on open handles) and symlink swap (needs elevated privileges or Developer Mode on Windows, and many static-hosting deploy tools don't follow or preserve symlinks).
- **Tests:** platform-specific scenarios in ARCHITECTURE section 6.6.

## TD-23 Static-First Release Scope (Changed)

- **Decision:** the first usable release (v0.1) is the static product: Markdown, MDX, and JSON adapters, static artifacts, browser search in a Worker with main-thread fallback and clear loading, error, and retry states, the UI, and static deployment. PDF (M6), URL ingestion (M7), the server (M8), and hybrid execution (M9) come after v0.1 and don't block it.
- **Rationale:** the static path is the core value, and it has to be validated (relevance, determinism, loading limits, accessibility) before execution modes are added that depend on it. Hybrid policies (fallbacks, circuit breakers, cooldowns, stale-build handling) are designed in M9 with real data from v0.1.
- **Compatibility:** the seams stay (`ContentAdapter`, `SearchClient`, `buildId` in responses, the `partitions` array). No placeholder packages, options, or APIs are created for deferred features (ARCHITECTURE section 2.3).

## TD-24 M1 Implementation Decisions (Recorded at M1)

These choices were made while implementing `@yoursearch/core`. Each refines or deviates from the approved design and is listed here for review.

| # | Decision | Reason |
| --- | --- | --- |
| 1 | `buildIndex` sorts input by `id` itself (the design said input arrives sorted) | Determinism no longer depends on the caller. Tested with shuffled input. |
| 2 | Hashing, file naming, and `buildId` stay out of core. Core exports `assembleManifest` and `serializeManifest` instead. | Core has no crypto without Node or DOM APIs (invariant I1). The build pipeline (M2) hashes with `node:crypto`. |
| 3 | The internal engine interface is a builder plus a searcher; suggestions are computed in core | Keeps the engine contract minimal: return the complete match set. |
| 4 | `ContentAdapter`, `AdapterContext`, and `DocumentDraft` types move to M2 | They would be placeholder types with no consumer in M1 (no placeholder APIs rule). |
| 5 | Suggestions are normalized completions of the last term among documents matching the earlier terms and the filters (*superseded after the M1 review by the completion dictionary, TD-25*) | Uses only the engine's complete-match query. MiniSearch's `autoSuggest` would return mixed compound and sub-term phrases. |
| 6 | Out-of-range `limit` and `offset` raise `QUERY_INVALID` rather than clamping | Callers see their mistake. Matches SECURITY section 3.4. |
| 7 | `:` and `’` are tokenizer joiners (`node:fs`, `don’t`); `::` separates | Covers Node built-in specifiers without a special preserve rule. TD-07 updated. |
| 8 | Missing recency dates are stored as `null`, not a `-1` sentinel | Dates before 1970 must not collide with "no date". |
| 9 | ASCII fast paths in the analyzer, and sub-terms computed only when a matched term could be one of them (snippets) | Output-identical optimizations (all determinism snapshots unchanged) that made queries about 5x faster in the M1 benchmarks. |
| 10 | `bestHeading` keeps the approved ranking (coverage, then exact, then position) | The golden suite found one case where an IDF-weighted tie-break or stemming would pick a better heading (NL03). It is recorded as a known limitation, not silently changed. |

## TD-25 Type-ahead and Suggestion Performance (M1 Review)

**Profile** (Node.js CPU profile, synthetic 10k-document corpus, type-ahead prefixes such as `ze`, `ti`, `nix`):

| Area | Share of CPU time |
| --- | --- |
| MiniSearch prefix expansion and scoring (`termResults` 37%, `executeQuerySpec` 11%, posting lookups, result assembly) | ~70% |
| Garbage collection | ~7% |
| Core `suggest` candidate scan (matched terms of every hit) | ~4% |
| Core search pipeline: filters, facets, ranking signals, top-k, hydration | ~2-3% |
| Analyzer and snippets | ~1.5% |

**Finding.** Short prefixes expand to hundreds of terms (about 700-750 for 2-3 characters in the synthetic vocabulary) that together match nearly every document. With the approved semantics (complete match set, exact totals and facets, ARCHITECTURE section 7.2), the engine must score every posting of every expanded term. At 50k documents one such engine query takes 0.8-1.4 s on its own. Filters, facets, and the analyzer are not bottlenecks. Each keystroke also ran the same engine query twice, once for `search(q)` and once for `suggest(q)`.

**Implemented (output-identical):** a single-entry engine result cache keyed by the exact engine query. A cache-equivalence test asserts identical responses. In interleaved runs at 10k: suggestion p95 120-180 ms -> 19-37 ms, keystroke (search + suggest) p95 260-365 ms -> 160-280 ms, search p50 unchanged within noise. A two-entry cache was rejected: retaining two complete match sets raised garbage-collection cost and slowed `search`.

**Options measured but NOT implemented,** because each changes approved semantics:

| Option | Measured effect (10k unless noted) | Semantic change |
| --- | --- | --- |
| `query.prefixMinLength` 2 -> 3 | 2-character queries: p50 83 -> 0.1 ms, p95 156 -> 0.1 ms. 3-character prefixes are unaffected. | Two-character queries match whole terms only. Changes a ranking default. |
| Completion dictionary for `suggest`: sorted terms with document frequency, ranked by frequency | Single-term suggestions: p95 under 0.5 ms (10k and 50k). Deriving it while opening costs 0.4 s at 10k and 4.6 s at 50k, so it would have to be written at build time, which adds about 1% to index size. | Suggestions ranked by corpus frequency instead of the aggregated score of matching documents. Multi-term or filtered suggestions would still use the engine. |
| Cap prefix expansion at N completions | Expected to be weak. Under Zipf frequencies the few most frequent completions carry most postings, so a frequency-ranked cap keeps most of the cost. | Incomplete match sets for broad prefixes. |
| Approximate totals and facets for very broad queries (top-k only) | Not prototyped. This is the only option that bounds broad-prefix cost by k rather than by corpus size. | Contradicts the exact totals and facets of ARCHITECTURE section 7.2. |

**Decision (approved after the M1 review):**

- **Prefix expansion starts at 3 characters** (`query.prefixMinLength: 3`, default changed from 2). One- and two-character query terms still match whole tokens exactly, and fuzzy matching still starts at 4 characters. The value is recorded in the manifest, so an index built with another value keeps its behaviour. Tests: exact two-character terms, two-character partial prefixes (no expansion, even with `prefix: true`), three-character expansion, and an explicit `prefixMinLength: 2` index.
- **Build-time completion dictionary** (`packages/core/src/completion.ts`), separate from the engine abstraction. It is built from the analyzer's index terms in document-id and canonical field order, and stored in the partition file (`data.completions`) with its own `version` (1). The partition format version is now **2**, so older readers reject it. For each term it records the document frequency and a **field-weighted document frequency** (the sum over documents of the weights of the fields containing the term, rounded to 6 decimal places). Terms are unique and sorted by code point, and the dictionary is validated when the index is opened.
- **Suggestion behaviour:**
  - *Candidates:* the dictionary's completions of the last term (from 3 characters; shorter terms offer only the exact term), the best 32 in the order given under *Ties* below. Candidate generation is a binary search plus the prefix range, with no corpus scan.
  - *Single term, no filters:* candidates are ranked by field-weighted document frequency, with no engine query. **This changes final ordering** compared with M1, which aggregated the scores of matching documents. Golden suggestions SG12 (`str` -> `streams`, previously `stream`) and SG13 (`con` -> `config`, previously `configuration`) document the consequence.
  - *Earlier terms or filters:* unchanged relevance semantics. The documents matching all earlier terms (exact), one candidate, and the filters are scored by the engine, and each candidate's score is the sum of the rounded scores of the matching documents that contain it. Only the dictionary candidates are queried, using an internal OR of exact terms, instead of every completion of the prefix. A side-by-side check on the golden corpus produced the same constrained suggestions as the M1 algorithm.
  - *Ties (M1 closure):* suggestions are ordered by relevance score descending. That is the field-weighted document frequency for a single unfiltered term, and the summed document score otherwise. **Only between equal scores**, the completion needing fewer additional characters beyond the typed prefix comes first. All candidates share the typed prefix (and the earlier terms), so this means the shorter last term, counted in code points. Remaining ties keep the earlier deterministic order: document frequency descending, then term by code point, for single terms; text by code point when constrained. Completion length never reorders suggestions with different scores, and it does not replace relevance scoring. The dictionary data and format are unchanged, because the tie-breaker is applied at query time. `Suggestion.score` is comparable only within one response.
  - *Consequence for single unfiltered terms:* between equal weights, length now comes before document frequency. For example, `zebu` (weight 4, 1 document) now precedes `zebra` (weight 4, 4 documents). Suggestions with different weights, including SG12 and SG13, are unchanged.
- **Measured after implementation** (Node.js, synthetic corpus, warm p50/p95/p99 in ms; `benchmarks/results/2026-12-06-*`). Same-session A/B against `prefixMinLength: 2` at 10k: type-ahead search 13.0/189.8/222.2 -> 9.0/134.3/168.1, keystroke (search + suggest) 13.1/198.9/242.2 -> 9.4/135.8/172.7. Suggestions went from 8.9/276/595 (M1 review run, previous session) to 0.009/0.094/0.106. The remaining type-ahead tail comes from three-character prefixes, which still expand to hundreds of terms in this syllable-built vocabulary. Dictionary cost: 1k documents, 2.87 -> 3.23 MiB uncompressed (+12.5%, +0.09 MiB gzip); 10k, 27.07 -> 27.50 MiB (+1.6%, +0.12 MiB gzip). The earlier "about 1%" estimate holds only for larger corpora.
- **M1 closure rerun** (`benchmarks/results/2026-12-06-e95fff6-dirty-win32-node24-1k-10k-m1-closure.json`, with the tie-breaker; warm p50/p95/p99 in ms). At 10k:
  - suggestions: 0.013/0.163/0.257;
  - type-ahead search: 11.8/157.4/228.4;
  - keystroke: 12.3/155.4/319.0.

  The search path is unchanged since the run above, so the higher type-ahead tail (157 ms against 134 ms) is run-to-run variance on this machine, not a regression. Report core tail latency as a range, not a single number.
- **Not adopted:** approximate totals and facets (explicitly rejected; totals and facets stay exact), capped prefix expansion for search, and a multi-entry cache.
- **SG03 (`react que` -> `react query`), fixed in the M1 closure.** On the golden corpus only the react-query page matches `react` together with a completion of `que`. Every completion (`queries`, `query`, `queryclientprovider`, `queryfn`, `querykey`) therefore receives the same score, 665.513778. Code-point order used to put `queries` first. The approved tie-breaker puts `query` (2 additional characters) before `queries` (4). An earlier note attributed SG03 to `queries` scoring higher; measurement showed that the scores are equal. The tie-breaker's regression tests cover:
  - the SG03 order and its equal scores on the golden corpus;
  - the unchanged SG12 and SG13 top-5 orders;
  - equal-length candidates in code-point order, in both the single-term and constrained paths;
  - a longer completion with a higher score staying first;
  - a completion dictionary identical across repeated builds and input orders.
- **Performance scope (M1 closure).** No further changes to prefix matching, exact totals, facets, or search semantics to chase latency in M1.
  - **50 ms is a performance goal, not a guaranteed core-search SLA.** The 10k keystroke p95 is 136-155 ms in Node.js across runs, driven by three-character prefixes.
  - The synthetic **10k corpus is over both configured index budgets** (27.5 MiB raw against the 25 MiB `maxIndexRawBytes`; 7.52 MiB gzip against the 5 MiB `maxIndexTransferBytes`).
  - **50k is an unsupported stress test**, not a capacity claim.
  - **Browser-level performance is measured in M5** (reference desktop and mobile profiles, SECURITY_AND_PERFORMANCE section 5).
  - Considerations recorded for later milestones, not M1 work (IMPLEMENTATION_ROADMAP M3-M5):
    - Worker request cancellation and latest-wins scheduling: M3, browser runtime.
    - Input debouncing: M4, UI controller.
    - Browser keystroke latency against the 50 ms and 100 ms targets: M5, release gate.

## TD-26 M2 Implementation Decisions (Recorded at M2)

Choices made while implementing `@yoursearch/config`, `@yoursearch/adapters`, `@yoursearch/indexing`, and the `yoursearch` CLI. Each refines or deviates from the approved design. Items 1-3 were decided by the maintainer before implementation (2026-12-08). **All 20 were accepted with M2 (2026-12-10, PR #2).** Item 3 was resolved in M3 planning: no manifest format change (TD-28, M3-D1).

| # | Decision | Reason |
| --- | --- | --- |
| 1 | Code configs need the explicit `--allow-code-config` opt-in (TD-15 changed) | A config file must never execute merely because it exists. JSON stays the default, data-only format. |
| 2 | `ContentAdapter`, `AdapterContext`, `DocumentDraft`, `SafeFileSystem`, `DiagnosticLogger`, `AdapterDiagnostic`, `IngestionLimits`, `AdapterCapability`, and `SkipReason` are **type-only** exports of `@yoursearch/core` | An intentional M2 addition to the public API. Both `adapters` and `indexing` need them, and core is their only shared dependency (ARCHITECTURE section 3.1). No runtime export, algorithm, or manifest change: a test asserts core's runtime exports are unchanged, and a third-party adapter is compiled against the types. |
| 3 | `FileRef.gzipBytes` is **deferred to M3** (*resolved in TD-28: not added*) | No manifest format change in M2. The gzip budget is enforced at build time and reported in the publication report. |
| 4 | The adapter contract is minimal for v0.1: the only capability is `'filesystem'`, and `AdapterContext` has no `fetcher` or `cache` | No placeholder APIs (ARCHITECTURE section 2.3). The URL adapter adds them in M7. |
| 5 | `DiagnosticLogger` has two additions to the sketched info/warn/error: `invalid()` (a malformed document, handled by `onInvalid`) and `skip()` (a file excluded by a safety limit, with a reason code) | Adapters must report `INVALID`, `NOT_TEXT`, and `FILE_TOO_LARGE` exclusions so that the publication report can list them. |
| 6 | File discovery uses an in-house glob matcher and directory walker instead of `node:fs` `glob` (TD-17) | Confinement stays under our control: symbolic links are followed only inside the root, with cycle detection; dotfiles, `node_modules`, `outDir`, and `.yoursearch` are excluded; names are NFC; case and normalization collisions are errors; order is by code point. Supported syntax: `*`, `?`, `**`, `{a,b}`, `[...]`. No dependency. |
| 7 | Heading anchors are slugged in document order **including** the depth-1 heading that becomes the title, which is then removed (CONTENT_MODEL section 4.6 said to remove it first) | `rehype-slug` slugs every heading on the rendered page. Removing the title first would give a later `## Usage` the anchor `usage` where the site renders `usage-1`. |
| 8 | Inline code stays in the prose `content`. The `code` option (`field`/`content`/`drop`) applies to fenced code blocks (CONTENT_MODEL section 6.1 also moved inline code to `code`) | Removing inline code leaves broken sentences in snippets ("call  to clean up"). Identifiers in prose are still found through the code-aware analyzer. |
| 9 | Mapped JSON ids are prefixed with the source id: `map.id: 'slug'` gives `projects:my-slug`; unmapped records get `<sourceId>:<file key>#<pointer>` | CONTENT_MODEL section 4.1 is contradictory (rule 1 vs rule 2). Prefixing prevents collisions between sources. Markdown frontmatter `id` is still used as-is (rule 1). |
| 10 | Duplicate content (CONTENT_MODEL section 4.9) is compared on `title`, `description`, `content`, and `code`, not on `contentHash` | `contentHash` includes `url` (section 4.10), so it could never match "the same content under different URLs". `contentHash` is unchanged and still recorded. |
| 11 | Default source `root` is the common static prefix of the `include` patterns | `content/blog/**/*.md` gives the natural key `post`, not `content/blog/post`. An explicit `root` overrides it. |
| 12 | Hard ceilings (SECURITY section 3.1, limits marked "(capped)"): Markdown/MDX files 16 MiB, JSON files 160 MiB. Fixed per-field limits follow CONTENT_MODEL section 2.1; `contentChars` and `codeChars` are configurable | The design marks these limits as capped without values. Eight times the defaults leaves room for legitimate large files and still bounds memory. |
| 13 | `id`, `url`, and `type` over their limits make the document invalid (`LIMIT_EXCEEDED`) instead of being truncated | Truncating them would change identity or produce broken links. |
| 14 | Dates without an offset (`2026-03-14 10:00`) are read as UTC | Reading them as local time would make output depend on the build machine's time zone (ARCHITECTURE section 6.3). |
| 15 | `script`, `style`, `template`, `iframe`, and `noscript` are dropped in every form: raw HTML blocks, inline tags inside a paragraph, and JSX elements in MDX | Inline tags and JSX elements reach the walker as separate nodes or as components, so their text would otherwise be indexed (as plain text; nothing executes). |
| 16 | An unreadable previous `manifest.json` (Windows, held open without sharing) does not stop the build: the commit is retried as designed, and that build's GC keeps every existing artifact | Otherwise reading the old manifest failed before the commit retry could run. |
| 17 | The self-check runs on the **staged** generation, before anything in `outDir` changes | A broken build is never published, rather than detected after publishing. |
| 18 | `inspect` does not report the distinct-term count | Core exposes no term count publicly, and adding one would change the core API. Sizes, documents by type and source, the largest documents, and the loading tier are reported. |
| 19 | The Markdown and MDX parsers run without the mdast tree transforms the remark plugins register (with the pinned versions, only `remark-gfm`'s literal-autolink transform). Literal autolinks are still recognized by the tokenizer. | Found by the first M2 CI run. That transform walks the tree recursively, so a deeply nested document overflowed the stack at a depth that depends on the CPU architecture: the same file was indexed on x64 and rejected on macOS arm64, which breaks ARCHITECTURE section 6.3. Without it, parsing no longer recurses per nesting level, and depth is bounded only by `astDepth` (content below it is dropped with `AST_DEPTH_EXCEEDED`). Extraction flattens links to their text, so output is unchanged: the determinism report's `buildId`s are identical before and after. |
| 20 | `SafeFileSystem` canonicalizes its root with the native `realpath` itself instead of trusting the caller | Found by the first M2 CI run. A root given as `/var/...` on macOS (really `/private/var/...`) or as a Windows 8.3 short name (`C:\Users\RUNNER~1`) made every file appear outside the root, so programmatic builds through `resolveConfig` failed. `loadConfig` already passed a canonical root, so CLI builds were not affected. |

## TD-27 CI Validation Tiers (Temporary, Recorded 2026-12-10)

- **Context:** GitHub-hosted macOS runners repeatedly failed to start jobs ("not acquired by Runner of type hosted even after multiple attempts"). That blocked ordinary pull requests, although the same commit had already passed on macOS.
- **Decision:** CI runs at two tiers, from one workflow (`ci.yml` calling `ci-matrix.yml`):
  - **Partial** (ordinary pushes and pull requests): Linux and Windows x Node 22 and Node 24, with all checks (format, lint, typecheck, dependency boundaries, tests, determinism reports). No macOS job is created, and the cross-platform determinism comparison is reported as **skipped**. A partial run is never cross-platform validation.
  - **Full** (a manual run of the CI workflow, whose `full` input defaults to on): Linux, macOS, and Windows x Node 22 and Node 24, then the determinism comparison. That comparison first requires all six reports.
- **Policy:** a full run on the head commit is **required before milestone acceptance and before every release candidate**. Its checks attach to that commit, so they appear on the pull request. The I3 guarantee and the section 6.3 and section 6.6 platform tests (ARCHITECTURE) are proven only by full runs.
- **Branch protection:** if it is configured, require only the Linux and Windows `validate / test (...)` checks. Don't require the macOS checks: they don't exist in partial runs, so they would stay pending. Don't require `validate / cross-platform determinism` either: GitHub counts a skipped required check as passed.
- **Revisit:** return macOS to every pull request once hosted macOS capacity is reliable again.
- **As implemented (M3, step S11):** both tiers also run the browser-runtime checks on Linux only. The `validate / browsers (ubuntu-latest, Node 24)` job runs `pnpm test:e2e` in Chromium, Firefox, and WebKit, with the browser builds cached per Playwright version (TD-28 M3-D12, risk R9). The Linux Node 24 test job runs the bundle-size gate (`pnpm bundle-size`, gzip level 9), the authoritative measurement (TD-28 T5). The other test jobs upload their size reports for comparison and do not gate. If branch protection is configured, the browsers check can be required: it exists in both tiers.
- **Status:** adopted as the **temporary** CI policy at M2 acceptance (2026-12-10). It stays in force until the revisit condition above is met. Full macOS validation remains **mandatory** at every milestone acceptance and every release-candidate gate. TD-27 only removes it from ordinary pushes and pull requests.
- **Duplicate-run suppression confirmed** on `0ea77bd`, with PR #2 open:
  - Push run [48379079875](https://github.com/Mahipkaushal/yoursearch/actions/runs/48379079875): the gate job succeeded and `validate` was skipped.
  - Pull-request run [48379097205](https://github.com/Mahipkaushal/yoursearch/actions/runs/48379097205): ran the partial matrix (four test jobs, all passed), with the determinism comparison skipped as designed.

  The commit was validated by exactly one matrix.

## TD-28 M3 Browser Runtime Decisions (Approved in Planning, 2026-12-10)

- **Context:** M3 builds `@yoursearch/runtime-browser` and `examples/basic`. Before implementation, the maintainer reviewed the [M3 planning review](./reviews/M3_PLANNING_REVIEW.md) in three revisions and approved decisions M3-D1 to M3-D16 and trade-offs T1-T6 on 2026-12-10.
- **Status:** **implemented and accepted** (2026-12-12; full CI run [48860352666](https://github.com/Mahipkaushal/yoursearch/actions/runs/48860352666) on `800de7a`; merged to `main` by PR #4, merge commit `4994515`; S12 full run [48947483809](https://github.com/Mahipkaushal/yoursearch/actions/runs/48947483809) on `52862d6`). The clarifications and amendment approved during implementation are in the table below; the implementation deviations are under "As implemented (M3)" at the end of this record. ARCHITECTURE (section 3.2.1, section 3.6, section 5.2, section 6.5, section 7.1, section 8.1, section 9) and SECURITY_AND_PERFORMANCE (section 2.7, section 3.4, section 4.4, section 5) carry "As implemented (M3)" notes where they differ from the Task 0 sketch. The [M3 implementation report](./reviews/M3_IMPLEMENTATION_REPORT.md) has the complete per-step list, the test coverage, the browser limitations, and the acceptance evidence.
- **Scope boundaries:**
  - No change to core's source or public API (the only core addition is a test, M3-D1b).
  - No manifest format change.
  - No change to M2 packages.

| # | Decision | Reason |
| --- | --- | --- |
| M3-D1 | **No `FileRef.gzipBytes`.** `formatVersion` stays 1, unchanged. No client-side `maxIndexTransferBytes`. The compressed budget remains a build-time gate (`budgets.maxIndexTransferBytes`). The client enforces `maxIndexRawBytes` from the declared sizes before download and the exact sizes during download. | A build-time gzip size can't bound the actual transfer, which depends on the host's encoding. The raw limit is the real memory and parse-time bound. Gzip output length hasn't been shown to be identical across CPU architectures and Node versions, and `buildId` would depend on it. Closes TD-26 #3. |
| M3-D1b | Readers ignore unknown keys in `FileRef` and at the manifest top level; settings sections stay exact. Pinned by a core test, no core code change. | Current `parseManifest` already behaves this way, undocumented. Making it the rule lets future optional fields arrive without a format break. |
| M3-D2 | **Runtime-owned errors.** Core's `ErrorCode` and `YourSearchError` are unchanged. `runtime-browser` defines `SearchClientError` (`code`, `retryable`) with `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED`, `INTERNAL_ERROR`. Errors raised by core are re-created as the caller's `YourSearchError` at the executor boundary. Every client rejection is one of the two classes. `SearchClientError` does not extend `YourSearchError`. | Core stays free of browser transport semantics. `YourSearchError.code` is typed `ErrorCode`, so a subclass can't widen it without a core change. Callers distinguish errors by `code`. |
| M3-D3 | Artifacts resolve against the manifest's final URL. Every response (manifest after redirects, every artifact) must keep the configured manifest URL's origin, otherwise `INDEX_FETCH_FAILED` (not retryable). A cross-origin manifest is allowed with CORS. | Defense in depth on top of `parseManifest`'s bare-file-name rule; supports CDN-hosted indexes. |
| M3-D4 | SHA-256 through `crypto.subtle`; `integrity: 'unavailable'` in insecure contexts; exact byte length always enforced; no JS SHA-256; no option to skip verification. | Keeps TD-20; no use case for turning a safety check off. |
| M3-D5 | A transient chunk network error fails only that request. A chunk 404/410, size or hash mismatch, invalid UTF-8, or malformed chunk **invalidates the generation**: `ready -> error` (retryable). Every outstanding and queued request of that generation (suggestions included) rejects with the same error (T6). A single main-thread delivery point guarantees that no result from an invalidated generation reaches a caller. No automatic reload. | Fresh CI builds publish one generation, so long-lived tabs lose old chunks on deploy. A reload is the only consistent recovery, and generations never mix. |
| M3-D6 | Fall back to the main thread only for Worker-specific failures (no `Worker`, construction throws, `error` before `hello`, incompatible `hello`, unexpected failure before `ready`). Coded loading errors go to `error`. A crash after `ready` gives `WORKER_FAILED` (retryable). Optional `fallback` reason in the ready state. Full lifecycle contract (cases L1-L16): planning review section 6.5. No startup timeout unless browser tests show an engine that fires no `error` event. | Main-thread retries of fetch, size, integrity, or format failures would only repeat them. Fallbacks must be visible to developers. |
| M3-D7 | Strict latest-wins per lane (`search`, `suggest`), one engine slot, at most one pending request per lane. Superseded requests (queued or in flight) reject with `ABORTED`. The slot is released after core's synchronous engine phase. No cancel message. Caller signals reject immediately and are never forwarded to core. | A started engine query can't be interrupted. Dropping stale work before it starts and discarding late results gives every realistic guarantee. |
| M3-D8 | Protocol v1. Main->Worker: `init`, `search`, `suggest`. Worker->main: `hello`, `progress`, `ready`, `released`, `result`, `error`. `ready` is the only readiness signal. `ready` and `result` carry `buildId`. Main checks that every result's envelope `buildId` and response `buildId` equal the generation's `buildId` from `ready`, and treats a mismatch as a protocol violation. Core response types are unchanged. | Explicit readiness; results provably belong to the generation that produced them. |
| M3-D9 | A self-contained `worker.js` (esbuild), created by default from a relative `new URL('./worker.js', import.meta.url)`. The main-thread fallback is a code-split chunk loaded by dynamic `import()`. A standalone client build for pages without a bundler. | Core is downloaded once in the normal path; the same host code runs in both modes. |
| M3-D10 | Public options: `manifestUrl`, `worker` (`false` or a factory), `preload` (`'none'` default, `'eager'`, `'idle'`), `maxIndexRawBytes`, `docStoreCacheBytes`. The section 3.6 sketch's `integrity`, `maxIndexTransferBytes`, `fetch`, `'intent'`, and `worker: true` are removed. `preload()` never rejects. | Smallest useful API. "Intent" is a UI pattern (call `preload()` on focus), not something the runtime can detect. |
| M3-D11 | Bundle budgets, gzip bytes, **amended 2026-12-11** after the S7 measurement (first approved as 20,000 / 20,000 / 6,000 provisional): standalone Worker <= **22,000**; main-thread fallback chunk(s) including the engine <= **21,500** (T4); client initial load, meaning the entry plus every chunk it imports statically, <= **6,750**. These are M3 budgets, reviewed again at M5. One script with identical minification and gzip-9 settings locally and in CI; raw and gzip sizes reported separately. The CI run (Linux, Node 24) is authoritative (T5). An overrun stops work and needs a separate review and approval; budgets are never raised silently. | The plan assumed about 15,970 bytes gzip for core plus MiniSearch. S7 measured 16,583 for the part the host uses, plus about 5,000 of runtime code in the Worker. A focused optimization pass could not reach 20,000 without losing diagnostics. |
| M3-D12 | New dev dependencies `esbuild` and `@playwright/test` (exact pins, at least 7 days old), added when their steps start. An in-house fault-injecting static server. A Linux Playwright job (Chromium, Firefox, WebKit) and a bundle-size step in the partial CI tier. | TD-03 and TD-13 as designed. Real HTTP covers Worker-originated requests in every engine. |
| M3-D13 | Parity tests require full `SearchResponse` equality across Node, the main thread, and the Worker. | Stronger than the ARCHITECTURE section 9.1 minimum, which remains the contract. |
| M3-D14 | Load-phase User Timing marks only; no per-query marks and no public debug hook until M5. | Bounded timeline entries on long-lived pages. |
| M3-D15 | `examples/basic`: vanilla TypeScript compiled with `tsc`, standalone runtime files from the same origin, an index built by the workspace CLI, served by any static server, `preload()` on focus, text-node rendering only. | Proves I1 and I5 without a bundler. |
| M3-D16 | The manifest is always fetched with `cache: 'no-cache'`. On retry, artifacts that failed size or hash checks are refetched with `cache: 'reload'`. Browser manifest cap 1 MiB. | Mid-deploy recovery; a corrupt response cached under an immutable name must not fail forever. |

**Trade-offs (approved as recommended):**

| # | Outcome |
| --- | --- |
| T1 | Runtime cancellations are `SearchClientError('ABORTED')`. Caller signals are not forwarded to core. Unexpected exceptions become `INTERNAL_ERROR`. |
| T2 | Worker protocol violations fail closed: before `ready`, fall back to the main thread; after `ready`, `WORKER_FAILED`. Expected late messages for settled requests are dropped quietly. |
| T3 | No timeout for a load that stalls after `hello` (also possible on the main thread) in M3; revisit with M5 data. |
| T4 | The fallback budget covers only the chunks loaded because of fallback; the entry plus fallback sum is reported for information. |
| T5 | The CI bundle measurement is authoritative; local runs use the identical script and record any difference. |
| T6 | On generation invalidation, other outstanding requests reject with the same error as the failing request. |

**Tests and sequence:** the planning review's testing matrix (section 9) and steps S0-S12 (section 13) are the M3 plan. S0 is this record plus the documentation status corrections.

**Clarifications and amendments approved during implementation** (the planning review lists the same ones under "Clarifications and Amendments Approved During Implementation"; the other deviations reported per step are recorded with the M3 completion in S12). An amendment changes an approved decision and is marked as such:

| Date | Topic | Clarification |
| --- | --- | --- |
| 2026-12-10 | T-G1 vs M3-D7 | Strict latest-wins takes precedence. If S2 supersedes S, S settles immediately with `ABORTED`. When generation loss is reported afterwards, A and S2 receive `E`. The in-flight-suggestion and queued-request loss cases are tested separately. |
| 2026-12-10 | Worker `error.reloadPath` (M3-D8, M3-D16) | Optional. The Worker sets it only to an artifact path of its loaded manifest. The main thread validates the bare-file-name format and accepts it only for the current generation. A failure of either check is a protocol violation. The path is never used to build a URL. `ready` does not carry the artifact list. |
| 2026-12-10 | `REQUEST_NOT_CLONEABLE` (M3-D2, M3-D8) | A request is structured-cloned at dispatch, by `postMessage` on the Worker path and explicitly by the local executor. A request that cannot be cloned rejects only itself with this new, not retryable client code. The Worker is unaffected, the generation stays valid, and the engine slot is freed. Requests are never transformed to make them cloneable. |
| 2026-12-11 | Core `./errors` subpath (M3-D1, M3-D9, M3-D11) | Public API addition: `@yoursearch/core/errors` exports `YourSearchError` and `ErrorCode` from `dist/errors.js`, a module without imports. The class is the one the package root exports. The only core change is `package.json`. The runtime client imports core errors through it, so its initial load holds no core search code and no MiniSearch. A build-only alias was rejected. Budgets unchanged. |
| 2026-12-11 | **Amendment of M3-D11:** M3 bundle budgets | After the S7 measurement and the optimization pass (local esbuild 0.28.2, gzip 9: Worker 21,592, fallback 20,734, client initial 6,356 = entry 5,040 + shared chunk 1,316), the budgets are Worker 22,000, fallback 21,500, and client initial 6,750. The split client stays: no bundler switch, no separate fallback build (a single-file initial load would break error identity or replace esbuild). The overrun rule stays; any future overrun needs a separate review and approval. These are M3 budgets and are reviewed again at M5. |
| 2026-12-11 | S11 size gate (M3-D11, M3-D12, T5) | S11 runs the authoritative size check in Ubuntu CI with Node 24, on the actual generated files at gzip level 9. It reports whole-bundle sizes, never sums of per-module estimates, and records any difference between local and CI results. It adds the planned `dist/index.js` bundler-consumer measurement, or documents why it is excluded. Engine (core plus MiniSearch) and runtime contributions are reported separately, as diagnostics only. |

**As implemented (M3).** Deviations from the approved design, each approved at its step (tests and step scope are in the implementation report, section 5):

| # | Deviation | Reason |
| --- | --- | --- |
| 1 | `maxIndexRawBytes` also bounds each document-store chunk's declared size, checked when the manifest is read (`INDEX_TOO_LARGE`, not retryable) | Every download is pre-allocated from its declared size, so it needs a ceiling; failing at load beats a `ready` client whose searches fail on one chunk |
| 2 | Size options must be safe integers (rejects `NaN` and `Infinity`) | A `NaN` limit would silently disable a size check |
| 3 | A manifest that is not valid UTF-8 is a retryable `INDEX_FETCH_FAILED`, like non-JSON; credentials in `manifestUrl` throw `TypeError` | Same causes as non-JSON (fallback pages, truncation); `fetch` refuses credentials anyway |
| 4 | A chunk redirected to another origin fails that request (`INDEX_FETCH_FAILED`, not retryable) without invalidating the generation | Not in M3-D5's list of generation-loss signals |
| 5 | Reload paths accumulate for the client's lifetime | A chunk that failed in one generation may be fetched lazily in a later one |
| 6 | Loading progress is throttled (every min(256 KiB, 5 %), on a total change, at completion) and never decreases across a fallback restart | Bounded notifications; no visible regression when the main thread restarts the load |
| 7 | Protocol checks stricter than section 6.5, all fail-closed: a `reloadPath` on a non-ending request error, `totalBytes` changing mid-load, `hello` after `ready` | T2 |
| 8 | Worker `error` events are not suppressed, so browsers still log Worker errors | Diagnostics for developers |
| 9 | No separate WebWorker tsconfig; `RUNTIME` is generated from `package.json` at build time | The Worker entry uses only members the DOM global has; one source for the version |
| 10 | The client's bundler-consumer initial load (`dist/index.js` bundled in memory with the fixed settings) is measured and held to the client budget | The S11 gate's option "measure", taken; 6,359 at acceptance |
| 11 | `examples/basic` ships a dependency-free static server, and T-E2 uses a stricter CSP than T-W5 | The example runs without other tools; the stricter policy proves more |

## TD-29 M4 Search UI Decisions (Approved in Planning, 2026-12-12)

- **Context:** M4 builds `@yoursearch/ui` (framework-free controller, React bindings, components, CSS) and `examples/documentation` on the public `SearchClient` of M3. The maintainer reviewed the [M4 planning review](./reviews/M4_PLANNING_REVIEW.md) (revision 1) on 2026-12-12. Decisions M4-D1 to M4-D22 were **approved in principle with qualifications**, and seven planning revisions were required. Revision 2 of the review applies them.
- **Status:** **accepted 2026-12-23** (CI: push run [51127816444](https://github.com/Mahipkaushal/yoursearch/actions/runs/51127816444) (partial tier) and full run [51130736619](https://github.com/Mahipkaushal/yoursearch/actions/runs/51130736619) (attempt 3), both green on `1c6fd61`; merged to `main` by PR #6, merge commit `166270d`, 2026-12-23). The history below is kept as it was recorded; the sentences of this paragraph describe the state at acceptance. Work happens on branch `milestone/m4-ui`, created from `origin/main` at `c6be87f`. The review's section 11 test plan and section 13 steps S0-S11 are the plan, and every step stops for approval. Steps S0-S9 are committed (`4c1dde0` to `8af0f15`, plus the typography cleanup `ad96514`); S11 is committed (`ab493ef`: [M4 implementation report](./reviews/M4_IMPLEMENTATION_REPORT.md), [manual checklist](./reviews/M4_MANUAL_ACCESSIBILITY_CHECKLIST.md)). After S11, the [automated acceptance review](./reviews/M4_AUTOMATED_ACCEPTANCE_REVIEW.md) found F-1 to F-12; F-2 and F-3 are fixed (below, "After S11", committed `e120a7f`). The manual run in NVDA with Firefox found M-3, M-4, and M-5 partial; their fixes are below ("After S11, manual findings"), committed with F-13 in `b80fb68` (M-5 needed documentation only), and F-14 followed in `1c6fd61`. At acceptance, TD-30 had deferred the manual screen-reader validation and the announcement delay (criterion 4) and F-1 (Firefox browser tests time out under parallel load; documented separately); the CI runs after the single push (S10, criterion 12) passed.
- **Scope boundaries (M4-D2):**
  - No change to `@yoursearch/core`, `@yoursearch/runtime-browser`, the manifest format, the CLI, the M3 bundle budgets, or the CI workflow files.
  - The UI consumes only the public `SearchClient` interface. It does not index, rank, process queries, hydrate documents, schedule requests, or manage Workers.

| # | Decision | Reason |
| --- | --- | --- |
| M4-D1 | One package `@yoursearch/ui` with the subpaths `./controller`, `./react`, `./styles.css`, `./base.css`; no root export | ARCHITECTURE section 2.3: split only when a second binding exists. Subpaths keep React out of controller-only imports |
| M4-D2 | Scope boundary above | Every M3 API finding has an answer on the UI side (review section 2.10) |
| M4-D3 | `@yoursearch/core` as a dependency (types only); `@yoursearch/runtime-browser` as a peer; `react` as an optional peer; no `react-dom` peer. **Condition:** the generated declaration imports and pnpm's behaviour are verified before the manifest entries are final | The application already owns the runtime version; one copy; no runtime import of either package from `ui` |
| M4-D4 | React peer range `^18.3 \|\| ^19` (TD-12 unchanged), written against the 18.3 API subset; **a reduced React 18.3 Playwright lane is required** | No untested support claim |
| M4-D5 | One controller per client per active search session; the components of one provider share it. A concurrent independent session needs its own client | The runtime's latest-wins lanes belong to the client, not to the caller |
| M4-D6 | Controller lifecycle: pure construction; `connect(client)` returns a reversible disconnect; `dispose()` is final; the controller never creates or destroys clients. **Revised:** request records separate completed results from live, cancelled, failed, or aborted requests; dedupe applies only to completed or live keys, so reconnecting to the same client re-sends an interrupted key; the connect search runs in a microtask that disconnect cancels. `useSearchClient(factory)` creates its client in an effect with no dependencies, ignores later factory identities (an inline factory never recreates the client), and destroys exactly its own client in the matching cleanup, StrictMode replay included | Server-rendering safety; StrictMode effect replay; an interrupted search must never be suppressed by dedupe |
| M4-D7 | The controller owns query state; no controlled `value` prop; `initialQuery`, `onQueryChange`, and an imperative `setQuery` | One source of truth |
| M4-D8 | Manual result selection (APG "list autocomplete with manual selection") | No option is active until the user moves to it |
| M4-D9 | Listbox options are non-interactive: no anchors or other focusable or interactive descendants. Selection by a primary-button `click` or Enter, with `ctrlKey`, `metaKey`, and `shiftKey`; the default opens a new tab with Ctrl/Cmd and otherwise navigates. **Revised: no middle-click or `auxclick` handling in M4** | `option` has presentational children (axe `nested-interactive`); `SelectionModifiers` carries no button information |
| M4-D10 | Suggestions (`client.suggest`) are not used by the M4 UI | Not among the planned components; avoids competing for the engine slot |
| M4-D11 | Load-more pagination (append) within core's limits (`maxOffset` option, default 500) | The existing `limit` and `offset` API |
| M4-D12 | Facets are opt-in (`facets` option, default false); the filter UI is built from response facets and appears after a query | Counting costs time linear in the matches; an empty query matches nothing |
| M4-D13 | Trailing debounce of **120 ms, provisional** (tuned with M5 data); none for filters, submit, retry, load more, or connect; dedupe by an NFC-trimmed key | SECURITY_AND_PERFORMANCE section 3.4; TD-25 |
| M4-D14 | Plain CSS in `@layer yoursearch.base` and `yoursearch.theme`; `base.css` and `styles.css`; `--ys-*` custom properties; dark mode through `prefers-color-scheme` and `data-ys-theme`; no inline styles; no Tailwind | TD-12; strict CSP and server rendering |
| M4-D15 | Native `<dialog>` with `showModal()`, explicit focus restoration, the Ctrl/Cmd+K shortcut; no single-character shortcut | Native modality without a focus-trap library or portal; WCAG 2.1.4 does not apply |
| M4-D16 | New development dependencies: React and `react-dom`, `@types/react`, `@types/react-dom`, `@axe-core/playwright` (axe-core is MPL-2.0; development only, license confirmed at admission), optionally `eslint-plugin-react-hooks`; Vite 8.4.0 (already locked) for the example, `@vitejs/plugin-react` only if needed. No jsdom and no Testing Library (TD-13). Exact versions are chosen at their steps under TD-02 | Real-browser component tests; dependency admission policy |
| M4-D17 | React is permitted as a dependency of private examples. Among published packages, only `ui` may depend on React, and only as a peer (ARCHITECTURE section 3.1 rule 5; `scripts/check-deps.ts` rule 2 changes when the example is created, step S8) | `examples/documentation` is a React application |
| M4-D18 | The documentation example copies `docs/*.md` (not `docs/reviews/`) and the package READMEs into a gitignored folder at build time; it adds self-authored MDX guides and a JSON error-code reference | Configured paths are confined to the config's directory |
| M4-D19 | A constrained, in-example mdast-to-React renderer using the already pinned unified packages and `github-slugger`. Every node type is supported or has a defined fallback, with a build warning; negative fixtures for unsupported Markdown and MDX constructs | No new dependency, no HTML strings, anchors that match the index |
| M4-D20 | UI bundle sizes are **measured only** (step S7, the M3 settings). **No UI budget is approved**; a proposal follows the measurement and needs its own approval. Calibration of all budgets stays at M5 | The M3 precedent: measure before budgeting |
| M4-D21 | A small History API router in the example, per-route HTML shells, served at `/`. Deployment base-path support and host deployment stay in M5 | No router dependency; deployment is M5 scope |
| M4-D22 | The `ui` Playwright code reuses `packages/runtime-browser/e2e/server.ts` (the fault-injecting server) by relative path, **for tests only** | No refactor of M3 test code |

**As implemented (M4, step S4): React dependencies** (M4-D3, M4-D4, M4-D16; dependency admission policy):

- **`@yoursearch/ui`:** `react` is an optional peer dependency (`^18.3 || ^19`). There is no `react-dom` peer.
- **`@yoursearch/ui` development dependencies:** `react` 19.3.1, `react-dom` 19.3.1, `@types/react` 19.3.3, and `@types/react-dom` 19.3.0.
- **Transitive packages:** `scheduler` 0.28.0 and `csstype` 3.2.4.
- **Pins and licences:** every version is an exact pin, at least 7 days old when chosen. Every package is MIT, and none has an install script.
- **React 18.3 lane (R-15):**
  - **Source:** a test-only private workspace project, `packages/ui/e2e/react-18`, with `react` 18.3.1 and `react-dom` 18.3.1. It also brings in `scheduler` 0.23.2, `loose-envify` 1.4.0, and `js-tokens` 4.0.0, all MIT.
  - **Why a separate project:** npm aliases next to React 19 (`react-18: npm:react@18.3.1`) fail `strictPeerDependencies`, because the aliased `react-dom` 18 resolves its `react` peer to React 19.
  - **Bundling:** the harness is bundled twice. In the React 18.3 bundle, an esbuild resolve plugin takes `react` and `react-dom` from the lane project. Each bundle is checked to contain one React version, and each test checks `React.version`.
- **Not added:** `eslint-plugin-react-hooks`, which M4-D16 made optional. Version 7.1.1 brings in `@babel/core`, `hermes-parser`, and `zod-validation-error`. Instead:
  - ESLint bans the React 19-only APIs and `react-dom` in `src/react`.
  - Review covers the hook rules.
  - R-10 and R-16 test the hook contracts in both React lanes.

**As implemented (M4, step S6): accessibility test dependency** (M4-D16; dependency admission policy):

- **Root development dependency:** `@axe-core/playwright` 4.14.1, an exact pin released 2026-11-24.
- **Transitive package:** `axe-core` 4.14.1, released 2026-11-16. Its `playwright-core` peer resolves to the copy `@playwright/test` 1.65.2 already brings, so the lockfile gains two packages.
- **Licence confirmed: MPL-2.0** for both. That suits a development-only test tool, and nothing from them reaches a published package. MPL-2.0 is outside the permissive list, which applies to runtime dependencies.
- **Install scripts:** none. The only lifecycle script, `@axe-core/playwright`'s `prepare`, runs only in its own repository, never on install.
- **Use:** the `ui` Playwright suite (A-1, and the axe part of R-17). Zero axe violations remain necessary but not sufficient (revision 2).

**As implemented (M4, step S7): packaging and measured size** (M4-D3, M4-D20):

- **Exports:** `./controller`, `./react`, `./styles.css`, `./base.css`, and `./package.json`, with no root export. `sideEffects` is `["**/*.css"]`.
- **Build:** `pnpm build` and `pnpm bundle-size` run `scripts/build-ui.ts` after tsc and the runtime script. It:
  - writes `dist/base.css` and `dist/styles.css`;
  - scans `dist/` and its bundles (section 10.4);
  - writes `dist/bundle-size-report.json`.
- **Settings:** it measures with the M3 settings (`BUNDLE_SETTINGS`, `GZIP_LEVEL`), imported from `scripts/build-runtime-browser.ts`, which is unchanged.
- **Measured** (esbuild 0.28.2, gzip level 9; raw / gzip bytes):

  | Bundle | Raw | Gzip |
  | --- | --- | --- |
  | `ui/controller` | 15,854 | 5,235 |
  | `ui/react`, with the controller, React external | 27,687 | 9,387 |
  | First load: `ui/react` and the runtime's initial load, React external | 46,289 | 15,351 |
  | `styles.css` | 15,082 | 3,743 |
  | `base.css` | 3,135 | 1,202 |

  The controller's `controller.js` is about half of `ui/react`.
- **No budget is approved.** Per M4-D20 the measurement is reported and never gated. Any provisional budget needs a separate approval. Calibration of all budgets is M5.

**As implemented (M4, step S8): `examples/documentation`, static site** (M4-D17, M4-D18, M4-D19, M4-D21):

- **Dependencies** (all exact pins already in the lockfile; the lockfile gains only the example's importer entry, and no package):
  - `react` and `react-dom` 19.3.1;
  - `@yoursearch/ui`;
  - development dependencies:
    - `yoursearch` (the CLI) and `vite` 8.4.0;
    - `@types/react` 19.3.3 and `@types/react-dom` 19.3.0;
    - the adapters' parsers at their versions: `unified` 11.0.5, `remark-parse` 11.0.0, `remark-gfm` 4.0.1, `remark-frontmatter` 5.0.0, `remark-mdx` 3.1.1, `github-slugger` 2.0.0.

  No Vite plugin: Vite transforms the TSX itself.
- **check-deps:**
  - rule 2 now accepts React in private packages under `examples/` only (M4-D17);
  - the example's allowed workspace dependencies are the browser runtime and `ui`;
  - its `src/` may not import Node built-ins.
- **ESLint:** `examples/documentation/src` bans Node, HTML parsing, `dangerouslySetInnerHTML`, and evaluated code.
- **Content (M4-D18):** the six design documents and seven package READMEs are copied, byte for byte, into the gitignored `content/generated/`. `sources.json` records each original path, so relative links resolve from the original location.
- **Pages (M4-D19):** routes come from the URL patterns of the config the CLI uses, so every search result has a page. The renderer contract of review section 9.5 is enforced as a closed node set, with build warnings for every fallback.
- **Anchor parity:** the parity with the index is tested on the real content (197 anchors) and on the negative fixtures (DOC-2N).
- **Routing (M4-D21):** routing uses the History API with route shells, and the site is served at `/`. The Playwright suite joins `pnpm test:e2e` in this step, because DOC-9 runs here.

**As implemented (M4, step S9): search on `examples/documentation`** (review section 9.6, M4-D22):

- **Dependencies:**
  - `@yoursearch/runtime-browser` (workspace) joins the example's dependencies. It is the `ui` peer that the example creates its client with.
  - **Styling (maintainer request):** `tailwindcss` 4.3.5, `@tailwindcss/vite` 4.3.5 (Vite peer `^5.2 || ^6 || ^7 || ^8`), and `@tailwindcss/typography` 0.5.20, as example development dependencies. All are MIT and exact pins, at least 7 days old (released 2026-11-06 and 2026-06-08). This is the "Tailwind only in examples" that TD-12 allows; the `ui` package stays plain CSS.
  - **Transitive packages:** `@tailwindcss/node` and `@tailwindcss/oxide` (its native compiler comes as per-platform optional packages), `jiti`, `enhanced-resolve`, `graceful-fs` (ISC), `tapable`, `@jridgewell/remapping`, `postcss-selector-parser`, `cssesc`, and `util-deprecate`. All are MIT unless noted. None has an install script. `jiti` is an optional peer of Vite and ESLint, so their lockfile entries gain a `(jiti@2.7.0)` suffix, with unchanged versions.
  - **Not chosen:** a component library such as shadcn/ui (Radix). The example exists to show the `ui` components, which a library would duplicate (dialog, buttons, inputs), and it would add runtime packages.
- **Layer order:** the site declares `@layer theme, base, yoursearch, components, utilities`, so Tailwind's reset comes before the `ui` layers.
- **Diagrams (maintainer request; changes review section 9.5, which kept Mermaid as code):** the 12 Mermaid diagrams of the documents are drawn at build time into static SVG images, one per color scheme, and shown with `<img>`, with zoom and a full-screen dialog.
  - **Why at build time:** Mermaid in the page inserts SVG as an HTML string and needs inline styles, which the example's no-HTML-strings rule and the strict CSP forbid. An image is its own document: its styles apply, its scripts never run, and the page needs only `img-src 'self'` (checked in Chromium, Firefox, and WebKit).
  - **Dependencies:** `mermaid` 12.4.1 (MIT, released 2026-12-01), an example development dependency, loaded only into Playwright's headless Chromium at build time; nothing of it reaches `dist/` but the images. `@playwright/test` 1.65.2 (already the root's) is declared for the build script. Mermaid adds 115 packages: MIT (66), ISC (33), BSD-3-Clause (6), Apache-2.0 (6, `chevrotain`), `dompurify` (MPL-2.0 OR Apache-2.0), `robust-predicates` (Unlicense), `khroma` (MIT, stated in its license file only), and `elkjs` (EPL-2.0 OR GPL-3.0-or-later). The last is outside the permissive list, which applies to runtime dependencies; this is a build-time tool of a private example. None has an install script.
  - **Build requirement:** the site build needs Chromium (`pnpm exec playwright install chromium`). Without it, the build warns and uncached diagrams stay code. Images are cached in `public/diagrams/` (gitignored) by a hash of the source and the settings.
  - **Accessibility:** the Mermaid source, in a disclosure below each image, is the text alternative. The controls are labelled buttons, the zoom level is announced politely, a wide diagram scrolls in a focusable region, and the full-screen dialog returns focus to its button.
  - **Content fix:** `docs/PRODUCT_VISION.md` had a Mermaid syntax error (`G -. after v0.1 .-> H`: the `.` in "v0.1" ends the dotted-edge label), so the diagram failed to render anywhere, GitHub included. It now uses the equivalent `G -.->|"after v0.1"| H`.
- **Integration:**
  - a `SearchDialog` in the header, with filters for `type` and `metadata.package`;
  - `useSearchClient` with the default `preload: 'none'`; the trigger starts loading on focus or hover;
  - `onSelect` through the site's router, then focus on the result's heading;
  - a custom theme (`src/theme.css`): brand tokens, a `.ys-result-heading` class-hook rule, and a type badge through `renderResult`;
  - a System, Light, or Dark choice that sets `data-ys-theme` on the root element.
- **Worker under Vite (R4):** the production build emits the runtime's Worker as its own same-origin asset. DOC-6 shows `execution: 'worker'` under the strict CSP. The Vite dev server's Worker path is not checked. *Updated 2026-12-27 (M5 S4):* it is now. With Vite 8.4.0 and its default configuration, `vite dev` runs the search in the Worker, for the packages installed from their tarballs.
- **Fault switch (M4-D22):** `serve.ts --faults`. A request with `?fault=index-404` makes the next request for a partition's index file answer 404, once. It is off by default, and only the tests and the manual checklist use it.
- **`ui` change, `base.css`:** the dialog sets `margin-inline: auto` itself. It relied on the browser's default `margin: auto` for `<dialog>`, which CSS resets (Tailwind's included) remove, and the dialog then sat at the left edge. Gzip: `base.css` 1,202 to 1,258 bytes, `styles.css` 3,743 to 3,797 bytes (measurement only).
- **`ui` change, focus:** on close, `SearchDialog` returns focus to the opener only when focus is lost (on the body) or still in the dialog. Before, the dialog's `close` event, which comes after the commit that closes it, took focus back from an application that had already moved it (review section 8.3: after a selection, focus is the application's job). A new R-2 test covers it. `ui/react` gzip: 9,387 to 9,409 bytes (measurement only).
- **Site change:** each sidebar group is a heading and a list instead of a named `section`. A region landmark per group was noise inside the navigation landmark, and the home page, which renders the list twice, duplicated its ids. The named sections also triggered a crash of Firefox's page process (Playwright 1.65.2's Firefox) under axe and Playwright's role queries; a static copy of the same markup does not crash, and the cause was not reduced further.

**As implemented (M4, step S11): diagnostics and acceptance preparation:**

- **550-option diagnostic** (`packages/ui/e2e/diagnostics.spec.ts`, Chromium, non-gating; review sections 12.4 and 12.5): a 560-document index at `/search-large/`, page size 50, loaded up to 550 options with highlights. Each "load more" re-renders exactly the 50 new option rows (memoized rows stay), and takes 19 to 77 ms from click to painted rows, Worker search included, with no growth across the list (three runs, development machine). ArrowDown at 550 options re-renders 1 or 2 rows. **No virtualization is needed in M4.**
- **Sizes at the end of M4** (measurement only): `ui/controller` 5,235, `ui/react` 9,409, first load 15,374, `styles.css` 3,797, `base.css` 1,258 gzip bytes. The M3 runtime bundles are byte-for-byte unchanged (Worker 21,592, client initial 6,356, fallback 20,734, consumer initial 6,359).
- **Protected packages (M4-D2):** the only changes to core, the runtime, the CLI, config, indexing, and the adapters are comments and test names, from the maintainer-requested typography cleanup (`ad96514`). No source behaviour, API, manifest, bundle, or CI workflow changed.
- **Manual checklist:** `docs/reviews/M4_MANUAL_ACCESSIBILITY_CHECKLIST.md` (M-1 to M-9, plus M-10 to M-12 for the documentation site's diagrams and theme choice), to be run by the maintainer and recorded in the pull request.

**As implemented (M4, after S11): fixes from the automated acceptance review** (2026-12-22; [review](./reviews/M4_AUTOMATED_ACCEPTANCE_REVIEW.md) sections 4 and 9):

- **F-2, the results list scrolls, not the panel (`ui` change, `base.css`):**
  - **Problem:** with a filter that leaves more results than fit and no "Load more" button (for example "worker" with "Design document"), the results panel scrolled with nothing focusable in it. axe reports such a panel as `scrollable-region-focusable` (serious, WCAG 2.1.1) in all three engines and both schemes. A-1 and DOC-8 missed it: their scrolling states always had "Load more" inside the panel.
  - **Decision:** the panel is a flex column, and the listbox is the element that shrinks and scrolls. The messages and buttons below the list (no results, error, Try again, Load more) stay in view. The panel scrolls only if those alone are taller than its maximum height.
  - **Why:** the options are operable by keyboard through the combobox (arrow keys move `aria-activedescendant`, and the active option is scrolled into view), so a new Tab stop would only add noise. When the listbox itself is the scroll container, it is the popup the combobox controls (`aria-controls`), which axe exempts from the rule for that reason. The WAI-ARIA Authoring Practices combobox examples use the same layout. Rejected: a focusable panel (an extra Tab stop with no name of its own; Firefox already adds one, F-10) and recording the violation as an exception (every page that uses the default styles would carry it).
  - **Correction (2026-12-22):** the fix did add a Tab stop in two engines. When the listbox scrolls, Chromium 159 and Firefox 159 make it keyboard-focusable (Tab order: Clear filters, the listbox, Close); WebKit 27.2 does not. On it, the arrow keys scroll the list instead of moving the active option, and no option can be chosen. This is product defect F-13 (TD-30), **resolved 2026-12-22**: the listbox has `tabIndex={-1}` (out of the Tab order, still focusable from script); Tab-order tests cover short and scrolling lists, in the dialog and inline, in three engines.
  - **Rule for restyling pages:** keep the listbox as the scroll container (the `ui` README says so).
  - **Tests:** A-1 "every result loaded" (dialog and inline, 50 results on one page, both schemes, three engines) and a DOC-8 state with the list scrolling. The `ui` harness's dialog scenario takes `pageSize`. The old `base.css` fails the new A-1 test.
  - **Size** (measurement only, M4-D20; the built CSS keeps its comments): `base.css` 1,258 to 1,466 and `styles.css` 3,797 to 3,995 gzip bytes. `ui/controller` and `ui/react` are unchanged, and so are the M3 runtime bundles.
- **F-3, the documentation site at 320 CSS px (site change, WCAG 1.4.10):**
  - **Problem:** every page scrolled sideways at a 320 px viewport (21 to 119 px): the header was wider than the viewport, and long unbroken words (package names in the package pages' headings, paths in inline code, links, and quoted text) did not wrap. The search dialog itself was fine (R-14).
  - **Decision:** below 26rem (416 px) the header's "YourSearch" wordmark is visually hidden (`sr-only`), so the logo, Search, and Theme fit; the link keeps "YourSearch" as its accessible name. The article sets `overflow-wrap: break-word`, so a word longer than the line breaks.
  - **Why `break-word`:** unlike `anywhere`, it does not change min-content sizes, so table columns keep their widths (a wide table scrolls in its own region) and code blocks keep `white-space: pre`. Rejected: hiding Search or Theme on narrow screens (both are needed there), and per-element rules (the causes were spread over headings, code, links, and quotes).
  - **Tests:** `site.spec.ts` checks, at 320 by 640, the header, a long heading, and long inline code in three engines, and every page in Chromium. A failure names the text and elements that stick out. The old files fail 34 of 34 per-page tests and the header test.
- **F-1 stays open:** in `pnpm test:e2e`, three Firefox `diagrams.spec.ts` tests time out with four workers on the development machine, and pass with one worker. The tests are not skipped, weakened, or retried. F-1 is documented separately (implementation report section 10.1): if it is confirmed to affect only the documentation site's diagram tests, it does not automatically block product acceptance (maintainer, 2026-12-22).
- **Manual validation** (maintainer, 2026-12-22, NVDA with Firefox on Windows only): M-1, M-2, and M-6 to M-12 passed; M-3, M-4, and M-5 passed only in part (checklist findings 1 to 3; see the next section). NVDA with Chrome and VoiceOver with Safari have not been run.

**As implemented (M4, after S11): manual findings M-3, M-4, and M-5** (2026-12-22; committed in `b80fb68`; [checklist](./reviews/M4_MANUAL_ACCESSIBILITY_CHECKLIST.md) section 5):

- **M-3, result rows (`ui` change; changes the `renderResult` API):**
  - **Problem:** NVDA with Firefox announced the active option's title but not its position ("2 of 12"). The option's accessible name was its whole text (title, type, heading, snippet; 182 to 211 characters measured), and NVDA speaks the position after the name, so the next arrow press cut it off. `aria-posinset` and `aria-setsize` were present.
  - **First design, rejected by axe:** name the option by its title (`aria-labelledby`) and describe it by the rest (`aria-describedby`). That fails axe `label-content-name-mismatch` (WCAG 2.5.3 label in name, ACT 2ee8b8, serious) in every result state: an option named by `aria-labelledby` must contain all its visible text in its name. Hiding the other parts with `aria-hidden` does not change that, because the rule checks visible text.
  - **Decision (maintainer):** restructure the row. Each result is `li.ys-result` (`role="presentation"`) holding the option (`.ys-result-option`, `role="option"`, same id, `aria-selected`, `aria-posinset`, `aria-setsize`) with the title only, and the details beside it (`.ys-result-details`, `aria-hidden="true"`, referenced by the option's `aria-describedby`). The option's name is its visible text, so WCAG 2.5.3 holds without an exception; the details stay visible and are read as the description. A click anywhere on the row selects.
  - **API:** `renderResult(result, { index, active })` returns `{ title, details? }` (type `ResultContent`) instead of the option's content. The selected-state hook is `.ys-result[data-ys-active]` on the row (it was `.ys-result[aria-selected="true"]`, which is now on the option). The package is unreleased (0.0.0), so there is no migration path to keep.
  - **Trade-off:** in NVDA's browse mode the details are not read as text of the list; they are read as the option's description when it becomes active.
  - **Rejected:** the name from content with hidden details and no `aria-labelledby` (it avoids the axe rule without meeting WCAG 2.5.3's intent), keeping the old name (the finding stays), and an axe exception (contradicts the zero-violations criterion).
  - **Tests:** option names, descriptions, position, the row structure, and a click on the details (`ui`, four projects including React 18.3); the site's option name and description; the A-2 snapshots; the B-4 consumer. Mutation: details moved back into the option fail the M-3 test (axe does not catch that variant, because without `aria-labelledby` its rule does not apply).
- **M-4, the selection waits for the page (site change only):**
  - **Problem:** NVDA kept reading the previously selected result instead of the destination heading. Traced in all three engines: the selection closed the dialog at once, `dialog.close()` returned focus to the Search button, and the heading got focus only after the page's data loaded and the page rendered (about 0.7 s in Firefox, 1.6 s in WebKit). The NVDA log of the run shows two freezes of about 0.76 s and one failed focus report in Firefox.
  - **Decision (maintainer):** keep the dialog open while the destination's data loads (on selection, no preloading while arrowing); then, in one task, close the dialog and render the prepared page, which focuses its heading. `SearchDialog` is controlled by the site: its close request on a selection is deferred by a microtask, because it comes before `onSelect` in the same call.
  - **No stop on the Search button:** `close()` returns focus to the opener in all three engines, even after the page blurred the input; it does not when the opener is inert. The site makes the trigger (`.ys-dialog-trigger`) inert while it closes the dialog, then removes `inert`. If the page moves focus nowhere, `SearchDialog` still returns it to the trigger on the `close` event.
  - **WebKit (27.2):** `focus()` on the new page right after the modal dialog closes fails without an error until the next style update; the site forces one before rendering the page.
  - **Failure and cancel:** a page that fails to load is still navigated to, with its error heading focused (the user is not left in the dialog). Escape, Close, or the backdrop while it loads cancel the navigation; focus returns to the Search button.
  - **Call-order contract:** for a selection without Ctrl or Cmd, `SearchDialog` asks to close (`onOpenChange(false)`) in the same synchronous call as `onSelect`; the `ui` package calls it just before `onSelect`. The site decides in a microtask, after both. The DOC-3 selection tests fail if the contract changes. The reverse order is not reachable with the `ui` package, so it is reasoned about, not tested.
  - **Sequencing (revised 2026-12-22):** the `selecting` flag that marks the dialog's close request as the selection's is cleared two microtasks after `onSelect`, still within the task. It cannot stay set: it does not depend on the close request arriving (one that never came would have left it set and swallowed the next Escape), nor on what happens next (Escape, Close, a cancelled or failed navigation). Tests: the selection, a failed page, and Escape while loading, in three engines. A timer was rejected: Chromium runs input events before timers, so a quick Escape was swallowed (the Escape-while-loading test caught it).
  - **Not done:** no `closeOnSelect` (or similar) in the `ui` API; the site-only fix is sufficient in the automated checks.
  - **Tests (DOC-3, three engines):** the dialog stays open while the page is held; one focus move, to the heading; a failed page; Escape while loading. Mutations: without `inert`, the focus record shows the Search button (fails in all three engines); without the wait, the dialog closes before the page is ready (fails).
- **M-5, Escape with NVDA (documentation only):** NVDA enters focus mode by itself in the search field and keeps the first Escape to return to browse mode, so the page never receives it. One Escape closes the dialog without a screen reader (automated tests). No code change and no change to the application role; the checklist's M-5 expectation now separates the two cases.
- **Size** (measurement only): `ui/react` 9,409 to 9,539, first load 15,374 to 15,505 (with F-13), `styles.css` 3,995 to 4,015 gzip bytes; `ui/controller` and `base.css` unchanged; the M3 runtime bundles unchanged. No dependency change.
- **Manual status:** the observations for M-3, M-4, and M-5 stay until the maintainer repeats them on these fixes; that confirmation is deferred (TD-30). The 500 ms announcement delay stays provisional.

**Provisional values:**

- The 120 ms debounce (M4-D13).
- The **500 ms announcement delay**: results are announced once they are stable for that long (review section 5.11). It stays provisional until the manual NVDA and VoiceOver validation. TD-30 deferred that validation, so the delay is still provisional after M4 acceptance; a confirmed value will be recorded here when the validation is run.

**Required planning revisions** (applied in revision 2 of the review):

1. Disconnect and reconnect with an in-flight request (M4-D6).
2. No middle click (M4-D9).
3. The `useSearchClient` factory, ownership, and StrictMode contract (M4-D6).
4. External `ABORTED` is identified by the request record's cancellation reason, set before `abort()`, before any warning; one `console.warn` per controller.
5. The provisional announcement delay.
6. Zero axe violations are not proof of WCAG conformance; manual accessibility validation is mandatory.
7. Negative fixtures for the documentation renderer (M4-D19).

**Accessibility evidence:** M4 never claims WCAG 2.2 AA conformance from automated checks alone. Its exit needs zero axe violations **and** the recorded manual checklist (NVDA with Firefox and Chrome, VoiceOver with Safari).

**Deferred outside M4:**

- per-caller lanes in the runtime (not planned);
- prerendering of the documentation site, base path, host deployment, and host guides (M5);
- middle-click and other "open in new tab" gestures beyond Ctrl/Cmd;
- the M3 carry-forwards: `bundle-size-report.json` and `.tsbuildinfo` packaging, GitHub Actions Node 20 deprecation, the S9 CSP control port, reference performance profiles, budget calibration, Safari and iOS validation, and the no-progress timeout (M5 or separate changes).

## TD-30 Release Priorities: the Product Before Documentation Quality (Maintainer, 2026-12-22)

- **Context:** the immediate objective is to complete the search product, make it production-ready, release it, and integrate it into the maintainer's portfolio website (the integration itself is outside this repository's scope). Documentation-site presentation and exhaustive manual accessibility testing are no longer release prerequisites; they may be revisited later.
- **Decision, M4 completion.** Mandatory (product):
  - the automated gates: `pnpm verify`; `pnpm bundle-size` within the M3 budgets; the browser suites of the runtime, `examples/basic`, and `ui` (React 19 and the React 18.3 lane) in Chromium, Firefox, and WebKit; zero axe violations in every A-1 and DOC-8 state; the keyboard, focus, and announcement regression tests, including the automated coverage of M-3, M-4, and M-5;
  - the full CI tier (TD-27) on the head commit after the single push (S10);
  - no open product defect in the reusable `ui` package: **F-13** and **F-14** (below) are resolved;
  - the post-S11 work committed: F-2 and F-3 (committed, `e120a7f`), M-3 and M-4 (committed later, with F-13, in `b80fb68`).
- **Product-facing accessibility requirements of `@yoursearch/ui` stay** and are enforced by the automated tests: WCAG 2.2 AA in axe (zero violations, label in name included), keyboard flows (open, navigate, select, escape, filter, retry), focus management (dialog entry and exit, focus after a selection), status announcements through the live region, reflow at 320 CSS px, forced colors, reduced motion, and no interactive content in options.
- **Deferred** (recorded, not release prerequisites):
  - all manual screen-reader validation: the NVDA confirmation of the M-3, M-4, and M-5 fixes; M-10 to M-12; environments B (NVDA + Chrome) and C (VoiceOver + Safari); the delay questions. The recorded NVDA + Firefox results stay in the checklist. The 500 ms announcement delay stays provisional;
  - documentation-site presentation: F-4 (repeated region names on diagram and table pages), F-5 (an empty table header in the content), F-12 (contrast not computed under the sticky header), and site layout and diagram polish. These do not block product milestones;
  - **F-1**, because the evidence isolates it to the documentation site's diagram tests (implementation report section 10.1). Its tests are not suppressed, weakened, or retried, and the finding and evidence stay. It is reopened as a product issue if a product suite (runtime, basic, `ui`) times out again, locally or on CI;
  - `ui` polish found by the automated review, with no automated failure: F-6 (the trigger's name includes "Ctrl K"), F-8 (an empty listbox is exposed while a message shows), F-9 (the index error can be announced while the user types). Backlog for a later pass.
- **F-13, product defect (`ui`, found 2026-12-22), resolved 2026-12-22:** with a scrolling listbox, Chromium 159 and Firefox 159 put the listbox in the Tab order. Focus there leaves the combobox: the arrow keys scroll the list, no option is active, and Enter selects nothing. Introduced by the F-2 fix (the listbox became the scroll container). Not caught by axe (the combobox popup is exempt) or by the tests. Fixed: `tabIndex={-1}` on the listbox; Tab-order tests for short and scrolling lists, in the dialog and inline, in Chromium, Firefox, and WebKit (without the fix, the scrolling dialog cases fail in Chromium and Firefox).
- **F-14, product defect (`ui`, found 2026-12-22 while testing F-13), resolved 2026-12-22:** with `SearchBox` and `SearchResults` inline (not in `SearchDialog`), "Load more" and "Try again" cannot be reached with Tab. Tab from the input goes to "Clear search", and that blur collapses the results (`SearchBox` keeps them open only when focus moves into the results panel), so the panel's buttons are hidden before Tab reaches them. Results beyond the first page, and the retry, are then not available by keyboard in the inline variant (WCAG 2.1.1). The dialog variant, which the documentation site uses, is not affected. Present since S5; no test covered it. Fixed: inline, the results stay open while focus stays in the search (the input, Clear search, and the panel's buttons), and collapse when it leaves. The input keeps them open on Tab when Clear search or a panel button follows; Clear search collapses them on a blur that leaves the search; the panel counts the search box as inside (an internal `searchBox` ref in the provider's context, next to `panel`; no public API change). `SearchDialog` is unchanged. Tests (Chromium, Firefox, WebKit): Tab from the input through Clear search to Load more (which then works with Enter) and Shift+Tab back, with the results open and the arrow keys working; Tab past Load more, Tab past Clear search with no panel button, and Shift+Tab from the input each collapse the results; in the error state, Tab reaches Try again, which retries. Each part of the fix, removed alone, fails its test.
- **Superseded for release purposes:** the M4 planning review's "manual validation is mandatory" (revision 2, requirement 6) and TD-29's "Accessibility evidence" paragraph. Zero axe violations remain necessary; they are not claimed as proof of conformance.
- **Consequence for v0.1 (M5), pending approval:** PRODUCT_VISION section 8 still lists "a documented manual keyboard and screen-reader pass", the deployment of `examples/documentation`, and published benchmark results as v0.1 criteria. A reduced M5 scope is proposed in the roadmap (M5, "Proposed release path"); section 8 is amended when that proposal is approved. *Approved in principle with qualifications on 2026-12-24 (TD-31); section 8 is amended accordingly.*

## TD-31 v0.1.0 Release Decisions (M5 Planning, Maintainer, 2026-12-24)

- **Context:** the [M5 planning review](./reviews/M5_PLANNING_REVIEW.md) (2026-12-23) audited release readiness for `v0.1.0` on `main` at `166270d` and asked for decisions D-1 to D-13 (its section 14). The maintainer approved the reduced M5 scope in principle on 2026-12-24, with the qualifications below. YourSearch stays free and open source and must work without paid services, external APIs, hosted infrastructure, or proprietary dependencies.
- **Status:** recorded in M5 step S0 (documentation only) on branch `milestone/m5-release`. Every M5 step stops for approval. Implemented so far: S1 (D-3, Markdown hardening) and S2 (publishable packages: D-4, B-17, the licence check, and the S2 decisions below). Nothing is published. S3 is planned ([S3 plan](./reviews/M5_S3_RELEASE_READINESS_PLAN.md), amended with the [S3 review](./reviews/M5_S3_REVIEW_FINDINGS.md) revisions), and the maintainer's S3 decisions are recorded below, completed by the final decisions of 2026-12-25. The maintainer authorized the **S3 implementation only** on 2026-12-25; it is implemented on the branch, and the implementation was accepted on 2026-12-27 ("M5 S3 implementation" below). Nothing on npm or in the GitHub settings has been changed. *Updated 2026-12-30:* S4 to S6 are accepted, the branch is merged to `main`, the npm names are reserved, and the GitHub settings are made ("Merge to `main` and repository settings" below). No release is published.

| # | Decision | Notes and limits |
| --- | --- | --- |
| D-1 | The M5 plan and the revised reduced scope (review section 4.2) are approved, subject to the qualifications in this table | Roadmap M5, "Release path" |
| D-2 | The names `yoursearch` and `@yoursearch/*` are retained; no rename. No npm organization is created, no fallback scope is chosen, and no package is published yet | Namespace ownership and the publishing strategy need separate verification (open item 1). Answers the naming part of Q11 |
| D-3 | Markdown hardening design: a deterministic pre-parse work-estimate budget for Markdown files, MDX files, and JSON fields with `contentFormat: 'markdown'`, **GFM table cells included**; limits fixed (not configurable) in v0.1; a document over a limit is rejected as invalid through `onInvalid`; diagnostic code `MARKDOWN_TOO_COMPLEX` | The algorithm and the limits still need implementation and validation (step S1, open item 4). SECURITY_AND_PERFORMANCE section 2.4 records the measured problem |
| D-4 | Source maps, option (b): no source-map or declaration-map files that cannot be used are shipped in the tarballs | Implemented in S2 with a map-free publishing build (open item 7, decided). TD-01 notes the change |
| D-5 | Versioning with Changesets: a fixed group of the seven published packages, the default changelog, versioning done locally, one `v0.1.0` tag | TD-19 decided. One tag instead of per-package tags is verified in step S3 (open item 3) |
| D-6 | npm trusted publishing is preferred from the first release, if it is technically supported. No release candidate is published and no npm token is used without a separate maintainer authorization | Open item 2 |
| D-7 | Workflow changes are authorized within M5: a release workflow, a GitHub Pages workflow, and a consumer-journey CI job. Stable publishing stays behind explicit maintainer approval | Review C-6 (protected environment, SHA-pinned actions, no secret in the verify job) |
| D-8 | GitHub Pages hosting of the documentation is part of M5: Markdown under `docs/guide/` as the source, rendered by `examples/documentation` with base-path support. It does not block the npm publication | Brings the base path (M4-D21) back into M5. Answers Q17 |
| D-9 | Performance corpora: **1,000 documents** for normal-project validation, **10,000** for large-project validation, **50,000** for stress diagnostics only. The 50,000-document corpus is not a v0.1 support commitment. Budgets are not recalibrated from desktop data | Open items 5 and 6. *Amended 2026-12-25 (open item 5, option B):* the existing 10,000-document corpus runs as a **diagnostic** with explicitly raised limits, and v0.1 capacity is stated in index bytes, not as a document count |
| D-10 | Push policy for `milestone/m5-release`: nothing is pushed during S0; from S1 on, each approved implementation step is pushed after local validation | TD-27 CI tiers apply |
| D-11 | PRODUCT_VISION section 8 is amended for v0.1 with the revised scope and the hosting decision | Amended in S0 |
| D-12 | New development dependency `@changesets/cli`; exact-pinned `react`, `react-dom`, and `vite`, installed into an isolated temporary project for the consumer-journey test | Versions are chosen at their steps (S3, S4) under TD-02 and the dependency admission policy |
| D-13 | Node 22.18.0 stays the minimum (TD-01); Node 26 is included in release-candidate validation | TD-01 "As implemented" note |
| B-17 | Chosen direction: ship the config JSON schema as an asset of the CLI package (`yoursearch`), so the `$schema` path written by `yoursearch init` needs no separate installation of `@yoursearch/config` | Implemented in S2: `packages/cli/schema/yoursearch.config.schema.json` (export `yoursearch/schema.json`), written by `scripts/generate-config-schema.ts` together with the config copy; a test keeps them identical. `init` writes `./node_modules/yoursearch/schema/yoursearch.config.schema.json` |
| Licences | Licence allowlist: MIT, ISC, BSD-2-Clause, BSD-3-Clause, and Apache-2.0. A dependency outside this list needs explicit review | The licence check (review C-4) enforces it: `pnpm check-licenses` (S2; in CI and the release workflow since S3). The development-only exceptions already reviewed in TD-29 (for example axe-core, MPL-2.0) stay recorded there |

**Budgets:** the M3 bundle budgets (M3-D11) and the SECURITY_AND_PERFORMANCE section 3.4 limits stay unchanged for v0.1.0.

**Open items (need technical verification; recorded instead of assumed):**

1. **npm namespace ownership.** On 2026-12-23 the registry returned 404 for `yoursearch` and every `@yoursearch/*` name, but ownership of the `@yoursearch` scope cannot be checked anonymously, and the unscoped name is reserved only by a first publication. To be verified before any publication; a fallback is chosen only if needed. **Settled 2026-12-29:** the maintainer owns the organization `yoursearch` and all seven names ("npm names reserved" below). No fallback is needed.
2. **Trusted publishing for a first publication.** Whether npm trusted publishing can publish a package that does not exist on the registry yet, and whether publishing through pnpm supports it with provenance (review C-7). If it cannot, the alternative (for example a short-lived token) needs a separate authorization. **Answered 2026-12-25 (S3 plan section 4.1):** no. The package must exist first, so a one-time bootstrap creates the packages with code-free placeholders and no token. pnpm supports it, but the npm CLI publishes the checked tarballs. The bootstrap is still not authorized.
3. **One tag per release with Changesets** (review C-9): whether `changeset publish` can skip its per-package tags. Verified in step S3. **Answered 2026-12-25 (S3 plan section 4.4):** it can (`--no-git-tag`), but it is never run. The maintainer creates the single tag.
4. **The work-estimate algorithm and its limits** (step S1): calibrated so that every real document in the repository passes; the target parse time for the worst accepted input is to be agreed. *Status (S1):* implemented for Markdown, MDX structure, GFM tables, and JSON with Markdown, calibrated so that the largest accepted input of each shape parses in about 1.5 s or less on the development machine (SECURITY_AND_PERFORMANCE section 2.4). MDX expressions, attributes, and import/export blocks: maintainer decision option B, a deterministic in-parse acorn work counter (2,000,000 per file, retries included), with `acorn` 8.19.0 and `acorn-jsx` 5.3.2 added as direct dependencies of `@yoursearch/adapters` (approved; the versions already in the lockfile, no new packages). *Status (S1 follow-up):* a linear `blockWork` estimate (lines, characters, blocks, markers, inline constructs) bounds files of many short blocks, which the byte cap alone did not: a 2 MiB tight list exhausted the heap. The limits are 4,000,000 for Markdown and 3,000,000 for MDX. They are set from the largest real documents found, where the 934 KiB Node.js v12 changelog passes, and give a worst accepted parse of about 2 to 3 s. Setext underlines, a quadratic shape found in the same work, now count towards `closures`.
5. **The 10,000-document corpus and the default budgets.** The M1 synthetic 10,000-document corpus measures 27.5 MiB raw and 7.52 MiB gzip (TD-25), over the 25 MiB client `maxIndexRawBytes` and the 5 MiB build failure limit of `budgets.maxIndexTransferBytes` (SECURITY_AND_PERFORMANCE section 3.4). Under the defaults it does not build or load. **Open, for step S6.** S0 records the conflict only: no option is chosen, and no budget, limit, or corpus is changed. Options to weigh in S6 include a corpus whose documents fit the budgets, a diagnostic run with explicitly raised limits, and recording the corpus as over the defaults. *Still open after S2* (no budget, limit, or corpus changed). **Decided 2026-12-25 (maintainer), option B of the S3 review (section 5.10):**
   - v0.1 capacity is reported in index bytes (the default budgets), not as a document count;
   - the existing M1 synthetic 10,000-document corpus is run in S6 as a diagnostic with explicitly raised build and client limits, and recorded as over the defaults;
   - no default budget or limit changes.
6. **Performance release-blocker criteria.** The review (F-5) proposes that only functional failures block the release (load error, unexpected fallback, crash, out-of-memory, unbounded memory growth) and that missing the TD-25 keystroke goals is recorded. **Confirmed 2026-12-25 (maintainer):** functional failures block the release; performance measurements are reported separately and do not block.
7. **How option (b) of D-4 is implemented.** *Decided in S2 (S2-D2):* not emitting them. `pnpm build:publish` builds the published packages from empty `dist` folders without source maps or declaration maps; `files` excludes `*.map` as well (TD-01).

**M5 S2 decisions (maintainer, 2026-12-25; [S2 plan](./reviews/M5_S2_PLAN.md) section 11):** all approved as recommended, with these clarifications.

- The seven published packages lose `private`; the root, the examples, the benchmarks, and the React 18.3 test project stay private (S2-D1).
- A separate map-free publishing build; the development build keeps its maps (S2-D2).
- `homepage` is the package folder on GitHub until the documentation site is live (S2-D3; S5 did not change it, see there); no `author` field (S2-D4).
- The READMEs link with absolute GitHub `main` URLs; `examples/documentation` maps those that name its prepared documents back to internal routes (S2-D5).
- The config schema ships in the CLI package (S2-D6, B-17 above); the version modules are generated from the manifests by `scripts/generate-versions.ts` (S2-D7).
- The licence check is implemented in S2 (S2-D8); each package is installed and tested from its tarball with its dependency closure (S2-D9).
- The runtime bundles that contain MiniSearch carry its copyright banner, and `THIRD_PARTY_NOTICES.md` its complete MIT licence (S2-D10).
- MiniSearch is pinned exactly to `7.2.0` (S2-D11, TD-04 amended).
- The CLI tarball ships no declaration files (S2-D12); `CHANGELOG.md` is listed in `files` (S2-D13).
- The root scripts are `build:publish`, `check-packages`, and `check-licenses` (S2-D14).
- Cumulative build work and build memory are documented as unresolved limitations, with no new limit (S2-D15; SECURITY_AND_PERFORMANCE section 2.4). Open item 5 (the 10,000-document corpus over the default budgets) also stays open.

**M5 S3 decisions (maintainer, 2026-12-25; [S3 review](./reviews/M5_S3_REVIEW_FINDINGS.md) section 8.1):** recorded before implementation. **Nothing below authorizes S3 implementation, the npm organization, or a publication.**

| Topic | Decision |
| --- | --- |
| S3 implementation | To be authorized after a final decision review; not authorized yet. *The review is done (final decisions below). Authorized separately on 2026-12-25, for the implementation only* |
| npm organization `yoursearch` | Deferred until the maintainer is ready to claim the namespace, but created **before `milestone/m5-release` merges to `main`**, so naming problems surface before the RC (amends D-2's "no organization yet" with this deadline) |
| Placeholder bootstrap, phase A | Approved in principle, to be authorized separately after the organization exists, and also before the merge to `main` (S3 plan section 6.9) |
| Staged publishing | The standard release method: CI stages through OIDC, and the maintainer approves with 2FA (S3-D5) |
| Direct-publish fallback | Not pre-authorized; it needs a separate approval when needed |
| Provenance | Mandatory. The publish command passes `--provenance`, so a generation failure fails the job. *The first form of the approval rule, that npm itself shows the attestation before approval, was replaced the same day by final decision 1 below* |
| `pnpm audit` | Blocks high and critical advisories in production dependencies. An advisory without a fix may pass only as a documented exception, recorded in this document with a reason and a review date |
| Package checks in CI | `check-packages --contents-only` on PRs and pushes; the full consumer installation runs in release validation (`release.yml`). *Added 2026-12-27 (S4):* the consumer journey runs in the full CI tier, which every release commit needs, and not on PRs and pushes |
| Merge to `main` | After S6, at RC readiness |
| Dependabot | Weekly updates for GitHub Actions only; the npm ecosystem stays deferred |
| Open item 5 | Option B (above) |
| Open item 6 | The F-5 criteria confirmed (above) |

**M5 S3 final decisions (maintainer, 2026-12-25; [S3 review](./reviews/M5_S3_REVIEW_FINDINGS.md) section 8.2, [S3 plan](./reviews/M5_S3_RELEASE_READINESS_PLAN.md) section 16.2):** they complete the table above and amend its provenance rule. **They authorize no implementation, account action, or publication.**

| # | Topic | Decision |
| --- | --- | --- |
| 1 | Provenance before approval | All seven staged packages must have a valid signed attestation in the Sigstore transparency log, verified for the exact tarball digest, the repository, the approved release workflow, the tag, and the commit. The verification is cryptographic and complete: the log's inclusion proof, the signature, the certificate chain, the issuer, and the expected workflow identity. Missing or invalid evidence for any package blocks approval. **No staged package may be approved until the complete verifier is implemented and tested** |
| 1 | Provenance after approval | Registry verification must confirm that the provenance is still associated with each package, by the same complete cryptographic verification as before approval. If it is missing or invalid, the release verification has failed: it is recorded, the affected versions are deprecated where appropriate, and a corrective release follows. It is never waived silently |
| 2 | Retag rule (S3-D3) | A release tag may be recreated only while no package is live at the tag's version, all staged versions of it have been rejected, and no GitHub Release exists. Full CI and the release preflight are repeated on the corrected commit. Once anything is live at that version, the tag never moves and a new version is used. npm's public `0.0.0-stage` placeholders and earlier releases do not count as live here |
| 3 | S3-D1, D2, D4, D8, D10, D11, D13, D15 to D19 | Approved with the amendments and safeguards of the final decision brief, as folded into the S3 plan (its amendment 3) |
| 4 | Release preconditions (S3-D9), confirmed in full | The preflight checks the release prerequisites. Full CI passes on the exact release commit (TD-27). Node 22.18.0 and Node 26 are validated (D-13). Release jobs use no caches. High and critical advisories in production dependencies block the release unless an explicitly documented exception is approved |
| 5 | Preserved | Changesets never publishes or creates tags. Direct publishing is not pre-authorized |

- **What has been shown for decision 1 so far: partial evidence of digest binding, not provenance verification.** The log stores a hash of the attestation, not the tarball digest. On 2026-12-25, for one *published* public package, the attestation statement was rebuilt from the tarball and the values in the logged certificate. Its hash and signature matched the log entry, and changing one bit of the tarball broke both. The experiment did **not** verify the log's inclusion proof, the certificate chain, or the issuer and workflow identity against expected values, and it used no staged package (S3 plan section 5, item 19).
- **The first staged release is a verification-only gate.** It stays unapproved until all seven packages pass the complete provenance verification. Successful staging, or an attestation that is merely visible (in npm, the job log, or the transparency log), is never sufficient for approval.
- **Gates before any approval:** the complete verifier and its tests (S3 plan sections 6.7 and 11); U-15, how the verifier does its Sigstore checks; and U-14, that it works on this project's staged packages (S3 plan section 14). *Status (S3 implementation):* the verifier and its tests exist; U-15 waits for the maintainer's acceptance, and U-14 for the first stage run. *Updated 2026-12-26:* what only an approval can show is not part of U-15 but of U-16, which comes after the approval (S3 plan section 19.10). npm's bundled Sigstore code is not assumed to be reusable. **A new dependency needs a separate maintainer approval.**
- **Consequence of decisions 1 and 5 together:** the check before approval cannot prove that the registry keeps the provenance. If the registry drops it for staged versions in general, a corrective release through staging would lose it too, and publishing directly needs a separate approval at that point.
- **Release candidate:** the merged version-PR commit, with full CI and a `release.yml` dry run on exactly that commit. "RC readiness" in the merge row above means that the milestone is ready for the version PR.
- **Still separately unauthorized:** S3 implementation, the npm organization, the phase A bootstrap, and the trusted-publisher setup. *Updated 2026-12-25:* the S3 implementation has since been authorized. The other three have not. *Updated 2026-12-29:* the maintainer has created the organization and done phase A. The trusted-publisher setup is still not authorized.

**M5 S3 implementation (2026-12-25; [S3 plan](./reviews/M5_S3_RELEASE_READINESS_PLAN.md) section 19):** what was built under the decisions above, and what still needs the maintainer.

- **The complete provenance verifier exists** (`scripts/provenance/`). It checks the log's inclusion proof, checkpoint, and signed timestamp, the certificate chain and the certificate's own log timestamp, the issuer, the exact workflow identity, repository (name and numeric ids), tag, commit, run, deployment environment, and runner, the signature, and the tarball digest. The same code runs before the approval (`scripts/verify-staged.ts`) and after it (`scripts/verify-published.ts`).
- **U-15 needs the maintainer's acceptance; it is not closed.** The restrictions left one approach: own code on `node:crypto`, with no new dependency and no use of npm's bundled Sigstore code. It has two consequences to accept:
  - the project maintains security-critical verification code of its own;
  - a pinned copy of Sigstore's trusted root (`trusted-root.json`) is committed. The scripts compare it with what Sigstore's signed repository metadata names today, and a difference stops them until the file is reviewed. They never adopt a new root by themselves. A pinned metadata root (`tuf-root.json`) is where the check of those signatures starts.
- **Security review of the verifier (2026-12-25/26), fixes authorized by the maintainer** (S3 plan section 19.6). It found no way to get forged evidence accepted, but four medium and six low problems, all fixed. What changes for a release:
  - **The release does not bring its own verifier.** `verify-staged.ts` runs from a separate clone at a commit that was reviewed before, whose id the maintainer keeps outside GitHub. It refuses to run at the release commit.
  - **The release commit is stated, not looked up.** The maintainer notes its id when tagging, and both scripts require it.
  - **Approval is by stage id**, for exactly the stagings the script printed. *Updated 2026-12-26:* a pass never leads to an approval by itself, and no approval has to follow it. The maintainer authorizes it separately (gate B below).
  - The signing job must have named the `npm-publish` environment. This shows which job signed; that the environment is protected is still checked by the preflight only.
  - After the approval, nothing of a package that failed verification is installed or run.
- **Independent verification after the approval is a mandatory release condition** (maintainer decision, 2026-12-26; S3 plan section 19.7). No release is complete, and no GitHub Release is created, until `scripts/verify-published.ts` has passed for all seven packages. A pass verifies the publication on npm. The release is complete only after the remaining steps in `RELEASING.md`, "After the approval".
  - It runs from the same pinned verifier clone as the check before the approval, never from the release or from `main`, and has no dependencies. Its first version ran in a workflow on `main`, so a release could have changed it.
  - It compares npm with the **approval record**, which `verify-staged.ts` writes only after all seven stagings passed: stage id, digest, and log entry of each. *Added 2026-12-26:* also the time of the check and of each signature. Every pass writes a new file, and none is ever replaced. The time is operational evidence by the clock of the maintainer's computer, not proof. A record that is missing, damaged, or for another release or verifier is a failure, and so is anything that npm, GitHub, or Sigstore does not answer.
  - It also requires that the registry serves the manifest that the tarball holds, because npm installs dependencies by the registry's copy. *Changed 2026-12-31:* every field that decides what is installed, and where, is compared, `os`, `cpu`, and `libc` included ("First review" below).
  - `release-verify.yml` remains, as an installation check only (`scripts/check-published-install.ts`). It is not evidence for the release.
- **U-14 stays open.** The verifier accepted published packages of other projects. It has never seen a staged package or a package of this project. The first staged release remains a verification-only gate.
- **Gate sequence of the first approval (2026-12-26; S3 plan section 19.10; waiting for the maintainer's acceptance).** U-15 also asked for evidence that only an approval can give, while no approval was possible before U-15. That part is now U-16. The rule that U-14 and U-15 block every approval is unchanged.
  - **Gate A, before the approval:** U-14, U-15, and every other prerequisite: the acceptance of S3 to S6, the merge to `main`, private vulnerability reporting (blocker C-2, confirmed by hand because the preflight does not check it), the one-time setup with M-0, M-2, M-3, M-5, M-10, and, as proposed, M-6, phase B with the answer to U-3, the preparation of the release, an authorized staging, and the check of all seven staged packages. `RELEASING.md` has the complete list. It separates what the maintainer confirms by hand, what scripts check, and what is still to be decided. **Decision pending:** whether M-4 (Actions settings), M-6 (tag ruleset), M-7 (ruleset for `main`), and M-9 (dependency graph) block an approval. S3-D19 approved doing them before the first release, but called only private vulnerability reporting a blocker. The proposal, with its reasons in S3 plan section 19.10: M-6 blocks, and the other three are recommended and block nothing. M-8 (release immutability) is no part of gate A: it is a prerequisite of the GitHub Release.
  - **U-15 closes with exactly these five decisions** (the same list as in S3 plan section 19.8 and `RELEASING.md`, gate A), all pending except the third: (1) the verifier commit, confirmed and covered by an independent review (*changed 2026-12-30:* for the first release, by a review of an AI tool of another company together with the cross-check with Sigstore's library, "Review of the verifier" below; *2026-12-31:* the first three asked for changes, and the changed commit needs another one; still pending); (2) the trust files, compared and accepted, and the pinning procedure; (3) the missing TUF rollback protection, accepted explicitly as a risk of the initial release or implemented first (*2026-12-31:* **accepted**, "Second review" below); (4) npm's staging, tried in the first staging, with every difference settled; (5) the remaining limits of the verifier. Gate A needs two more decisions that are no part of U-15, also pending: the rules of the gates, and the place of the settings above.
  - **Gate B, the controlled approval:** the maintainer's explicit authorization, given after gate A has passed. It names the version, the release commit, and all seven stage ids, and the approval record that it rests on, with its SHA-256 value. *Added 2026-12-27:* and the assessment of open requests of other versions (below), with its SHA-256 value and outcome. **It is recorded here in TD-31, committed and pushed before the first approval.** No passed check replaces it, and the first staging does not include it. It is good for one approval session, which starts with a repeated check at most 24 hours after the time written in the authorization, and ends at most 30 minutes after the start of that check. The new record must equal the one that the authorization names in every field except the time, and both are kept. The maintainer records the session in a text file of its own, whose SHA-256 value is recorded here after the session is closed. It is an operational append-only record: the procedure keeps it so, and the file itself can be changed. Its times are the maintainer's, because npm's client shows none. `RELEASING.md`, "One approval session", has the exact order of the ten steps. These are controls of the maintainer's process; neither npm nor a script enforces them.
  - **An interrupted or partial approval stops everything.** The earlier pass and authorization do not carry over. `scripts/verify-partial.ts` checks all seven: each must be published and verified, or staged and verified, and anything else is a stop. It records the result and authorizes nothing. If it does not pass, the version is given up. If it passes, only a new explicit authorization allows any further approval. **Decision pending:** whether that is allowed at all; until then, a partial approval means giving up the version.
  - **An approval request without a clear answer leaves the package `UNKNOWN`:** not staged, not rejected, and not published, whatever npm lists. No script can detect such a request, so what follows is a rule for the maintainer that nothing enforces. *Updated 2026-12-27:* **strict quarantine of the affected release is the default policy,** on the maintainer's instruction (`RELEASING.md`, "Requests without a clear answer"; S3 plan section 19.11):
    1. An unresolved `UNKNOWN` approval request blocks every further approval in that release.
    2. The approval request is never sent again.
    3. Giving up the version is not assumed to resolve the request, because the package may still go live.
    4. The affected stage id is monitored for as long as the request is open.
    5. All operational evidence is preserved.
    6. npm's support is contacted when the state cannot be established conclusively.
    7. A success message of `npm stage reject` is no proof that the staging was finally rejected.
    8. Only the verified publication of exactly this package and version, or authoritative evidence of a final state of exactly this stage id, resolves `UNKNOWN`.
  - **Other versions, a corrective release included: decision pending.** A proposal to block their approvals too, while the request is open, is not accepted and is no rule. They are not cleared by that: the open request may still take effect.
  - **Gate B needs an assessment of open requests of other versions (2026-12-27, on the maintainer's instruction).** Before the authorization, the maintainer names what was checked, and for each known request the version, the package and stage id, the status, the evidence, the possible impact, the assessment with a disposition, and the time. If none is known, that is recorded in the same way. The outcomes: **A,** no known request could affect the release; **B,** each one that could is resolved and has no identified impact; **C,** anything else, and gate B stays blocked. A request that could affect the release and is still `UNKNOWN` is always C. **No exception exists or is authorized;** an emergency override is none. `scripts/check-assessment.ts` checks the file and derives the outcome. It enforces nothing, and cannot know what the file leaves out, so this is a rule for the maintainer. It extends the quarantine to no other version, authorizes nothing, shows no version to be safe, and leaves the proposal above pending.
  - **An emergency override is a separate decision of the maintainer, never a script option.** It is about the affected release, and clears no other. It needs an entry here with the explicit authorization, the exact package and stage id, the reason for going on, an assessment of a delayed publication, an assessment of conflicts between versions and dist-tags, and the recorded acceptance of the residual risk. It resolves nothing, and the request is still never sent again. npm guarantees no safe way to recover from this state, so none is claimed. **No override has been given.**
  - **Still pending:** the acceptance of the rules of the gates as a whole (gate A), which includes the daily interval of the monitoring; and the proposal for other versions. Setting the default policy accepts neither. *Updated 2027-01-01:* both are decided, "Release candidate and decisions before the tag" below.
  - **Gate C, after the approval:** U-16. The published bytes are the staged ones, npm serves the expected provenance, no staging is left, and `verify-published.ts` passes for all seven. Only npm's real answers count, never tests or simulated ones. It blocks the completion of the release.
  - **Every staging needs its own authorization, and every corrective release passes gates A and B like any other.** Nothing is staged, approved, or retried automatically.
- **Status of the release gates (2026-12-26; S3 plan sections 19.8 to 19.10).** U-14, U-15, and U-16 are open. Nothing here authorizes a merge, a tag, a staging, an approval, a publication, or a GitHub Release.
  - **Candidate verifier commit** for the first staging: none at the moment. `78bc6b593f8dc8b2e204043ca5752a12b01b1d77` was the provisional one until the verifier's messages and its approval record changed: after a pass, `verify-staged.ts` now says that this authorizes no approval, instead of asking for one, and it records the time. `verify-partial.ts` was added for an interrupted approval. What is verified about a package is the same. S3 plan section 19.10 lists what a new candidate needs. Which commit the further review of the verifier covered is unknown, so no coverage is established for any commit.
  - **Trust anchor:** `tuf-root.json` (metadata root 16, SHA-256 `27aea7e372aa7864065174f0661784fcf8b0e28b1dbfebeada31a0f1fb19167f`) and `trusted-root.json` (SHA-256 `6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66`). The maintainer's independent comparison of both fingerprints is pending, and so is the acceptance of the files.
  - **Pinning procedure:** a candidate procedure is documented (`RELEASING.md`, "The verifier clone"). The maintainer's acceptance is pending.
  - **P2 risk of the initial release, acceptance pending** (*2026-12-31:* **accepted by the maintainer**, "Second review" below)**:** the verifier has no persistent TUF rollback protection, so it does not notice replayed older metadata that is still valid. Before any approval, the maintainer either accepts this explicitly or has persistent protection implemented first, which would need a new verifier candidate and review. Neither has happened. If it is accepted, the protection is planned as later hardening.
  - **S3 acceptance is separate from U-14, U-15, and U-16.** Accepting the implementation closes none of them and authorizes no approval on npm. *Updated 2026-12-27:* **the maintainer accepted the implementation of S3,** and nothing else with it (below).
  - **The first staging is verification-only.** It covers the staging and the check before the approval. It does not validate the approval or the publication on npm.
  - **All seven packages must pass the check of the staged packages before any single one may be approved.** The approvals stay separate operations on npm and are not atomic. A partly approved release is not a complete release.
- **Dependency admission, `@changesets/cli` 3.2.0** (exact, development only; approved as D-12): MIT; released more than 7 days before; adds 31 packages to the lockfile, all MIT, all at least 14 days old, none with an install script. It versions packages and writes changelogs. Nothing it installs is part of a published package. No other dependency was added.

**M5 S3 acceptance (maintainer, 2026-12-27).** The implementation of S3, the release tooling, is accepted at `a694965c2761166115e3791e21728d0479786a2f`. The full CI tier passed on that commit (run [52088766859](https://github.com/Mahipkaushal/yoursearch/actions/runs/52088766859), attempt 1).

- **It accepts the implementation only.** U-14, U-15, and U-16 stay open. No verifier commit is confirmed, the independent review has not been done, and the rules of the gates are still to be accepted. Nothing is authorized on npm.
- The same day the maintainer enabled private vulnerability reporting (M-1), which was the release blocker C-2.

**M5 S4 implementation (2026-12-27; authorized and accepted by the maintainer the same day): the consumer journey.** `scripts/consumer-journey.ts` does what a user of the packages does, with the seven packed tarballs in new projects outside the repository. The pages are in `fixtures/consumer-journey/`.

| Lane | Installed with | Checked in |
| --- | --- | --- |
| React 19.3.1 | npm | Vite production build in Chromium, Firefox, and WebKit; `vite dev` and a page without a bundler in Chromium |
| React 18.3.1 | npm | Vite production build in Chromium, Firefox, and WebKit |
| React 19.3.1 | pnpm, with strict peers and its isolated layout | Vite production build in Chromium |

- **What every lane requires:** the installed CLI builds an index from Markdown, MDX, and JSON. The page finds one result from each, on a verified index, and **in a Web Worker**: the fallback to the main thread also finds results, so a broken Worker would show in no other way. No error is reported, and no request goes to another origin. The production builds and the page without a bundler are served with a strict Content-Security-Policy.
- **J-2 is settled without a change to the runtime.** Vite's pre-bundling was expected to break the Worker under `vite dev`. It does not with Vite 8.4.0, the only version that is tested.
- **Where it runs:** a job of its own in the full CI tier (D-7). It is not part of the partial tier, because pushes and pull requests install no packages (S3-D12). The release preflight requires a full run that succeeded as a whole, so a failing journey blocks a release.
- **Versions:** exact pins of React and Vite that the repository already uses (D-12). Nothing was added to the lockfile. Third-party packages must be at least 7 days old, and their install scripts do not run.
- **Not covered:** the installation from the npm registry. The plan wanted the journey repeated with a published release candidate, but none is published (D-6). `release-verify.yml` installs the published CLI and searches with it in Node.js, not in a browser. **Open (maintainer, 2026-12-27): test the installation from npm in browsers right after the first publication** (`RELEASING.md`, "After the approval", step 4). The script installs tarballs only, so it needs a way to install from the registry first; its 7-day age rule would also refuse a version that was just published. Next.js, webpack, and other bundlers are not tested (J-7), and neither is a browser on macOS or Windows in CI.
- **The independent review of the verifier goes on at `a694965`** (agreed with the maintainer, 2026-12-27). S4 changed no file that the verifier loads. It did change `scripts/` (`check-packages.ts`, and the new `consumer-journey.ts`), so if a later commit becomes the verifier, these differences are read as well.

- **CI:** the full tier passed on `189e5b1` (run [52098209120](https://github.com/Mahipkaushal/yoursearch/actions/runs/52098209120), attempt 1), with the first run of the consumer job.

**M5 S5 implementation (2026-12-27; authorized and accepted by the maintainer): the user guide and the documentation site.** Criteria E.1 to E.3 of the M5 planning review.

- **The guide (E.1):** twelve Markdown pages in `docs/guide/`, readable on GitHub, linked from the root README and from all seven package READMEs. It also states what v0.1 does not do.
- **Getting started is tested (E.2).** `scripts/consumer-journey.ts` has a fourth lane that follows `docs/guide/getting-started.md`: it runs every command and writes every file of the page, in order, in an empty folder, and searches in Chromium with `npx vite` and in the production build. Two things differ from what a reader types: the packages come from the tarballs, and third-party packages in pinned versions. `scripts/test/guide.test.ts` checks the configuration examples against the schema and the adapters, and that the references name every key, default limit, and browser error code.
- **The site has a base path (E.3; M4-D21).** `DOCS_BASE=yoursearch` builds it for `/yoursearch/`. Routes, page data, and the index stay free of the base; it is added where the browser gets a URL. The whole browser suite runs twice, at `/` and at `/yoursearch/`, as part of `pnpm test:e2e`.
- **For a host without headers of its own,** every built page carries the strict Content-Security-Policy as a `<meta>` element, and `404.html` shows the site's own "Page not found".
- **Content of the site:** the guide comes first. The four MDX guides of M4 said the same as the new guide, so one MDX page about the site itself replaces them. The site still indexes Markdown, MDX, and JSON.
- **`pages.yml`** deploys the site. It is started by hand and only from `main`, because the site describes the released version and a merge alone must not change it. The job that deploys runs no code of the repository. It has `pages: write` and `id-token: write`, which GitHub Pages requires. **That identity token cannot publish to npm:** a trusted publisher is configured for `release.yml` and the environment `npm-publish` only, and the release verifier requires both in the provenance. New actions: `actions/upload-pages-artifact` 5.0.1 and `actions/deploy-pages` 5.0.1, both from GitHub, pinned, and more than 7 days old.
- **Not done: `homepage` (S2-D3).** The plan was to change it to the address of the site in S5. `scripts/package-manifest.ts` checks that field, and the verifier under review loads that file, so the change would mean a new verifier commit and a new review. The site is not live either. The READMEs link to the guide on GitHub instead.
- **E.3 is open until the site is live.** That needs the merge to `main`, the repository setting (Pages, source "GitHub Actions"), and a run of `pages.yml`, all by the maintainer. It does not block the publication on npm (D-8).
- **The verifier review at `a694965` is not affected.** S5 changed no file that the verifier loads. It did change `scripts/` (`consumer-journey.ts`, `guide-steps.ts`, tests) and `package.json` (`test:e2e`), which are read as well if a later commit becomes the verifier.
- **CI:** the full tier passed on `6b517c9` (run [52113354175](https://github.com/Mahipkaushal/yoursearch/actions/runs/52113354175), attempt 5; in attempt 1 a macOS job got no runner).

**M5 S6 implementation (2026-12-28; authorized by the maintainer, accepted 2026-12-29): browser performance.** Criteria F.1 to F.3. Results: [M5 S6 performance report](./reviews/M5_S6_PERFORMANCE_REPORT.md).

- **No functional failure** (open item 6) with the documentation index, 1,000, and 10,000 documents, on the desktop in three browsers and on a throttled phone profile in Chromium.
- **Budgets and limits: reviewed, unchanged for v0.1.0** (F-4, M3-D11). There is no UI budget (M4-D20), and the debounce stays at 120 ms (M4-D13).
- **Open item 5 is done as decided:** the 10,000-document corpus ran as a diagnostic with a raised client limit. With the default limit, every browser refuses it with `INDEX_TOO_LARGE`. The 50,000-document corpus of D-9 was not run in a browser.
- **The goals of TD-25** are met on the desktop without the debounce, and narrowly missed on the phone profile when the search runs on the slowed main thread. Recorded, not blocking.
- **Chromium's CPU throttling does not reach Workers, and it delays timers.** The Worker times of the phone profile are a lower bound, and its times with the debounce are too high.
- **Only benchmark code, one test, and documents changed.** No package and no file of the release verifier did, so the review at `a694965` is not affected.

- **CI:** the full tier passed on `767f4c4` (run [52472163557](https://github.com/Mahipkaushal/yoursearch/actions/runs/52472163557), attempt 1).

**npm names reserved (maintainer, 2026-12-29): M-3 and phase A of the bootstrap (M-10).** Done before the merge to `main`, as decided.

- **The organization `yoursearch` exists (M-3),** so the scope was free (U-4).
- **Seven code-free placeholders are staged** at `0.0.0-bootstrap.0` with the tag `bootstrap`. The maintainer uploaded the files that `make-bootstrap-tarballs.ts` wrote; the SHA-1 values that `npm stage list` shows are those of these files. npm accepted the name `yoursearch` (U-5).
- **What is public:** npm's own empty version `0.0.0-stage` for each name, with the tag `latest` (seen in the registry on the same day, a few minutes after the uploads). No code of YourSearch is published.
- **The placeholders are never approved.** They are rejected in phase B, after the trusted publishers are configured. How long npm keeps a staged version is unknown (U-9), so check `npm stage list` again before phase B.
- **Not confirmed yet:** that the organization requires two-factor authentication and has no other members, and the account security of M-0 and M-2. *Updated 2026-12-30:* the maintainer confirmed that the organization requires two-factor authentication and has no other members. The maintainer also confirmed that the GitHub and npm accounts both use a passkey as the second factor. *Updated 2026-12-31:* the recovery codes of both are stored offline (M-0). The npm account asks for the second factor for authorization and writes, as the maintainer read from `npm profile get` (M-2).

**Merge to `main` and repository settings (maintainer, 2026-12-29/30).** Done by the maintainer.

- **`milestone/m5-release` is merged to `main`** by PR #7, merge commit `e8f543d9b21bb4ddfdbeb9283223f331d820789f`. It was not squashed, so `a694965` is in the history of `main`. The full CI tier passed on the merge commit (run [52600735340](https://github.com/Mahipkaushal/yoursearch/actions/runs/52600735340), attempt 1).

| Setting | State | How it is known |
| --- | --- | --- |
| Environment `npm-publish` (M-5) | The maintainer is the required reviewer, no administrator bypass, only tags `v*` | GitHub's API, checked with the rules of the release preflight. That it holds no secrets cannot be read without a login |
| Tag ruleset `release-tags` (M-6) | Active for `v*`; bypass only for the repository administrator | GitHub's API; the maintainer confirmed the bypass list |
| Ruleset for `main` (M-7) | Active: pull request with 0 approvals, six required checks | GitHub's API |
| Actions settings (M-4) | Saved, with "Require actions to be pinned to a full-length commit SHA" on | The maintainer. The values cannot be read without a login |
| Dependency graph (M-9) | On | The maintainer |

- **U-12 is answered: yes.** The full run above took place with the new Actions settings, and GitHub accepted this project's own reusable workflow.
- **Still unknown:** whether the bypass of the tag ruleset works as intended (U-7), and whether the release run can read the rules of the environment (U-13). The first tag and the first dry run will show it. *Updated 2027-01-01:* **U-13 is answered: yes.** The preflight of the dry run reported no problem with the environment.
- **This closes no gate.** The place of M-4, M-6, M-7, and M-9 is still to be decided, and no trusted publisher exists.

**Review of the verifier (maintainer, 2026-12-30).** U-15 asks for an independent review of the verifier, and the maintainer has nobody to ask for one.

- **Decision:** for the first release, a review by an AI tool of another company, together with the cross-check below, takes the place of a review by a person. This changes our own rule, and it is weaker than what the rule asked for.
- **No person has reviewed the verifier.** This stays recorded here until somebody does. A review by a person is still welcome, before or after the release.
- **The review had not been done** when this was decided (*2026-12-31:* a first one is done, below). It follows the [review brief](./reviews/M5_S3_REVIEW_BRIEF.md), names the commit `a694965c2761166115e3791e21728d0479786a2f`, and has to cover part A, the verifier, in full. Claude, in any product, cannot do it, because Claude Code wrote the scripts.
- **Its findings** are checked by the maintainer together with Claude Code. Each one is recorded with its outcome. If the verifier changes because of one, the new commit needs a review of the changes.
- **The cross-check is done:** [Sigstore cross-check](./reviews/M5_S3_SIGSTORE_CROSS_CHECK.md). The provenance scripts and Sigstore's library agree on real packages, and on everything that is signed or proven. It covers `scripts/provenance/` only, and was done by the author of the scripts.
- **What stays open:** all five decisions of U-15. This decision says only which review is enough for the first one. It confirms no verifier commit, does not accept the trust files or the missing TUF rollback protection, and authorizes nothing on npm.

**First review by an AI tool of another company, and the changes it led to (2026-12-31).** The maintainer had OpenAI's ChatGPT (GPT-6) review `a694965`. Record, with the complete report: [AI review](./reviews/M5_S3_AI_REVIEW.md).

- **Its conclusion:** suitable only after named changes and a review of the resulting commit. It found no way around the cryptographic checks. So `a694965` does not become the pin.
- **Change 1, the published manifest:** the comparison of the registry's manifest with the tarball left out `os`, `cpu`, `libc`, and a few related fields. They are compared now.
- **Change 2, the release workflow:** `verify-staged.ts` stops unless `release.yml` in the release commit is the file at the verifier commit. The provenance fixes the commit, but nobody was told to read the workflow in it. The runbook's comparison includes `.github/workflows` now. Every change of `release.yml` therefore needs a review and a new pin before the next release.
- **Not changed:** the missing TUF rollback protection, which the maintainer still has to accept or have implemented; and the rules that no script can enforce.
- **What stays open:** all five decisions of U-15. The commit with these changes needs the full CI tier and a review of its own. No person has reviewed the verifier.
- **Also on 2026-12-31:** the source of GitHub Pages is set to GitHub Actions (stated by the maintainer). The site is not deployed yet.

**Second review by an AI tool of another company, and the decision on the TUF risk (2026-12-31).** The maintainer had ChatGPT (GPT-6) review `0168d9adf1f811773dba252978405f632e8e91c2`, the merge of the changes above (PR #9). The full CI tier passed on it (run [52937940427](https://github.com/Mahipkaushal/yoursearch/actions/runs/52937940427), attempt 1). Record, with the complete report: [second AI review](./reviews/M5_S3_AI_REVIEW_2.md).

- **Its conclusion:** not suitable for pinning yet. It found no way around the cryptographic checks. So `0168d9a` does not become the pin.
- **Change 1, the workflow after an approval:** every check that reads an approval record now requires that `release.yml` in the release is the file at the verifier commit that the record names. The record is a plain file and cannot prove that `verify-staged.ts` ran.
- **Change 2, newer versions:** `verify-published.ts` and `verify-partial.ts` also report a newer prerelease, and a version that they cannot read. This project publishes no prereleases.
- **The review is not complete:** the reviewer does not vouch for having read `provenance/verify.ts` in full, and ran no tests. The next one covers that file, these changes, and the release tests.
- **Decision 3 of U-15, by the maintainer: the missing TUF rollback protection is accepted as a risk of the first release.** The risk is the one described in S3 plan section 19.8: somebody who controls the connection to Sigstore's server could replay older trust data that is still valid, so a key that Sigstore has withdrawn could stay trusted for a time. It cannot add trust in a new key. Persistent protection is planned as later hardening. No document may claim that the verifier has it.
- **What stays open:** the other four decisions of U-15, U-14, and U-16. No person has reviewed the verifier. Nothing here authorizes a tag, a staging, an approval, or a publication.

**Third review by an AI tool of another company, and the rule for further findings (2026-12-31).** The maintainer had ChatGPT (GPT-6) review `cf8a2720bec5002f9fc9c1dae7e1d6363ca04277`, the merge of the changes above (PR #10), in two parts. The full CI tier passed on it (run [52960726559](https://github.com/Mahipkaushal/yoursearch/actions/runs/52960726559), attempt 1). Record: [third AI review](./reviews/M5_S3_AI_REVIEW_3.md). It links to the complete reports.

- **Its conclusion:** `provenance/verify.ts` is suitable after named changes, and the other scripts are not suitable as they are. It found no way to pass a release that the expected workflow did not sign. So `cf8a272` does not become the pin.
- **This time every file was read in full,** `provenance/verify.ts` included. That file has not changed since.
- **Changes to the scripts:** the verifier that a record names must be a commit; a damaged or very large tarball is an error, where a damaged one could keep the check from ending; every redirect is an error; and `verify-staged.ts` shows npm's status of each staging, without interpreting it. The runbook forbids an approval while npm says `validating`.
- **Not changed:** two fields of the certificate, the visibility of the repository and the subject of GitHub's token, are not compared. They add nothing to the fields that are, and a wrong guess of the subject's form would reject the genuine release. The record has the reasons.
- **Rule for further findings, by the maintainer:** these changes get one more short review. After that, only a finding that lets a wrong release pass blocks the first release. Every other one is recorded and dealt with after it. A changed verifier still needs a review of the change.
- **What stays open:** the other four decisions of U-15, U-14, and U-16. No person has reviewed the verifier. Nothing here authorizes a tag, a staging, an approval, or a publication.

**Fourth review by an AI tool of another company, and two rules in the runbook (2027-01-01).** The maintainer had ChatGPT (GPT-6) review the changes since `cf8a272`, at `5d5df0994a6a35699e9f056867c4f5b510a6ce64`, the merge of the changes above (PR #11). The full CI tier passed on it (run [53034238049](https://github.com/Mahipkaushal/yoursearch/actions/runs/53034238049), attempt 1). Record: [fourth AI review](./reviews/M5_S3_AI_REVIEW_4.md). It links to the complete report.

- **Its conclusion:** suitable after named changes. It found nothing that lets a wrong release pass, so none of its findings blocks the first release.
- **Found while checking it:** messages about problems print npm's texts as they are. A hostile answer could make the screen show a false pass, although the script ends with exit code 1 and writes no approval record.
- **Rule 1, in the runbook:** only exit code 0 is a pass of a verifier script. The output goes into a file, which is read in an editor.
- **Rule 2, in the runbook:** only a status of a staging whose meaning is known, and recorded here with its source, allows an approval. So far only `validating` was seen, and it means to wait.
- **The scripts are unchanged,** so these documents need no further review of the verifier. A limit for the size of downloads and the escaping of printed texts are on the list for after the first release; the record has the whole list.
- **Decision 1 of U-15, by the maintainer (2027-01-01): `5d5df0994a6a35699e9f056867c4f5b510a6ce64` is the verifier commit.** The record lists the evidence for each condition. It may be used for the first staging. It may not be used for an approval until the rest of U-15 is decided. If a script of the verifier, a trust file, or `release.yml` has to change, another commit must be reviewed and confirmed.
- **What stays open:** decisions 2, 4, and 5 of U-15 (the trust files and the pinning procedure, the first staging, the remaining limits), U-14, and U-16. No person has reviewed the verifier. Nothing here authorizes a tag, a staging, an approval, or a publication.

**M5 S7, part 1: version 0.1.0 is prepared (2027-01-01; authorized by the maintainer, local work only).** Done on branch `release/v0.1.0`, made from `main` at `ce3a8e15086d0a17f4cdcb123aad0693bca7fdc8`.

- **Prepared, not released.** All seven packages have the version `0.1.0` and a changelog. There is no tag, and nothing was staged or published.
- **Release notes:** one changeset for each package, so that each changelog has only the notes of its own package. They say what the package offers and name its known limits. The version step removed the changesets, as it should.
- **One recorded test result was updated:** the `buildId` in `packages/cli/test/__snapshots__/publication-report.md`. The version is part of this hash. With `0.0.0` put back into the new manifest, the old value comes out again, so nothing else changed.
- **No release candidate yet.** That is the merged commit of the version pull request, after the full CI tier and a `dry-run` of `release.yml` passed on exactly that commit. Local checks do not replace them.
- **The verifier is unchanged,** and so is `release.yml`. The comparison with the verifier commit `5d5df0994a6a35699e9f056867c4f5b510a6ce64` has to be repeated on the branch before the merge (`RELEASING.md`, "Preparing a release", step 6).
- **After the merge of the version pull request, nothing else is merged to `main` until the tag is pushed.** So the open decisions are better made before it.
- **What stays open:** decisions 2, 4, and 5 of U-15, U-14, U-16, the rules of the gates, and the place of M-4, M-6, M-7, and M-9. Nothing here authorizes a merge, a tag, a staging, an approval, or a publication.

**Release candidate and decisions before the tag (2027-01-01).** Written on branch `docs/m5-release-decisions`, which is merged only after the tag is pushed.

- **The release candidate is `69d336553a2769162a2233d839b820cebf633ec3`,** the merge of the version pull request (PR #13). The full CI tier passed on it (run [53115496225](https://github.com/Mahipkaushal/yoursearch/actions/runs/53115496225), attempt 1), and so did the dry run of the release workflow (run [53117223187](https://github.com/Mahipkaushal/yoursearch/actions/runs/53117223187), attempt 1). Its only warning is that the ref is not the tag. An earlier dry run started before full CI had finished, so it counts as a pipeline check only.
- **Nothing changed since the verifier commit** in `.github/workflows`, `scripts`, `package.json`, and `.gitattributes`.
- **Decision 2 of U-15, by the maintainer: the two trust files and the pinning procedure are accepted.** The maintainer made the verifier clone at `5d5df0994a6a35699e9f056867c4f5b510a6ce64`, downloaded both files from Sigstore's repository `sigstore/root-signing`, and compared the SHA-256 values:

  | File | SHA-256, the same in both places |
  | --- | --- |
  | `tuf-root.json` (metadata root 16) | `27aea7e372aa7864065174f0661784fcf8b0e28b1dbfebeada31a0f1fb19167f` |
  | `trusted-root.json` | `6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66` |

- **Decision 5 of U-15, by the maintainer: the remaining limits of the verifier are accepted for the first release.** No known one lets a release pass that the expected workflow did not sign. They are:
  - no person has reviewed the verifier;
  - genuine provenance shows where a package was built, not that the build was clean;
  - whoever controls the maintainer's computer can defeat the checks, and no script enforces the rules of the process or notices an approval request without an answer;
  - the size of a download is not limited, and texts from npm are printed as they are. The rules of the runbook cover the second until it is fixed;
  - two fields of the certificate are not compared, and Sigstore's newer log is not supported, so a genuine release that uses it would be rejected.

  The maintainer also knows that npm's behavior after an approval is unknown. That is no acceptance that it is right: U-16 has to show it.
- **The rules of the gates are accepted by the maintainer,** as `RELEASING.md` describes them. This replaces every "decision pending" and "waiting for acceptance" about them above:
  - the order of the gates, and one approval session with its two limits, 24 hours and 30 minutes;
  - **going on after a partial approval is allowed,** only if no request is `UNKNOWN`, `verify-partial.ts` passes twice, and the maintainer gives a new explicit authorization for that case. Otherwise the version is given up;
  - the strict quarantine after a request without a clear answer, with a check at least once a day;
  - **an open request does not block other versions in general.** Each release needs its own assessment of open requests, and outcome C blocks it.
- **The place of four settings, by the maintainer:** the tag ruleset (M-6) is part of gate A, so it must be active before any approval. The Actions settings (M-4), the ruleset for `main` (M-7), and the dependency graph (M-9) are recommended and block nothing. On this day GitHub's API shows both rulesets as active. M-4, M-9, and the bypass list of M-6 cannot be read without a login; the maintainer confirmed them on 2026-12-30.
- **What stays open:** decision 4 of U-15 (the first staging), U-14, and U-16. Nothing here authorizes a tag, a staging, an approval, or a publication.

**Maintainer actions outside the repository** (not done in S0): enable GitHub private vulnerability reporting, which `SECURITY.md` already names but which was disabled on 2026-12-23 (review C-2, a release blocker; *enabled by the maintainer and confirmed through the GitHub API on 2026-12-27*); enable GitHub Pages and create the protected publish environment when their steps need them; verify the npm namespace (open item 1; *done 2026-12-29*).

## Dependency Admission Policy

A new runtime dependency must:

1. Solve something that would take substantial or risky code to write in-house.
2. Have a permissive license (MIT, ISC, BSD, Apache-2.0).
3. Be actively maintained and have a reasonable transitive footprint (checked with `pnpm why` and bundle-size checks for browser packages).
4. Not require install scripts, unless reviewed and allowlisted.
5. Be recorded in this document with its rationale.

## Open Questions Referenced Above

Still open: Q7 (CJK analysis). Settled 2026-12-29: Q11 (npm naming: the maintainer owns the organization and all seven names, TD-31). Resolved in M4 and M5 planning: Q9 (Tailwind in `examples/documentation`, TD-29), Q17 (GitHub Pages as the reference host, TD-31). Resolved at M0/M1 approval: Q6 (no phrase search), Q10 (ESLint + typescript-eslint + Prettier), Q13 (declarative analyzer only), Q16 (macOS in CI). Resolved in revision 2: Q1 (one record per document, with heading retention), Q2 (`excerpt` default), Q3 (Node `>=22.18`), Q5 (robots.txt respected by default), Q12 (structured filters, no query language). The complete list is in [IMPLEMENTATION_ROADMAP.md section 6](./IMPLEMENTATION_ROADMAP.md#6-open-technical-questions).
