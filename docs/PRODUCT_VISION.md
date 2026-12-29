# YourSearch: Product Vision

> Status: Accepted (Task 0, revision 2), maintained with the implementation. M0-M3 are implemented and accepted (M2: 2026-12-10; M3: 2026-12-12, merged to `main` by PR #4). M4 (the UI) is accepted (2026-12-23) and merged to `main` by PR #6. Section 8 was amended for the reduced v0.1 scope on 2026-12-24 (TECHNICAL_DECISIONS TD-30, TD-31); M5 is not implemented yet. Sections marked *As implemented* record deviations.
> Related: [ARCHITECTURE.md](./ARCHITECTURE.md), [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md), [CONTENT_MODEL.md](./CONTENT_MODEL.md), [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md), [SECURITY_AND_PERFORMANCE.md](./SECURITY_AND_PERFORMANCE.md)

## 1. Summary

YourSearch is an open-source, self-hosted search engine for developers. A developer points it at their own content (Markdown, MDX, JSON, local PDFs, and an explicit list of public URLs). YourSearch builds a static search index at build time and provides a search runtime and UI that run **entirely in the browser by default**. An optional Node.js server runs the same search core when an index is too large for the browser or when a team prefers server-side execution.

It needs no database, external API, LLM, vector store, or paid service.

## 2. Problem

Developers who run portfolios, documentation sites, blogs, and technical knowledge bases usually pick one of these:

| Option | Typical drawback for this audience |
| --- | --- |
| Hosted search SaaS | Account, API keys, quotas, cost, and content sent to a third party. |
| Generic site-search libraries | The developer has to write ingestion, normalization, ranking, snippets, and UI glue. |
| Full search servers | Operational weight (a database or cluster) that a static site does not need. |
| No search | Content is hard to find once a site grows past a few dozen pages. |

There is room for a tool that handles the whole path from content files to a working search box, runs as a static asset, and is predictable enough to debug.

## 3. Target Users and Use Cases

| Persona | Content | What they need |
| --- | --- | --- |
| Portfolio owner | Markdown/MDX pages, a `projects.json`, a resume PDF | Search across mixed sources, no backend, small bundle. |
| Documentation maintainer | Hundreds of MDX pages with headings and code | Deep links to headings, code-aware matching, keyboard-first UI. |
| Developer blogger | Markdown posts with tags and dates | Tag filters, optional recency boost, highlighted snippets. |
| Team knowledge base | Markdown, PDFs, a few internal-but-public URLs | Larger corpora, optional server mode, reproducible CI builds. |

## 4. What YourSearch Is and Is Not

**It is:**

- A build-time indexer plus a runtime that searches **content the developer configured**.
- Deterministic keyword search with configurable, explainable relevance.
- Framework-independent at its core, with an optional React UI.
- Static-first: a static host is the only infrastructure the default setup needs.

**It is not (non-goals):**

- An internet search engine or a general web crawler. URL ingestion only fetches URLs that are explicitly listed.
- A semantic, vector, or LLM search product. These may become optional plugins later and will never be required.
- A database-backed search server. The initial release has no database.
- A way to keep content private. Anything in a static index can be downloaded by anyone who can reach the site. See [SECURITY_AND_PERFORMANCE.md section 2.10](./SECURITY_AND_PERFORMANCE.md#210-content-exposure).
- A product tuned for millions of documents. Scaling work starts only after benchmarks show it is needed.

## 5. Core Capabilities

1. **Add content** from built-in adapters (Markdown, MDX, and JSON in v0.1; local PDF and explicit URLs after v0.1) or from custom adapter plugins.
2. **Build an index** with one CLI command. The output is versioned, content-hashed, reproducible static files.
3. **Configure relevance:** field weights, type boosts, an optional recency boost, and prefix/fuzzy behaviour. All of it is baked into the index so every runtime ranks the same way.
4. **Integrate a UI** through accessible React components, or a framework-free controller for other frameworks and vanilla JS.
5. **Search in the browser** in a Web Worker, with automatic main-thread fallback and clear loading, error, and retry states. After v0.1, optionally **through a server** that uses the same core and the same index files, and later with hybrid fallback.
6. **Deploy anywhere** a static site can be deployed. Server mode, once available, deploys as an ordinary Node.js process or container.

## 6. Product Principles

1. **Static first.** The zero-backend setup is the main product, not a reduced version of it.
2. **One search semantic.** Browser, Web Worker, and server use the same core code and the same index files, so the same query returns the same ranked results everywhere. This is enforced by parity tests.
3. **Deterministic and reproducible.** Given identical source bytes, effective configuration, lockfile, Node.js version, and YourSearch version, builds produce byte-identical artifacts on Linux, macOS, and Windows. The same query on the same index produces the same ranking.
4. **Explainable relevance.** Developers can inspect the index, run queries from the CLI, and see why a result ranked where it did.
5. **Secure by default.** Output is plain text only, ingestion has bounded resource use, SSRF-guarded fetching is on, and no runtime calls go to third-party origins.
6. **Small surface, few dependencies.** Each dependency has to justify itself. See [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md).
7. **Framework independence.** The core never imports a UI framework. UI bindings are optional layers on top.
8. **Prove before scaling.** The static product ships first. Server, hybrid, partitioning, and scaling are designed for now but built only after the static product is validated and benchmarks show the need.
9. **Be honest about exposure.** Static indexes are public. Every build reports exactly what it publishes.

## 7. Developer Journey

```mermaid
flowchart LR
  A["Install CLI"] --> B["yoursearch init<br/>creates config"]
  B --> C["Configure sources,<br/>fields, filters"]
  C --> D["yoursearch build<br/>static index files"]
  D --> E["yoursearch query<br/>tune relevance locally"]
  E --> C
  D --> F["Integrate UI or<br/>runtime-browser client"]
  F --> G["Deploy static site"]
  G -.->|"after v0.1"| H["yoursearch serve<br/>or embed server runtime"]
```

The goal for a Markdown documentation site is: install, run `init`, run `build`, add one component, and deploy. No server, no account, no API key. This path is the **v0.1 product**:

1. Install YourSearch.
2. Configure Markdown, MDX, and JSON sources.
3. Generate the static index.
4. Integrate a search experience (React components or the framework-free controller).
5. Search locally in the browser.
6. Deploy to a static host.

## 8. Success Criteria for v0.1

These are acceptance criteria, not capacity claims. Capacity figures will come from benchmarks (see [SECURITY_AND_PERFORMANCE.md section 5](./SECURITY_AND_PERFORMANCE.md#5-benchmark-strategy)).

*Amended 2026-12-24 for the reduced v0.1 scope (TECHNICAL_DECISIONS TD-30, TD-31, decision D-11).* Three criteria changed: the end-to-end journey is proven from the packages instead of a deployed example; the manual screen-reader pass is replaced by the automated accessibility gates; published benchmark results are replaced by recorded sanity measurements. The full benchmark suite and the manual screen-reader pass are deferred after v0.1, not dropped.

- The six-step journey in section 7 works end to end from the packed packages, and again from the published release candidate, with automated tests from installation to browser search in React 19 and React 18.3. The project documentation is hosted on GitHub Pages by the end of M5; the hosting does not block the npm publication (TD-31, D-8).
- Under the reproducibility contract (ARCHITECTURE section 6.3), the same project builds to byte-identical artifacts with the same `buildId` on Linux, macOS, and Windows.
- A failed or interrupted build never damages the previous output, as shown by platform-specific tests (ARCHITECTURE section 6.6).
- A cross-runtime parity suite passes. The same fixture queries return identical ranked document IDs, totals, and facet counts through the core in Node, the browser main thread, and the browser Web Worker (Chromium, Firefox, WebKit).
- Totals, pagination, and facets match a brute-force oracle on corpora where matches far exceed the page size. `bestHeading` passes its case suite.
- The static example works with JavaScript served from the site's own origin only, and makes no requests to third parties. Loading, error, and retry states are tested.
- The React UI has zero WCAG 2.2 AA violations in automated checks (axe), and automated tests cover its keyboard flows, focus management, and status announcements. Zero violations are necessary but are not claimed as proof of conformance; a manual screen-reader pass is deferred after v0.1 (TD-30).
- The Markdown, MDX, and JSON adapters have tests with malformed and adversarial fixtures, and resource limits are enforced and tested, including a deterministic bound on Markdown and MDX parsing work (SECURITY_AND_PERFORMANCE section 2.4).
- Every build produces a publication report, and the docs explain that static content is publicly downloadable.
- Performance sanity measurements (time to first result, query and keystroke-to-results latency, memory where the browser reports it; desktop and throttled mobile Chromium) are recorded with the hardware and versions they ran on, for 1,000-document (normal project) and 10,000-document (large project) corpora. How the 10,000-document corpus relates to the default index budgets is still open (TD-31). A 50,000-document run is a stress diagnostic only, not a support commitment. Budgets are not recalibrated from these measurements.

## 9. Scope by Release

| Area | v0.1: static product (first usable release) | Next releases (in order, none blocking v0.1) | Later |
| --- | --- | --- | --- |
| Sources | Markdown, MDX, JSON | Local PDF (M6), explicit public URLs (M7) | Sitemap-bounded URL lists, JSON Lines streaming, community adapters |
| Search | Keyword, prefix, fuzzy, structured filters, facets, snippets, heading deep links, query suggestions | - | Phrase queries, CJK bigram analyzer, optional stemming |
| Runtime | Browser Worker with main-thread fallback, and loading, error, and retry states | Node server (M8), then hybrid execution (M9) | Web-standard `fetch` handler for edge or serverless, server worker pool |
| Scale | Single partition loaded whole, within enforced size limits. Chunked, lazily hydrated document store. | - | Collection partitions (M10) if benchmarks justify them |
| UI | React components, framework-free controller, default CSS theme | - | Web Component or other framework bindings if demand appears |

## 10. Licensing and Governance

- The project license is **MIT** (the repository already contains `LICENSE`).
- Runtime dependencies must use permissive licenses (MIT, ISC, BSD-2/3-Clause, Apache-2.0). CI checks licenses before the first release. *Status 2026-12-24:* the allowlist is confirmed as MIT, ISC, BSD-2-Clause, BSD-3-Clause, and Apache-2.0, and anything else needs explicit review (TECHNICAL_DECISIONS TD-31). The automated check does not exist yet; it is planned for M5.
- Test fixtures must be self-authored or carry a CC0, public-domain, or otherwise permissive license. Third-party benchmark corpora are downloaded by script at a pinned revision and are never committed.

## 11. Glossary

| Term | Meaning |
| --- | --- |
| **Source** | One configured content origin, such as "all MDX files under `docs/`". It has a stable `id`. |
| **Adapter** | A plugin that turns a source into `DocumentDraft`s. |
| **SearchDocument** | The normalized, validated document that gets indexed. See [CONTENT_MODEL.md](./CONTENT_MODEL.md). |
| **Index build** | One run of the indexing pipeline. It produces a manifest, index files, and document-store files identified by a `buildId`. |
| **Partition** | An independently loadable slice of an index. v0.1 always has exactly one. |
| **Document store** | Stored display fields and snippet text, kept separate from the inverted index and loaded in chunks. |
| **Runtime** | Something that executes queries: the browser main thread, a Web Worker, or the server. |
| **Hybrid mode** | A client setup that combines static and server execution with a fallback policy. |
