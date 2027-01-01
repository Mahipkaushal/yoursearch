# YourSearch: Implementation Roadmap

> Status: Accepted (Task 0, revision 2). M0-M2 accepted (M2: 2026-12-10, PR #2). M3 accepted (2026-12-12) and merged to `main` by PR #4 (merge commit `4994515`); TECHNICAL_DECISIONS TD-28. M4 planning approved (2026-12-12; TD-29); **M4 accepted (2026-12-23)** on branch `milestone/m4-ui` (CI: push run [51127816444](https://github.com/Mahipkaushal/yoursearch/actions/runs/51127816444) (partial tier) and full run [51130736619](https://github.com/Mahipkaushal/yoursearch/actions/runs/51130736619) (attempt 3), both green on `1c6fd61`) and merged to `main` by PR #6 (merge commit `166270d`, 2026-12-23). **Priorities changed 2026-12-22 (TD-30):** the product first; manual screen-reader testing and documentation-site presentation are not release prerequisites. **M5 planning approved in principle with qualifications (2026-12-24; TD-31)**, from the [M5 planning review](./reviews/M5_PLANNING_REVIEW.md); work on branch `milestone/m5-release`. Implemented so far: S0 to S5 (S3, the release tooling, S4, the consumer journey test, and S5, the user guide and the documentation site, all accepted 2026-12-27). The site is not deployed yet. S6, the [browser performance report](./reviews/M5_S6_PERFORMANCE_REPORT.md), is accepted (2026-12-29). The npm organization and the seven package names are reserved (2026-12-29). The branch is merged to `main` by PR #7 (merge commit `e8f543d`, 2026-12-29), and the full CI tier passed there (run [52600735340](https://github.com/Mahipkaushal/yoursearch/actions/runs/52600735340)). A first [review of the release verifier](./reviews/M5_S3_AI_REVIEW.md) by an AI tool of another company led to two changes, a [second one](./reviews/M5_S3_AI_REVIEW_2.md) to two more, and a [third one](./reviews/M5_S3_AI_REVIEW_3.md) to four small ones (all 2026-12-31). A [fourth one](./reviews/M5_S3_AI_REVIEW_4.md) (2027-01-01) covers the last four, and led to two rules in the runbook and no change of a script. The maintainer confirmed `5d5df09` as the verifier commit on the same day (TD-31). Version 0.1.0 is prepared (S7, 2027-01-01) and merged to `main` by PR #13 (merge commit `69d3365`), which is the release candidate. No release is published.
> Related: [ARCHITECTURE.md](./ARCHITECTURE.md), [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md), [CONTENT_MODEL.md](./CONTENT_MODEL.md), [SECURITY_AND_PERFORMANCE.md](./SECURITY_AND_PERFORMANCE.md)

## 1. Approach

1. **Prove the core first.** The search semantics in `@yoursearch/core` (analysis, ranking, complete-match facets, heading selection, snippets, determinism) are the riskiest part and everything else depends on them. They're validated with in-memory fixtures before any I/O, adapters, or UI exist.
2. **Ship the static product first.** The first usable release (v0.1) is static-only. PDF, URL ingestion, the server, and hybrid execution come in later releases and **don't block v0.1** (TECHNICAL_DECISIONS TD-23).
3. **Vertical slices.** Each milestone ends with something that can be run and tested, not a set of half-built layers.
4. **Create packages only when they get real code** (ARCHITECTURE section 2.3). No placeholder APIs for deferred features.
5. **Every milestone has exit criteria** that CI checks wherever possible.
6. **Security work ships with the feature**, not afterwards.

## 2. Milestones and Release Boundaries

```mermaid
flowchart LR
  subgraph R1["v0.1 static product"]
    M0["M0<br/>Repo foundation"] --> M1["M1<br/>Core search proof"]
    M1 --> M2["M2<br/>Build pipeline, CLI,<br/>md, mdx, json"]
    M2 --> M3["M3<br/>Browser runtime,<br/>basic example"]
    M3 --> M4["M4<br/>UI, docs example"]
    M4 --> M5["M5<br/>Static release gate"]
  end
  subgraph R2["v0.2 more sources"]
    M6["M6<br/>PDF adapter"]
    M7["M7<br/>URL adapter,<br/>SSRF guard"]
  end
  subgraph R3["v0.3 and later"]
    M8["M8<br/>Server runtime"] --> M9["M9<br/>Hybrid execution"]
    M10["M10<br/>Partitions,<br/>only if justified"]
  end
  M2 -.-> M6
  M2 -.-> M7
  M5 --> M8
  M5 --> M10
```

| Release | Milestones | Ships | Depends on |
| --- | --- | --- | --- |
| **v0.1: static product** | M0-M5 | Markdown, MDX, and JSON. Static artifacts. Worker with main-thread fallback. UI. Static deployment. | - |
| v0.2: more sources | M6, M7 | PDF and URL adapters, `examples/developer-portfolio` | M2 for code. Released after v0.1. |
| v0.3 | M8 | Node server (`runtime-server`, `yoursearch serve`) | v0.1 released and validated (M5) |
| v0.4 | M9 | Hybrid execution: policies designed with v0.1 and v0.3 data | M8 |
| When justified | M10 | Collection partitions | M5 benchmarks showing real need |

M6 and M7 depend technically only on M2 and *may* be developed in parallel with M3-M5 if capacity allows. They are **not part of v0.1's scope or release gate**. The recommendation is to start them after v0.1 ships, to keep focus.

**What v0.1 demonstrates end to end** (the M5 exit gate):

1. Install YourSearch.
2. Configure Markdown, MDX, and JSON sources.
3. Generate the static index.
4. Integrate a search experience.
5. Search locally in a browser.
6. Deploy to a static host.

| Milestone | Packages created | Examples created |
| --- | --- | --- |
| M0 | none (tooling only) | - |
| M1 | `core` | - |
| M2 | `config`, `indexing`, `adapters` (markdown, mdx, json), `cli` | - |
| M3 | `runtime-browser` | `examples/basic` |
| M4 | `ui` | `examples/documentation` |
| M5 | - | None (documentation example deployed to a static host) |
| M6 | `adapter-pdf` | - |
| M7 | None (url adapter added to `adapters`) | `examples/developer-portfolio` |
| M8 | `runtime-server` | - |
| M9 | None (hybrid added to `runtime-browser`) | - |
| M10 | - | - |

## 3. Milestones

### v0.1: Static Product

#### M0: Repository Foundation

**Goal:** a workspace that installs, type-checks, lints, and tests reproducibly on Linux, macOS, and Windows.

- Root `package.json` (`packageManager` pinned, scripts), `pnpm-workspace.yaml` with catalogs and the supply-chain settings (TD-02). `engines.node: ">=22.18"` on build-time packages as they're created (TD-01).
- `tsconfig.base.json` (TD-01 flags) and the project-reference layout.
- Lint and format setup (TD-18: ESLint + typescript-eslint + Prettier), including the import-restriction rules that enforce invariants I1 and I6.
- Vitest workspace configuration.
- `.gitattributes` (`* text=auto eol=lf`), `.editorconfig`, `.gitignore` (`.yoursearch/`, build output).
- CI (GitHub Actions): install with a frozen lockfile -> lint -> typecheck -> test, on `ubuntu-latest`, `macos-latest`, and `windows-latest`, across Node 22 and Node 24. A comparison job is prepared for the cross-OS determinism checks from M2.
- `scripts/check-deps.ts`: enforces the dependency rules in ARCHITECTURE section 3.1.
- `README.md`, `CONTRIBUTING.md` (including pnpm setup with and without Corepack), `SECURITY.md` (how to report vulnerabilities).

**Exit criteria:** a clean clone runs `pnpm install && pnpm lint && pnpm typecheck && pnpm test` green on all three operating systems.

#### M1: Core Search Engine Proof (`@yoursearch/core`)

**Goal:** show that the search semantics are correct, deterministic, explainable, and fast enough, using only in-memory data.

Scope:

1. **Contracts:** the types from CONTENT_MODEL sections 2-3 and ARCHITECTURE section 6.2 and section 7.1, plus error codes. `SerializedPartition` stays opaque. *(As implemented: the CONTENT_MODEL section 5 adapter types moved to M2, because they would have no consumer in M1. See TD-24.)*
2. **Analyzer** (TD-07): normalization, code-aware tokenization, index-time sub-tokens, the preserve list, offsets for snippets, the fingerprint.
3. **Engine:** the internal `SearchEngine` interface (complete match sets, no early termination) and its MiniSearch implementation.
4. **`buildIndex` / `openIndex`:** in-memory, including the canonical writer for YourSearch-owned JSON, document-store chunking (`chunkTargetBytes`, `maxChunkBytes`), and chunk IDs stored in the index.
5. **Query pipeline** (ARCHITECTURE section 7): caps, AND->OR relaxation on the unfiltered set, last-term prefix, bounded fuzzy, document signals, rounding, the one-pass filter/total/disjunctive-facet evaluation, bounded-heap page selection, hydration.
6. **Heading selection** (ARCHITECTURE section 7.3), snippets, highlights, and `suggest`.
7. **`parseManifest`:** the hand-written validator.
8. **Explain data:** the structure that `query --explain` will print in M2, including heading candidates.

Test and measurement assets:

- **Tokenizer matrix:** every row of the developer-tokenization table in TD-07 (camelCase, PascalCase, acronyms, snake_case, package names, file paths, punctuation-heavy identifiers, Unicode) plus the query-side cases.
- **Heading cases:** the section 7.3 table (title-only, heading-only, body-only, body and heading, multiple headings, duplicate text with different anchors, prefix/fuzzy vs exact, code sub-token, truncation).
- **Facets corpus:** `fixtures/corpus-facets/` (deterministically generated, >= 300 documents, matches far above the page size) checked against a brute-force oracle for totals, pagination, and disjunctive facets (ARCHITECTURE section 7.2).
- **Relevance corpus:** `fixtures/corpus-dev/`, about 80 self-authored documents, with a **golden suite** of about 60 queries and their expected top-k IDs, reviewed by a person.
- **Determinism:** shuffled input produces byte-identical serialized output. Canonical-writer unit tests.
- **Benchmarks:** the seeded synthetic corpus generator plus `vitest bench` micro-benchmarks (build, open, query by category including broad queries with facets) at 1k, 10k, and 50k documents, recorded as the first baseline. **No capacity claims.**

**Exit criteria:**

- `core` has exactly one runtime dependency and no `node:*`, DOM, or `fetch` usage (lint plus `check-deps`).
- Tokenizer, heading, facet-oracle, golden, and determinism suites are green on Linux, macOS, and Windows.
- A baseline benchmark report is committed under `benchmarks/results/`.
- The public API (ARCHITECTURE section 3.2) has been reviewed and approved before M2 builds on it.

**Out of scope:** file I/O, adapters, config files, CLI, browser runtime, UI.

**M1 closure: performance scope (TD-25).** Core type-ahead is not tuned further in M1. 50 ms keystroke-to-results is a performance goal to validate in the browser (M5), not a guaranteed core-search SLA. In Node.js the synthetic 10k corpus measures a keystroke p95 of 136-155 ms across runs, and it is over both index budgets. 50k is an unsupported stress test. Considerations carried forward are listed under M3, M4, and M5.

#### M2: Build Pipeline, Config, CLI, Markdown, MDX, and JSON

- `@yoursearch/config`: Zod schema, `defineConfig`, the JSON and TS/JS loader, path confinement, generated JSON Schema.
- `@yoursearch/indexing`:
  - the document lifecycle from CONTENT_MODEL section 4, including heading limits applied once and unique anchors
  - `SafeFileSystem`
  - the **reproducibility contract** (output-derived `buildId`, `inputFingerprint`; ARCHITECTURE section 6.3)
  - **atomic publication** (lock, staging, content-addressed move-in, manifest commit, GC; ARCHITECTURE section 6.6)
  - build budgets (SECURITY section 3.4)
  - the build report with the **publication report** (ARCHITECTURE section 3.4)
  - post-build self-check
- `ContentAdapter`, `AdapterContext`, and `DocumentDraft` contract types (CONTENT_MODEL section 5), moved here from M1.
- `@yoursearch/adapters`: `markdown`, `mdx`, `json`, with shared text and heading helpers.
- `yoursearch` CLI: `init`, `build` (`--strict`), `validate`, `query` (`--explain`, `--json`), `inspect` (`--publication`).
- Fixtures: a sample project mixing md, mdx, and json. Adversarial fixtures: binary files, YAML bombs, deep nesting, oversized files, invalid MDX, prototype keys. Cross-platform fixtures: case and Unicode file names, CRLF copies.

**Exit criteria:**

- The ARCHITECTURE section 6.3 cross-platform determinism matrix is green. The comparison job confirms the same `buildId` and file hashes on Linux, macOS, and Windows.
- The ARCHITECTURE section 6.6 atomic-publication scenarios are green on all three operating systems, including the Windows locked-manifest and POSIX concurrent-reader tests.
- Every limit in SECURITY section 3.1 that applies to these adapters is tested.
- The publication report lists included and excluded documents, published fields, truncations, and totals for the fixture project.
- `query --explain` matches the golden expectations.

**As implemented (M2, accepted 2026-12-10; see "M2 acceptance" below):** all four packages and the five CLI commands exist. The maintainer decided at the start of M2: code configs need the explicit `--allow-code-config`; the adapter contract is type-only in `core`; `FileRef.gzipBytes` is deferred to M3. These decisions and the other implementation choices are in TECHNICAL_DECISIONS TD-26.

- Fixtures: `fixtures/project-mixed` (md, mdx, and json; a Unicode file name, mixed case, a nested `index`, a draft) and `fixtures/project-adversarial` (binary file, YAML alias bomb, custom YAML tag, non-mapping frontmatter, invalid MDX, MDX ESM and expressions, prototype keys, JSON syntax and type errors, BOM). Oversized and deeply nested files, CRLF copies, and NFD names are generated by the tests.
- Cross-platform: `scripts/determinism-report.ts` now also builds both fixture projects through the full pipeline, so the existing CI comparison job checks their `buildId` and file hashes across Linux, macOS, and Windows.
- Platform-specific publication scenarios: the Windows locked-manifest test runs on `windows-latest` only, and the POSIX concurrent-reader test on Linux and macOS. The case-collision discovery test needs a case-sensitive file system.

**M2 acceptance (2026-12-10).** Accepted by the maintainer and merged to `main` through PR #2 (merge commit `7ff890a`).

- **Implementation:** passed. The 20 TD-26 decisions are accepted.
- **Cross-platform determinism:** passed. Full CI run [48357185465](https://github.com/Mahipkaushal/yoursearch/actions/runs/48357185465) on `ebdac0b`: all six test jobs (Linux, macOS, and Windows x Node 22 and Node 24) passed, and so did the determinism comparison.
  - The only later commit, `0ea77bd`, changed CI workflows and docs only. The merged tree is identical to `0ea77bd`.
  - The partial pull-request run [48379097205](https://github.com/Mahipkaushal/yoursearch/actions/runs/48379097205) on `0ea77bd` passed (Linux and Windows).
  - No full run was made on `0ea77bd` itself. Acceptance relies on the `ebdac0b` full run, because source, tests, and lockfile are unchanged since then.
- **CI policy:** TD-27 is the temporary two-tier policy. Full macOS validation remains required at every milestone acceptance and release-candidate gate.
- **Platform-specific tests** (Vitest, 22 files; `P passed | 3 expected fail | N skipped`, 556 tests in total):

  | Test | Condition | Windows (local, Node 24.23) | Linux (local container, Node 24.24, ext4) |
  | --- | --- | --- | --- |
  | `publish.test.ts`: POSIX concurrent reader during 50 rebuilds | `skipIf(win32)` | skipped, as intended | **passed** (20.9 s) |
  | `publish.test.ts`: Windows manifest held open without sharing | `runIf(win32)` | **passed** (10.5 s) | skipped, as intended |
  | `safe-fs.test.ts`: names that differ only by case | skips when the file system stores one name | skipped (NTFS is case-insensitive), as intended | **passed** (case-sensitive `/tmp`) |
  | `safe-fs.test.ts`: names that differ only by Unicode normalization | skips on normalization-insensitive file systems | passed | passed |
  | `safe-fs.test.ts`: Windows 8.3 short-path root | `runIf(win32)` | passed | skipped, as intended |
  | **Summary** | | 551 passed, 3 expected fail, 2 skipped | 551 passed, 3 expected fail, 2 skipped |

  On Linux the only tests that always skip are the two `runIf(win32)` tests. A CI Ubuntu summary of exactly `2 skipped` therefore shows that the POSIX reader and case-collision tests ran there. *CI confirmation:* the Ubuntu job logs of run 48379097205 need repository access and have not been read yet. The local runs above confirm the skip conditions and the Linux execution path.
- **Carried forward:**
  - pathological Markdown hardening: **required before v0.1** (M5, SECURITY section 2.4);
  - npm scope and CLI name verification (Q11): at the first publication preparation (M5);
  - `FileRef.gzipBytes`: decided in M3 planning. It is not added; the manifest format is unchanged (TD-28, M3-D1).

#### M3: Browser Runtime and `examples/basic`

- `@yoursearch/runtime-browser`:
  - manifest and artifact loader with `maxIndexRawBytes` checked before and during download (the manifest gains no compressed-size estimate, so there is no client-side `maxIndexTransferBytes`; the compressed budget stays a build-time gate: TD-28, M3-D1), and SHA-256 verification
  - Worker execution with automatic main-thread fallback
  - the Worker protocol (latest-wins)
  - preload strategies
  - `ClientState` with loading, error, and retry (ARCHITECTURE section 3.6)
  - the document-store LRU (`docStoreCacheBytes`)
  - the standalone Worker bundle (esbuild)
- `examples/basic`: a vanilla TypeScript page with no UI framework.
- Playwright on Chromium, Firefox, and WebKit:
  - loading and its states
  - each error code and retry (including a mid-deploy manifest change)
  - over-budget indexes (declared and streamed)
  - integrity failure
  - a CSP-strict page and the no-Worker fallback
  - cancellation and cache eviction
- **Parity suite:** Node core vs main thread vs Worker (ranked IDs, totals, facets).
- *Consideration from the M1 closure (TD-25):* type-ahead must not queue stale work. A superseded request should be cancelled or dropped before it reaches the engine, latest-wins, so that a slow three-character prefix query does not delay the next keystroke.

**Exit criteria:** parity is green in all three browsers. Every `ClientState` transition is covered by a test. The bundle-size budget is enforced in CI. The basic example works served from a plain static file server.

**As implemented (M3):** `@yoursearch/runtime-browser` and `examples/basic` exist as planned in the [M3 planning review](./reviews/M3_PLANNING_REVIEW.md) (TD-28). The approved decisions, the clarifications made during implementation, and the deviations of each step are in TD-28 and in the [M3 implementation report](./reviews/M3_IMPLEMENTATION_REPORT.md), which also maps every planned test to where it runs.

**M3 acceptance (2026-12-12).** Accepted by the maintainer at `800de7a` on branch `milestone/m3-browser-runtime`, and merged to `main` on 2026-12-12 through PR #4 (merge commit `4994515`), with `800de7a` as the merged head. Step S12 and the T-K10 follow-up (`7d6669d`, `16cfcd6`, `52862d6`) came after that merge.

- **Exit criteria:** met. Parity (T-P2, T-P3) passes in Chromium, Firefox, and WebKit in both execution modes. Every `ClientState` transition is covered (T-C1 in the browsers, and the Vitest suites). CI enforces the bundle budgets. The basic example passes T-E1 and T-E2 from a plain static server in all three browsers. Details and the per-browser skips are in the implementation report.
- **Full CI run** [48860352666](https://github.com/Mahipkaushal/yoursearch/actions/runs/48860352666) on `800de7a` (TD-27):
  - Attempt 1 (2026-12-11): GitHub cancelled both macOS jobs before they started ("The job was not acquired by Runner of type hosted even after multiple attempts"; macOS capacity, not a test failure). Every other job passed.
  - Attempts 2 and 3 (2026-12-12, all jobs re-run): every job passed. That is all six test jobs (Linux, macOS, and Windows x Node 22 and Node 24), `browsers (ubuntu-latest, Node 24)` (runtime suites 324 passed and 12 skipped, the T-I3 tests that run in Chromium only; example suite 6 passed), and the cross-platform determinism comparison over six reports from the same attempt.
  - Authoritative bundle sizes (Linux, Node 24, gzip level 9): Worker 21,592 of 22,000; client initial load 6,356 of 6,750; bundler-consumer initial load (`dist/index.js` bundled) 6,359 of 6,750; main-thread fallback 20,734 of 21,500. They equal the local Windows measurement.
- **Partial run** [48857906091](https://github.com/Mahipkaushal/yoursearch/actions/runs/48857906091) on `800de7a` (push): passed.
- **Step S12** (documentation and the browser smoke-performance harness) and the T-K10 follow-up: full CI run [48947483809](https://github.com/Mahipkaushal/yoursearch/actions/runs/48947483809) on `52862d6` (2026-12-12, attempt 1) passed. Every job passed: the six test jobs (Linux, macOS, and Windows x Node 22 and Node 24), `browsers (ubuntu-latest, Node 24)` (runtime suites 324 passed and 12 skipped, the Chromium-only T-I3 tests; example suite 6 passed), and the cross-platform determinism comparison over six reports from this run. Bundle sizes unchanged (Worker 21,592; client initial load 6,356; bundler-consumer initial load 6,359; fallback 20,734). An earlier push run on the same commit ([48945620992](https://github.com/Mahipkaushal/yoursearch/actions/runs/48945620992)) failed before any test ran, at the step that installs the browsers' Linux system packages; the full run passed that step.
- **Carried forward:** see the implementation report, section "Deferred and open items". The one test gap open at acceptance, T-K10 (no runtime-level test for a chunk missing an indexed document with integrity unavailable), was closed afterwards by the test-only commit `16cfcd6` (implementation report, section 7).

#### M4: Search UI and `examples/documentation`

- `@yoursearch/ui`:
  - the framework-free controller: combobox and listbox model, debounce, keyboard, filters, and loading, error, and retry presentation states
  - React bindings: `SearchBox`, `SearchDialog`, `SearchResults`, `SearchFilters`, `Highlight`
  - `styles.css` with custom properties
- `examples/documentation`: React + Vite, indexing this repository's `docs/`.
- *Consideration from the M1 closure (TD-25):* the controller's input debounce (120 ms, SECURITY section 2.8 and section 3.4) and the runtime's cancellation together bound the work per typing burst. Tune both against the M5 measurements, not against Node.js core numbers.
- Accessibility: axe checks in Playwright, keyboard-flow tests, status announcements through a live region (loading, error, result count), and a manual screen-reader checklist (NVDA on Windows and VoiceOver on macOS) recorded in the PR.

**Exit criteria:** zero axe violations at WCAG 2.2 AA level. Keyboard flows (open, navigate, select, escape, filter, retry) pass. No `dangerouslySetInnerHTML` (enforced by lint).

**Planned (M4, approved in planning 2026-12-12):** the [M4 planning review](./reviews/M4_PLANNING_REVIEW.md) (revision 2) and TECHNICAL_DECISIONS TD-29 hold the approved decisions M4-D1 to M4-D22, the test plan, and steps S0-S11. The work happens on branch `milestone/m4-ui`. The review's acceptance criteria (section 14) extend the exit criteria above:

- **Accessibility evidence:** zero axe violations is necessary but not sufficient. The manual NVDA and VoiceOver validation is mandatory.
- **React lanes:** React 19, plus a required reduced React 18.3 lane.
- **Sizes:** the UI bundle sizes are measured, with no UI budget approved yet.
- **Documentation example:** it runs from a plain static server under the strict CSP.

Deployment of the example, its base path, and budget calibration stay in M5.

**Implemented (M4; accepted 2026-12-23):** steps S0-S9 and S11 on `milestone/m4-ui`, with post-S11 fixes; the [M4 implementation report](./reviews/M4_IMPLEMENTATION_REPORT.md) records the evidence. The documentation example also renders the documents' Mermaid diagrams at build time and is styled with Tailwind CSS (maintainer requests, TD-29).

**M4 completion criteria (TD-30, 2026-12-22).** Mandatory, product:

1. The automated gates green: `pnpm verify`, `pnpm bundle-size` (M3 budgets), the runtime, basic, and `ui` browser suites (React 19 and 18.3), zero axe violations in every A-1 and DOC-8 state, and the keyboard, focus, and announcement regression tests (M-3, M-4, and M-5 included).
2. Product defects fixed: **F-13** (the scrolling results listbox was a Tab stop in Chromium and Firefox) and **F-14** (inline `SearchBox` and `SearchResults`: "Load more" and "Try again" were not reachable with Tab) are resolved.
3. The post-S11 work (M-3 result rows, M-4 focus after a selection, F-13, F-14) approved and committed (locally, 2026-12-22).
4. The single push, and the full CI tier green on the head commit (S10): met, push run [51127816444](https://github.com/Mahipkaushal/yoursearch/actions/runs/51127816444) (partial tier) and full run [51130736619](https://github.com/Mahipkaushal/yoursearch/actions/runs/51130736619) (attempt 3), both green on `1c6fd61`.

Deferred, not M4 or release prerequisites: the [manual screen-reader checklist](./reviews/M4_MANUAL_ACCESSIBILITY_CHECKLIST.md) (NVDA confirmation of M-3 to M-5, M-10 to M-12, NVDA + Chrome, VoiceOver + Safari; the 500 ms delay stays provisional), documentation-site presentation (F-4, F-5, F-12), F-1 while it stays isolated to the documentation site's diagram tests (tests unchanged), and `ui` polish F-6, F-8, F-9.

#### M5: Static Release Gate (v0.1)

*The list below is the original M5 plan. For v0.1 its scope is replaced by the approved release path further down (TD-30, approved with qualifications as TD-31). Items of this list that the release path does not name are deferred after v0.1.*

- **Full static benchmark suite** (SECURITY section 5): download, JSON parsing, deserialization, transient and steady memory, time to first result, and query latency on the reference desktop and mobile profiles. The section 3.4 limits and section 4.4 tiers are calibrated, or confirmed, from the data.
  - *From the M1 closure (TD-25):* measure browser keystroke-to-results, including three-character prefixes, against the 50 ms desktop and 100 ms mobile targets. Core prefix semantics, exact totals, and facets were deliberately left unchanged in M1, so this is the first measurement that decides whether further work is needed.
- **End-to-end journey test:** a scripted run of the six steps (section 2) against `examples/documentation`, ending with Playwright searching the deployed static output.
- **Static deployment:** guides for GitHub Pages, Netlify, Cloudflare Pages, and Vercel, covering cache headers, including hosts that can't set them (Q17). `examples/documentation` is deployed to the chosen host from CI.
- **User documentation:**
  - getting started
  - a configuration reference generated from the JSON Schema
  - Markdown, MDX, and JSON adapter guides, and custom adapters
  - relevance tuning with `--explain`
  - UI theming
  - the security guide: content exposure and the publication report, CSP, and trusted configs vs untrusted PRs
- **Release tooling:** Changesets, CI publishing with npm provenance, license check, `SECURITY.md` process.
- **Carried from M2 (required before v0.1):**
  - **Pathological Markdown hardening.** Parser time on adversarial Markdown is not bounded yet: deeply nested emphasis is roughly quadratic, about 43 s at 20,000 levels (SECURITY_AND_PERFORMANCE section 2.4). A pre-parse structural budget, or an equivalent deterministic bound, must land with tests before v0.1 is released.
  - **npm package scope and CLI name** (Q11): verify and reserve the names when the first publication is prepared, before anything is published.
  - **Full cross-platform validation** (TD-27): every release candidate needs a full CI run (Linux, macOS, and Windows, plus the determinism comparison) on its head commit.

**Exit criteria:** the v0.1 success criteria in PRODUCT_VISION section 8 are met. Pathological Markdown parsing is bounded. **v0.1 is released.**

**Release path (proposed 2026-12-22, TD-30; approved in principle with qualifications 2026-12-24, TD-31).** The shortest path to a production-ready v0.1 that a site can install from npm. For v0.1 it replaces the M5 scope above, and PRODUCT_VISION section 8 is amended to match. The [M5 planning review](./reviews/M5_PLANNING_REVIEW.md) holds the findings, the steps S0-S8, and the acceptance criteria. Every step stops for approval; nothing is pushed in S0, and from S1 on each approved step is pushed after local validation.

- **Mandatory for v0.1:**
  1. **Pathological Markdown hardening** (carried from M2): a deterministic pre-parse work-estimate budget for Markdown files, MDX files, and JSON fields with `contentFormat: 'markdown'`, GFM table cells included, with adversarial tests (review section 5.A). The algorithm and its limits are designed and validated in step S1; no limit is fixed yet.
  2. **Publishable packages:** the names `yoursearch` and `@yoursearch/*` are retained (TD-31). Make the seven packages publishable: no `private`, `repository` metadata, `files`, licence, `engines`, no `.tsbuildinfo` or size report in the tarball, and no source-map files that point to sources the tarball does not contain. Keep the version constants equal to `package.json`. Ship the config JSON schema with the CLI package (chosen direction). Keep `check-deps` and the export maps as they are. Ownership of the npm namespace is verified separately before any publication (TD-31, open). *Status (S2, 2026-12-25):* implemented; `pnpm build:publish` and `pnpm check-packages` verify the seven tarballs (exact contents, manifests, independent installation), and `pnpm check-licenses` checks the production licences. Nothing is published.
  3. **Release tooling, minimal:** Changesets; a CI publish job with npm provenance, preferring npm trusted publishing from the first release if it is technically supported; the licence check and `pnpm audit`; `SECURITY.md`; a rollback runbook. Every publication, a release candidate included, needs a separate maintainer authorization. *Status (S3, 2026-12-25):* implemented (`RELEASING.md`); the release workflows run for the first time after the merge to `main`. The npm organization, the bootstrap, the trusted publishers, and the GitHub settings are open maintainer actions, and the gates U-14 and U-15 block every approval (TD-31).
  4. **Consumer journey test from packed tarballs:** install the packed packages into a fresh project, configure Markdown, MDX, and JSON sources, build the index with the CLI, serve the static output, and search it in a browser through `ui` (React 19 and 18.3). It covers a Vite production build and `vite dev`, the no-bundler path, and pnpm as well as npm. Release-candidate validation includes Node 26 and the minimum, Node 22.18.0. *Status (S4, 2026-12-27):* implemented (`scripts/consumer-journey.ts`), as a job of the full CI tier, and accepted (TD-31). Open: the same test with the packages from npm, right after the first publication.
  5. **Integration documentation, minimal:** getting started; the configuration reference; `ui` integration and theming (including focus after a selection in a single-page application, the M-4 pattern); static hosting essentials (cache headers: `manifest.json` revalidated, hashed artifacts immutable); the content-exposure and CSP notes. **Hosted on GitHub Pages** (TD-31): the deployment of `examples/documentation`, with base-path support, is part of M5. It does not block the npm publication.
  6. **A performance sanity check:** keystroke-to-results, desktop and throttled mobile, with the smoke harness extended. Corpora: 1,000 documents (normal-project validation), 10,000 (large-project validation), and 50,000 (stress diagnostics only, not a v0.1 support commitment). Recorded; budgets are not recalibrated. Open: the release-blocker criteria, and how the 10,000-document corpus relates to the default index budgets (TD-31).
  7. **The full CI tier** (TD-27) on the release candidate, then **publish v0.1.0**, each publication separately authorized. *Status (S7, 2027-01-01):* version 0.1.0 is prepared, with its release notes, and not released. The full CI tier and the dry run of the release workflow passed on the merged commit `69d3365` (TD-31). The tag and everything on npm are still to come.
- **Deferred after v0.1:** per-host guides beyond GitHub Pages (Netlify, Cloudflare Pages, Vercel); the full benchmark suite and budget calibration (including any UI budget); the manual screen-reader pass; documentation-site presentation work.

### After v0.1

#### M6: PDF Adapter (`@yoursearch/adapter-pdf`), v0.2

- The hardened pdf.js configuration and `worker_threads` pool with timeouts and heap limits (SECURITY section 2.1).
- Document and page split modes, outline headings, metadata mapping. New publication-report reason codes (`PDF_NO_TEXT`, `PDF_ENCRYPTED`).
- Fixtures: generated text PDFs plus adversarial ones (encrypted, image-only, malformed xref, oversized, deeply nested objects, slow to parse).

**Exit criteria:** every SECURITY section 2.1 safeguard has a test. A hostile PDF can't crash or hang a build. Determinism holds across the three operating systems.

#### M7: URL Adapter and SSRF Guard, v0.2

- `SafeFetcher` (SECURITY section 2.3) with the complete test matrix: IPv4, IPv6, IPv4-mapped and embedded IPv6, private and link-local ranges, mixed DNS answers, per-hop redirect revalidation, DNS rebinding, decompression limits, timeouts.
- robots.txt handling per RFC 9309, respected by default with a per-source opt-out (SECURITY section 2.2).
- The `url` adapter with HTML extraction, cache, conditional requests, and `--offline`.
- `examples/developer-portfolio`: md, json, pdf, and urls together (styling per Q9).

**Exit criteria:** every row of the SECURITY section 2.3 test matrix passes. `--offline` builds are byte-identical given a cache.

#### M8: Server Runtime, v0.3

- **Starts only after v0.1 has shipped** and the static runtime has been validated.
- `@yoursearch/runtime-server`: `createSearchService` (verified loading, validate-then-swap reload), the Fastify server (endpoints from ARCHITECTURE section 8.2, rate limiting, CORS, cache headers, no query logging), and `yoursearch serve`.
- The parity suite is extended to include the server.
- Server limits from SECURITY section 3.5. Authentication stays out of scope (Q15).

**Exit criteria:** four-way parity is green. Endpoint, validation, rate-limit, and reload tests pass with Fastify `inject()`.

#### M9: Hybrid Execution, v0.4

- Design first: hybrid policies (static-first and server-first candidates, ARCHITECTURE section 5.3), timeouts, failure thresholds, and build-mismatch handling, specified with data from v0.1 and M8. A design review happens before any code.
- Then implement them in `runtime-browser` behind the existing `SearchClient` interface, adding response fields such as the execution path only now.
- Fallback scenario tests: timeouts, 5xx, 429 with `Retry-After`, integrity failure, over-budget index, server down while static is loading.

**Exit criteria:** the approved design is implemented. Every fallback scenario is covered by an automated test. v0.1 UI code works unchanged.

#### M10: Partitions (Only if Justified)

- Starts only if M5 or later benchmarks show real corpora exceeding the supported envelope.
- Collection partitions with the merge semantics chosen in Q8, plus the corresponding benchmark updates.

## 4. Recommended First Implementation Milestone

**Do M0 and M1 together as the first unit of work.**

- M1 tests the core technical bet at the lowest cost: MiniSearch behind our analyzer, deterministic ranking, complete-match facets, heading selection, and snippets, with no I/O, browser, or UI.
- M0 on its own produces a workspace with nothing to test. M1 gives the Linux, macOS, and Windows CI matrix real work immediately.
- The M1 exit review fixes the `core` public API before the build pipeline, runtime, and UI are built on it.

Suggested order within M0+M1:

1. Workspace tooling and CI (M0).
2. Contract types and error codes.
3. Analyzer, with the full developer-tokenization matrix.
4. MiniSearch engine wrapper, `buildIndex`/`openIndex`, canonical writer, serialization round trip, determinism tests.
5. Query pipeline: caps, relaxation, signals, rounding, the one-pass filter and facet evaluation with the oracle suite, page selection.
6. Heading selection with its case suite. Snippets, highlights, suggestions.
7. Relevance fixture corpus and golden suite.
8. Synthetic generator and baseline micro-benchmarks.
9. API review checkpoint, then stop for approval before M2.

## 5. Project Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Whole-index loading limits the static corpus size more than users expect | High | Medium | Hard, measured limits (SECURITY section 3.4). Build fails with guidance. Clear docs. Partitions (M10) or server (M8) are later options. |
| Exact facets cost time linear in matches for broad queries | Medium | Medium | Benchmarked as its own category. `facets: false`. Budgets validated in M5 before release. |
| MiniSearch limits (no phrases, whole index in memory) become blocking | Medium | Medium | Engine abstraction (TD-04). Opaque serialization. Benchmarks in M1 and M5. |
| Last-bit floating-point differences between JS engines reorder results | Low | High (breaks parity) | Score rounding and `id` tie-break (ARCHITECTURE section 9.1). Parity suite in three browsers. |
| OS-specific non-determinism (paths, CRLF, Unicode file names, sort order) | Medium | High (breaks I3) | Reproducibility contract and the cross-OS matrix from M2 (ARCHITECTURE section 6.3) |
| Windows file locking breaks publication (antivirus, dev servers) | Medium | Medium | Manifest commit with bounded retries. Previous output is never damaged. Tested with real locked handles (ARCHITECTURE section 6.6). |
| Static hosts with fixed cache headers serve a stale `manifest.json` after a deploy | Medium | Low | Old hashed files 404 -> `INDEX_FETCH_FAILED` -> a retry re-fetches the manifest with `no-cache`. Documented per host (Q17). |
| Heading anchors don't match the site renderer's anchors | High | Medium | `github` slugger default (matches rehype-slug), configurable slugger, integration doc |
| Static index exposes content unexpectedly | Medium | High | Publication report on every build. Exposure documentation (SECURITY section 2.10). |
| Scope creep (server, hybrid, semantic/LLM search, crawling) delays v0.1 | Medium | High | Release boundaries (section 2). Explicit non-goals (PRODUCT_VISION section 4). No placeholder APIs. |

## 6. Open Technical Questions

### 6.1 Resolved in Revision 2

| # | Question | Decision |
| --- | --- | --- |
| Q1 | One record per document or per heading section? | **One public record per document.** Heading-level matching through the stored, ordered heading list (ARCHITECTURE section 7.3). |
| Q2 | Default `store.content`? | **`'excerpt'`**, with `'full'` and `'none'` available. Exposure is made visible through the publication report. |
| Q3 | Minimum Node version? | **`>=22.18`** for build-time and server packages (TD-01). |
| Q5 | robots.txt by default? | **Respected by default**, with a per-source opt-out (SECURITY section 2.2). |
| Q12 | Query syntax in v0.1? | **None.** Structured `filters` only. |

### 6.1b Resolved at M0/M1 Approval

| # | Question | Decision |
| --- | --- | --- |
| Q6 | Phrase queries? | **No exact-phrase search in v0.1.** Quote characters are separators, so quoted words are searched as ordinary terms. This limitation is documented in `@yoursearch/core`'s README. |
| Q10 | Lint and format tooling? | **ESLint + typescript-eslint + Prettier.** |
| Q13 | Custom analyzer functions? | **No.** Analyzer configuration stays declarative and serializable (`AnalyzerOptions` in the manifest). |
| Q16 | macOS in CI? | **Yes.** The CI matrix is Linux, macOS, and Windows x Node 22 and Node 24. *Temporarily (TD-27):* ordinary pushes and PRs run Linux and Windows only; the full matrix runs manually and is required before milestone acceptance and release candidates. |

### 6.1c Resolved in M4 and M5 Planning

| # | Question | Decision |
| --- | --- | --- |
| Q9 | Should an example use Tailwind to show headless styling? | **Yes, decided in M4** (TD-29, step S9, maintainer request): `examples/documentation` is styled with Tailwind CSS as development dependencies of that example only. The `ui` package stays plain CSS (TD-12). |
| Q17 | Which static host is the reference deployment for the v0.1 demonstration? | **GitHub Pages** (TD-31, decision D-8): the documentation is hosted there as part of M5. Guides and tests for other hosts, including one that allows custom headers, are deferred after v0.1. |

### 6.2 Open

Each has a recommendation, so work can go ahead on that default unless the maintainer decides otherwise. **Blocking** is the milestone that needs the answer.

| # | Question | Recommendation | Blocking |
| --- | --- | --- | --- |
| **Q4** | Derive modification dates from git history (`dates.fromGit`)? | Not in v0.1. Frontmatter dates only. Possibly an opt-in later (deterministic per commit, but needs full clone depth in CI). | M2 |
| **Q7** | CJK support through a deterministic bigram analyzer mode? | Document the limitation in v0.1. Add an opt-in analyzer mode (which bumps the analyzer version) after v0.1, with native-speaker fixtures. | M5 |
| **Q8** | Cross-partition result merging: grouped results, global statistics, or server-only? | Grouped results first, decided only if partitions are justified at all | M10 |
| **Q11** | Are the `@yoursearch` npm scope and `yoursearch` package name available? | **Settled 2026-12-29:** the maintainer owns the organization `yoursearch` and all seven names (TD-31). Before that (2026-12-24): `yoursearch` and `@yoursearch/*` are retained. On 2026-12-23 every package name returned 404 from the npm registry; ownership of the `@yoursearch` scope cannot be checked anonymously. No npm organization is created, no fallback scope is chosen, and nothing is published until namespace ownership and the publishing strategy are verified separately. If a name changes later, update the package manifests, `scripts/check-deps.ts`, the `$schema` path written by `init`, and the docs. | M5 (before any publication) |
| **Q14** | When should framework integrations (Vite, Astro, Next.js build plugins) arrive? | After v0.1, as thin wrappers over `@yoursearch/indexing`. Confirm at the M5 release review. | M5 |
| **Q15** | Should the server support authentication for private knowledge bases? | No. Document an auth-proxy setup. | M8 |
