# M4 Planning Review: Search UI and `examples/documentation`

> **Approved planning record (revision 2).** Revision 1 was reviewed by the maintainer on 2026-12-12. Decisions M4-D1 to M4-D22 are **approved in principle, with the qualifications and the seven required revisions recorded below**; revision 2 applies those revisions. The decisions are recorded in [TECHNICAL_DECISIONS TD-29](../TECHNICAL_DECISIONS.md#td-29-m4-search-ui-decisions-approved-in-planning-2026-12-12). **Nothing here is implemented yet.** Prepared against `origin/main` at `c6be87f` (the PR #5 merge that completed M3); M4 work happens on branch `milestone/m4-ui`, created from that commit.

**How to read the tags** (the same scheme as the [M3 planning review](./M3_PLANNING_REVIEW.md)):

- **[E]** existing implementation or contract, verified in the code at `c6be87f`
- **[D]** existing documented design (docs only, not implemented)
- **[N]** new recommendation from this review
- **[A]** a decision that needed maintainer approval (all are now approved in principle; see "Approval Status" and section 16)

Decisions are numbered **M4-D1 to M4-D22** (section 16). Test IDs are defined in section 11. The APIs in this document are the **approved design direction**. Their final TypeScript is written step by step and reported at each step, as in M3. A change to an approved contract needs the maintainer's approval at that step.

## Revision 2: Approval and Required Revisions (2026-12-12)

**Qualifications attached to the approval:**

- **M4-D3 and M4-D16 (dependency kinds and new dependencies).** Before the package manifest is finalized, the implementation must **verify the generated declaration imports and the package manager's behaviour**. That means:
  - which specifiers tsc writes into `dist/**/*.d.ts`;
  - how pnpm (with `strictPeerDependencies: true`) resolves a workspace peer and an optional peer;
  - what a consumer project needs to install.

  The results are reported at the step that writes the manifest entry (S1 for core and runtime-browser, S4 for React), before the entry is final.
- **M4-D4:** the reduced React 18.3 test lane is **required**, not optional.
- **M4-D13 and the 500 ms announcement delay (section 5.11)** stay **provisional**. The debounce is tuned with M5 data. The announcement delay is fixed only after the manual NVDA and VoiceOver validation (section 8.6).
- **M4-D20:** the UI bundle sizes are **measured only**. No new budget is approved. A budget proposal follows the S7 measurement and needs its own approval.
- **M4-D21:** deployment base-path support stays in **M5**.
- **M4-D22:** the fault-injecting server is reused **for tests only**.

**Required revisions, and where revision 2 applies them:**

| # | Revision | Where |
| --- | --- | --- |
| 1 | **Disconnect and reconnect (M4-D6).** Disconnect aborts the controller's request. Reconnecting to the same client must not deduplicate an interrupted request merely because its key is unchanged. Completed results are distinguished from unsettled or aborted requests. | Section 5.4 (dedupe rule), section 5.12 (request records, reconnect rules), tests C-L3, C-L8, C-L9 |
| 2 | **Middle click (M4-D9).** `SelectionModifiers` carried no mouse-button information, although the document promised middle-click support. **Middle-click support is removed from M4**: no `auxclick` handling. Options stay non-interactive; no anchors or other focusable controls are nested in options. | Section 5.9, section 6.3, test C-S2, R-17 |
| 3 | **`useSearchClient(factory)`.** Changing factory references are defined (ignored after the first setup; an inline factory never recreates the client). Ownership, cleanup, and StrictMode effect replay are specified. Tests cover setup, cleanup, and setup again. | Section 6.2, section 6.6, test R-16 |
| 4 | **External `ABORTED`.** How an external `ABORTED` is distinguished from the controller's own cancellation is specified before any warning is emitted. | Section 5.10, test C-Q7, C-Q10 |
| 5 | **The 500 ms announcement delay** stays provisional until the manual NVDA and VoiceOver validation. | Section 5.11, section 14, section 16 |
| 6 | **Zero axe violations are not proof of WCAG conformance.** Manual accessibility validation remains mandatory. | Section 8.5, section 14 |
| 7 | **Negative fixtures** for unsupported Markdown and MDX constructs in the documentation renderer. | Section 9.5, test DOC-2N |

## Approval Status

| Status | Items |
| --- | --- |
| **Approved in principle** | M4-D1, D2, D5, D7, D8, D9 (revised: no middle click), D10, D11, D12, D14, D15, D17, D18, D19, D21, D22 |
| **Approved, revised in revision 2** | M4-D6 (request records and reconnect rules, section 5.12; `useSearchClient` contract, section 6.2) |
| **Approved with a verification condition** | M4-D3 and M4-D16: the declaration imports and package-manager behaviour are verified before the manifest entries are final; exact dependency versions are chosen at their steps under TD-02, and the axe-core license is confirmed at admission |
| **Approved with a required test lane** | M4-D4: React `^18.3 \|\| ^19` with a reduced React 18.3 Playwright lane (R-15) |
| **Provisional** | M4-D13 (120 ms debounce; tuned with M5 data); the 500 ms announcement delay (section 5.11; fixed after the manual screen-reader validation) |
| **Measurement only, no budget approved** | M4-D20 (UI bundle sizes; a budget proposal after S7 needs its own approval) |
| **Unresolved (to be settled during implementation and reported)** | R3 (whether the runtime's main-thread executor runs in Node for C-I tests); R4 (Vite dev behaviour for the installed runtime's Worker URL); R5 (`<dialog>` cancel and close-watcher differences); the shape of the React 18.3 lane's aliased dependencies (S4) |
| **Deferred outside M4** | Per-caller lanes in the runtime (a future runtime decision, not planned); prerendering the documentation site (M5, with the deployment); deployment base path, host deployment, and host guides (M5); middle click and other "open in new tab" gestures beyond Ctrl/⌘ (later, if wanted); the M3 carry-forwards listed in section 2.11 (M5 or separate changes) |

---

## 1. Executive Summary

M4 delivers the search experience on top of the M3 browser runtime: a framework-free controller, thin React bindings, five components, an optional CSS theme, and a React + Vite documentation site that indexes and searches this repository's own documentation.

**Proposed shape:**

- **One new package, `@yoursearch/ui`** **[N][A]**, with the subpaths `./controller` (framework-free, DOM-free), `./react` (bindings and components), `./styles.css`, and `./base.css`. It follows ARCHITECTURE section 2.3: the package is split into `ui-core` and `ui-react` only when a second framework binding exists. **One new example, `examples/documentation`.**
- **No change to `@yoursearch/core`, `@yoursearch/runtime-browser`, the manifest format, the CLI, the M3 bundle budgets, or the CI workflow files** **[N][A]**. The UI consumes only the public `SearchClient` interface. It does not index, rank, process queries, hydrate documents, schedule requests, or manage Workers.
- **The controller owns interaction, not execution.** It holds the query text, the debounce timer, the request sequence (so stale responses are never rendered), the combobox state (expanded, active option), the selected filters, pagination, selection, the presentation of loading, errors and retries, and live-region announcements. It receives the client through `connect(client)`, so it can be created during server rendering without a client.
- **React is a binding, not an owner.** Components read the controller through `useSyncExternalStore` and forward events to it. No React code calls `client.search()`.
- **Styling:** plain CSS inside `@layer yoursearch`, `--ys-*` custom properties, stable `ys-*` class hooks, dark mode, reduced motion, and forced colors. No Tailwind anywhere in the published package (TD-12). No inline `style` attributes, so components work under the strict CSP from M3.
- **Accessibility is part of the design:** the WAI-ARIA APG combobox pattern (focus stays in the input; options are referenced with `aria-activedescendant`), a native modal `<dialog>`, and a polite status region. M4 exits with zero axe violations at WCAG 2.2 AA, passing keyboard flows in Chromium, Firefox, and WebKit, and a recorded manual NVDA and VoiceOver pass.

**Findings against the M3 public API.** None blocks M4, and none needs a runtime change. Each has an answer on the M4 side (section 2.10):

1. **Latest-wins is per client lane, not per caller.** Two controllers that share one client abort each other's searches. M4 therefore uses **one controller per client** (M4-D5).
2. **The client does not expose the manifest's query settings** (`maxOffset`, `maxLimit`, the filter fields). The controller takes `maxOffset` as an option and learns the filter fields from response facets.
3. **`createSearchClient` must not run during server rendering.** A relative `manifestUrl` needs `document.baseURI`, and `preload: 'idle'` would start a load on the server. The React binding therefore creates clients only in effects.
4. **An empty query returns no results.** Filters cannot be used to browse without query text, so the filter UI appears only after a query.
5. **Vite dev pre-bundling may break the Worker URL.** The runtime creates its Worker from `new URL('./worker.js', import.meta.url)`, and pre-bundling could move that file. The risk is verified and documented in the example (R4).

**Findings in the repository's own rules:**

- `scripts/check-deps.ts` rule 2 rejects React as a dependency of any package other than `@yoursearch/ui`, so a React example is rejected as written (M4-D17).
- TD-13 deliberately excludes jsdom and Testing Library. React behaviour is therefore tested in real browsers, and server rendering in Node with `react-dom/server`.
- `axe-core` is licensed MPL-2.0, as a development-only dependency (M4-D16).
- Repository-root path confinement prevents the example's config from reading `../../docs` directly (M4-D18).

**Sequence:** twelve steps, S0-S11 (section 13). The controller (S1-S3) comes before React (S4-S6). Packaging and size come next (S7), then the documentation example (S8-S9), CI wiring (S10), and acceptance (S11). Every step stops for review.

---

## 2. Current M3 Baseline

### 2.1 Repository state

| Item | Observed | Tag |
| --- | --- | --- |
| Branch and HEAD | Revision 1 was prepared on `milestone/m3-browser-runtime` at `66b50f5` (clean). Revision 2 and S0 are on **`milestone/m4-ui`, created from the fetched and verified `origin/main` at `c6be87f`** | [E] |
| `origin/main` | `c6be87f` (PR #5 merge; parents `4994515` and `66b50f5`); tree identical to `66b50f5` | [E] |
| Local `main` | Was `c09d7b5` (stale) at revision 1; fast-forwarded to `origin/main` (`c6be87f`) on 2026-12-12 before `milestone/m4-ui` was created. The stale ref was not used | [E] |
| Workspace | `packages/{core,config,indexing,adapters,cli,runtime-browser}`, `examples/{basic,m1-playground}`, `benchmarks`; pnpm 11.29.0, Node >= 22.18, TypeScript 6.0.3, esbuild 0.28.2, Vitest 5.1.2, Playwright 1.65.2 | [E] |
| UI-related code | None. No `.tsx` file, no React in the lockfile, no `packages/ui` | [E] |
| Vite | `vite@8.4.0` is already in the lockfile as a Vitest dependency | [E] |

### 2.2 Packages and public exports relevant to M4

| Package | Exports | Relevance |
| --- | --- | --- |
| `@yoursearch/core` | `.` (search API, types, `YourSearchError`), `./errors` (`YourSearchError`, `ErrorCode` only) | Types of requests, responses, results, highlights, facets, filters |
| `@yoursearch/runtime-browser` | `.` (`createSearchClient`, `SearchClientError`; types `SearchClient`, `SearchClientOptions`, `ClientState`, `ClientErrorCode`), `./worker` | The only execution API the UI uses |
| `yoursearch` (CLI) | bin `yoursearch` | Builds the documentation example's index |
| `@yoursearch/adapters` | `markdown`, `mdx`, `json` | Indexing only; the example does not import it at run time |

### 2.3 Core search API facts the UI depends on [E]

- `SearchRequest`: `q`, `limit` (default 10, at most 50), `offset` (at most 500), `filters`, `prefix`, `fuzzy`, `facets` (`packages/core/src/query/contracts.ts`). Defaults and caps come from the manifest. Out-of-range values reject with `YourSearchError('QUERY_INVALID')` (`query/request.ts`, `intOption`).
- `SearchResponse`: `buildId`, `query { q, terms, relaxed, truncated }`, exact `total`, `results`, optional `facets`.
- `SearchResult`: `id`, `score`, `document` (`StoredDocument`: `title`, `url`, `type`, `tags`, `headings`, ...), `snippet { text, highlights }`, `titleHighlights`, optional `bestHeading { text, anchor?, url }`, `matchedTerms`.
- **Highlights** are `[start, end)` UTF-16 offsets. Core merges and sorts them (`query/snippet.ts`, `mergeRanges`), but the UI must still treat them defensively: clamp, sort, and merge, as `examples/basic/src/highlight.ts` does.
- **An empty or whitespace-only query matches nothing.** `normalizeQueryText` trims; with zero terms the engine returns no hits (`engine/minisearch.ts`, `if (query.terms.length === 0) return []`). The parity suite includes `{ q: '' }`.
- **Filters:** OR within a field, AND across fields. A field that is not a filter field of the index is `QUERY_INVALID`. **Facets are disjunctive:** a field's counts ignore its own selection. Selected values are returned even with a count of 0 (ARCHITECTURE section 7.2). With `facets: false`, filters still apply but nothing is counted.
- **Pagination:** `limit` and `offset` over a total order (rounded score descending, then `id` ascending), so consecutive pages never overlap or skip. Every page re-runs the full query: there is no match-set cache between pages (ARCHITECTURE section 7.2).
- `suggest()` exists (`SuggestRequest`, `SuggestResponse`); M4 does not need it (M4-D10).
- Error codes from core: `QUERY_INVALID`, `INVALID_SETTINGS`, `INVALID_DOCUMENTS`, `CHUNK_TOO_LARGE`, `INDEX_FORMAT_UNSUPPORTED`, `ANALYZER_MISMATCH`, `DOCSTORE_INVALID`, `ABORTED`.

### 2.4 Runtime API and `ClientState` behaviour [E]

From `packages/runtime-browser/src/client.ts`:

- `createSearchClient(options)` validates its options synchronously and throws `TypeError` on invalid ones. A relative `manifestUrl` resolves against `document.baseURI`; **without `document`, only an absolute URL is accepted** (`url-rules.ts`, `resolveManifestUrl`). `preload: 'eager'` queues a microtask; `'idle'` uses `requestIdleCallback`, or `setTimeout` where it is missing.
- **`ClientState`** is a frozen discriminated union: `idle`; `loading { loadedBytes, totalBytes | null }`; `ready { execution, integrity, fallback? }`; `error { error { code, message, retryable } }`. A new object is published on every change, and state objects are never mutated, which suits `useSyncExternalStore`.
- **`subscribe(listener)`** calls the listener on every change **after** subscribing. It does **not** call it immediately, so a consumer reads `client.state` first. Listeners run synchronously in subscription order; a throwing listener does not stop the others.
- **`search()` while `idle` starts loading.** Requests queue until the generation is attached. **While in `error`, calls reject at once with the stored error.**
- **`preload()` never rejects.** In a retryable `error` it is the retry; in a non-retryable one it does nothing.
- **`ready -> error`** happens when a generation is lost (chunk 404 or 410, integrity failure) or the Worker fails after `ready` (`WORKER_FAILED`). Every outstanding request rejects with the same error.
- **`destroy()`** freezes the state. Later calls reject with `ABORTED`, and subscribers receive nothing more.
- **Errors:** every rejection is a `YourSearchError` (core) or a `SearchClientError` (client, with `retryable`). **Both classes can carry the code `ABORTED`.** The README says to handle errors by `code`.

### 2.5 Scheduler semantics [E]

From `packages/runtime-browser/src/scheduler.ts` (TD-28 M3-D7):

- **One engine slot per client**, shared by two **lanes**, `search` and `suggest`.
- **Strict latest-wins per lane:** a new request supersedes every unsettled request *in its lane*. Queued requests are dropped; dispatched ones have their result discarded. Both reject at once with `SearchClientError('ABORTED')`.
- **A dispatched engine query cannot be interrupted.** It runs to completion, and its result is discarded.
- **Caller signals** settle a request at once with `ABORTED`. They are never forwarded to core.
- **One delivery point:** a response is delivered only if its request is unsettled, its generation is the current valid one, and its `buildId` matches.

**Consequence for M4:** the lanes belong to the *client*. Every caller of `client.search()` competes in the same lane (section 2.10, finding F1).

### 2.6 `examples/basic` [E]

A vanilla TypeScript page using the standalone client:

- It calls `preload()` on focus.
- It sends a search and a suggestion on every keystroke, with no debounce, and ignores `ABORTED`.
- It renders highlights as text nodes and `<mark>` elements (`src/highlight.ts`, `segments`).
- It checks link targets with `safeHref` (http(s) or relative only).
- It shows a "Try again" button for retryable errors.
- ESLint forbids `innerHTML` and similar APIs in its `src/`.
- It runs under `STRICT_CSP` (`default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; style-src 'self'; ...`).

The M4 controller formalizes exactly this consumer behaviour: intent preload, latest-wins handling, safe rendering, and retry.

### 2.7 Config, indexing, and the content model facts the example depends on [E]

- **Project root = the directory of the config file** (`packages/config/src/load.ts`). Every configured path is confined to it: absolute paths, `..` escapes, and symbolic links leading outside are rejected.
- Document URLs are root-relative or absolute `https:`. They stay root-relative in the artifacts, and fragments are removed. `bestHeading.url` adds `#anchor` at query time (CONTENT_MODEL section 4.2).
- Heading anchors come from the `github` slugger, which matches `rehype-slug`. They are generated before the title heading is removed (CONTENT_MODEL section 4.6, TD-26). A site renderer must produce the same anchors, or deep links break (roadmap risk "heading anchors don't match").
- MDX is parsed, never executed. JSX children are indexed; `excludeComponents` and `indexAttributes` are available (CONTENT_MODEL section 6.2).
- JSON records are mapped field by field, with `records`, `map`, URL templates, and metadata (section 6.3). The unified packages (`remark-parse` 11.0.0, `remark-gfm` 4.0.1, `remark-mdx` 3.1.1, `remark-frontmatter` 5.0.0, `github-slugger` 2.0.0, `unified` 11.0.5) are already exact-pinned in `@yoursearch/adapters`.

### 2.8 Testing, linting, formatting, and CI conventions [E]

- **Vitest** (Node): `vitest.config.ts` includes `packages/*/test/**/*.test.ts` and `examples/*/test/**/*.test.ts`. There is no `.tsx` pattern and no jsdom. **TD-13:** jsdom and Testing Library are deliberately not adopted; UI logic belongs in the controller (unit tested), and rendered behaviour is tested in real browsers.
- **Playwright** 1.65.2: Chromium, Firefox, and WebKit projects; `retries: 0`; `forbidOnly` in CI; the GitHub reporter in CI. Test pages are TypeScript whose types esbuild strips. Each package has its own config, and the root `pnpm test:e2e` runs both configs after `pnpm build`.
- **ESLint:** flat config with `strictTypeChecked` and `stylisticTypeChecked`, `consistent-type-imports`, and per-package `no-restricted-imports` and `no-restricted-globals` blocks:
  - core has no Node, no DOM, and no UI framework;
  - runtime-browser has no Node, no UI framework, and no `eval`;
  - examples/basic has no `innerHTML`.
- **Prettier** with `printWidth` 100 and single quotes. `docs/` is ignored, so documents keep their own table layout.
- **`scripts/check-deps.ts`:** the declared-dependency rules, the allowed workspace edges (`ALLOWED_WORKSPACE_DEPS`), no Node built-ins in `NO_NODE` packages, and imports of `@yoursearch/*` only through exported subpaths. **Rule 2:** only `@yoursearch/ui` may depend on `react` or `react-dom`, and only as a peer. That rule currently also applies to examples.
- **TypeScript:** ES2022, NodeNext, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `allowImportingTsExtensions` with `rewriteRelativeImportExtensions`; project references in `tsconfig.build.json`.
- **CI (TD-27):** the partial tier runs Linux and Windows x Node 22 and 24; the full tier adds macOS and the determinism comparison, and is required before milestone acceptance. The `browsers (ubuntu-latest, Node 24)` job runs `pnpm test:e2e`, so **new Playwright configs added to that script run in CI without a workflow change**. The bundle-size gate runs in the Linux Node 24 job.
- **Dependency policy (TD-02):** exact pins, at least 7 days old, `minimumReleaseAge`, and `strictPeerDependencies: true`. Install scripts are denied unless reviewed. Runtime dependencies must be permissively licensed.

### 2.9 Measurements available [E]

| Source | What it says | Use in M4 |
| --- | --- | --- |
| TD-25 (Node, synthetic 10k) | Keystroke (search + suggest) p95 136-155 ms, driven by three-character prefixes; suggestions about 0.1-0.3 ms; 10k is over both index budgets | Debounce rationale only; no browser claim |
| M3 smoke harness (non-reference, Windows dev machine, `benchmarks/results/2026-12-12-800de7a-...`) | Chromium synthetic-1k search p50/p95: 22.3/62.6 ms (Worker) and 6.7/13.6 ms (main thread). WebKit Worker round trip at least about 15 ms. Load (Chromium synthetic-1k) about 0.9-1.0 s; project-mixed about 65-75 ms | Context for debounce and perceived latency; first-open cost of the dialog |
| M3 bundle sizes (gzip 9) | Client initial 6,356 (budget 6,750); Worker 21,592; fallback 20,734 | The UI adds its own bytes on top of the client initial load (section 10.7) |

The M3 smoke harness is development-machine data, explicitly not a reference profile. **M4 claims no performance improvement.** It records diagnostics only (section 12).

### 2.10 Constraints and incompatibilities found in the M3 API

| # | Finding | Evidence | Consequence | M4 answer | Runtime change needed? |
| --- | --- | --- | --- | --- | --- |
| F1 | Latest-wins lanes are per client | `scheduler.ts`, `supersede(lane)` | Two independent callers of `client.search()` (two controllers, or a controller plus app code) abort each other with `ABORTED` | One controller per client per search session; all components share it (M4-D5). The controller detects an `ABORTED` it did not cause (section 5.10) and warns once. Separate sessions need separate clients | No (a per-caller lane would be a future runtime decision) |
| F2 | No access to the manifest's query settings | `SearchClient` exposes no manifest | The UI cannot know `maxOffset`, `maxLimit`, or the filter fields in advance | `maxOffset` option (default 500, core's default); filter fields learned from `response.facets`; out-of-range requests surface as `QUERY_INVALID` | No |
| F3 | Client construction is not SSR-safe | `resolveManifestUrl` with `base` undefined; `whenIdle` uses `setTimeout` | A relative URL throws on the server; `preload: 'idle'` would load on the server | The controller never creates clients. `useSearchClient(factory)` runs the factory in an effect only (M4-D6) | No |
| F4 | An empty query matches nothing | `minisearch.ts`; parity request `{ q: '' }` | No browse-by-filter without text | No request for empty text; `SearchFilters` renders only once facets exist (M4-D12) | No |
| F5 | `subscribe` does not emit the current state | `client.ts`, `subscribe` | A late subscriber misses the current state | `connect()` reads `client.state` and then subscribes, synchronously | No |
| F6 | `ABORTED` exists in both error classes | `errors.ts` `CORE_ERROR_CODES` and `CLIENT_ERROR_CODES` | `instanceof` alone is not enough | Classify by `code` (as the README says); the UI imports neither class at run time | No |
| F7 | In `error`, `search()` rejects with the stored error | `client.ts`, `submit` | A rejection may be a client-state error, not a query error | Errors are split into `index` scope (client `error` state) and `query` scope (client still `ready`) | No |
| F8 | The Worker URL is `new URL('./worker.js', import.meta.url)` inside the package | `client.ts`, `createDefaultWorker` | A bundler that relocates the module without the Worker file makes the Worker fail, which degrades silently to the main thread (`fallback: 'failed'`) | The example asserts `execution: 'worker'` on its production build; the Vite dev behaviour for installed packages is checked and documented (R4) | No |
| F9 | Generations can change between pages | `ready -> error -> loading -> ready` with a new `buildId` | A "load more" page could mix two builds | The controller checks the `buildId` of every page against the first page and restarts from page 1 on a mismatch | No |

**Recommendation [N][A] (M4-D2):** M4 changes neither `@yoursearch/runtime-browser` nor `@yoursearch/core`. F1 is the only finding with a real usability cost. It is answered by composition (one shared controller), not by a runtime API change.

### 2.11 M3 deferred items and their relevance to M4

From the M3 implementation report, section 11, and the brief:

| Deferred item | Relevant to M4? | Handling |
| --- | --- | --- |
| `bundle-size-report.json` and `.tsbuildinfo` in the published `dist` | Indirectly: `ui` will have a `dist` too | **M5.** `ui` follows the `runtime-browser` pattern; the question is extended to `ui` in the M5 publication review, not decided in M4 |
| GitHub Actions `@v4` Node 20 deprecation warnings | No | **Separate CI maintenance change.** M4 adds no new workflow steps and does not upgrade actions |
| S9 CSP control request on port 9 | No | **Separate test maintenance.** The UI CSP tests use the example's own pattern (port 59999 style), as in T-E2 |
| Budgets are M3 budgets; calibration | `ui` needs its own size figures | M4 **measures** `ui` and proposes provisional budgets after measurement (M4-D20). **Calibration of all budgets stays M5** |
| Reference performance profiles, Worker peak memory | No direct dependency | **M5.** M4 records non-gating diagnostics only |
| Real Safari and iOS check | Partly: the manual VoiceOver pass runs on macOS Safari | **macOS Safari with VoiceOver is in the M4 manual checklist** (roadmap M4). iOS stays **M5** |
| No-progress load timeout (T3) | Yes, for presentation: a stalled load shows "loading" indefinitely | No timeout in M4. The UI shows loading, and the user can close or keep typing. The decision stays with M5 data |
| Automatic one-time reload after a chunk 404 | Yes, for presentation | Not planned for v0.1. The UI's retry button (`preload()`) is the recovery path, and M4 tests it |
| WebKit-on-Windows cache limitation, Firefox Worker closing | No | No effect on UI tests |
| Observation: Worker round trips slower than the main thread (WebKit about 15 ms floor) | Context only | Not acted on; M5 question |

**Conclusion:** none of the M3 limitations materially blocks M4. The stalled-load and chunk-404 cases affect what the UI must *present* (loading, retryable error), not what it must *implement*.

---

## 3. M4 Goals and Non-goals

### 3.1 Goals

1. `@yoursearch/ui/controller`: a framework-free, DOM-free controller over the public `SearchClient`.
2. `@yoursearch/ui/react`: `SearchProvider`, hooks, and the five components `SearchBox`, `SearchDialog`, `SearchResults`, `SearchFilters`, and `Highlight`.
3. `@yoursearch/ui/styles.css` and `base.css`: an optional theme on custom properties, with dark mode, responsive layout, focus indicators, reduced motion, and forced colors.
4. Accessibility designed in: the APG combobox, a modal dialog, live announcements, WCAG 2.2 AA, axe automation, keyboard-flow tests, and a manual NVDA and VoiceOver checklist.
5. `examples/documentation`: React + Vite, indexing this repository's documentation (Markdown) plus self-authored MDX and JSON content, built with the CLI, served as static files, and using public package APIs only.
6. Tests per section 11, and CI coverage through the existing jobs.

### 3.2 Non-goals (explicitly out of M4)

| Out of scope | Where it belongs |
| --- | --- |
| Changes to core, runtime-browser, manifest, CLI, or M3 budgets | Separate decisions; none needed (section 2.10) |
| Query suggestions UI (`client.suggest`) | Later, if wanted (M4-D10) |
| A search-results *page* with URL synchronization as a product feature | The example may read `?q=` through `initialQuery`; no routing integration in `ui` |
| List virtualization | Not needed at <= 550 rows (section 12) |
| Vanilla, Web Component, Vue, or Svelte bindings | When demand appears (PRODUCT_VISION section 9) |
| A standalone (no-bundler) build of `ui` | No consumer in M4 |
| Deployment to a static host, CI deployment, host guides, base-path deployment | **M5** |
| User documentation (getting started, theming guide, configuration reference) | **M5**. M4 writes the `ui` README and the example README |
| Reference performance profiles, the 50/100 ms keystroke targets, budget calibration | **M5** |
| iOS validation | **M5** |
| GitHub Actions upgrades, the S9 CSP port, the `.tsbuildinfo` question | Separate changes and **M5** (section 2.11) |
| Pathological Markdown hardening | **M5** (carried from M2) |
| Tailwind example (Q9) | **M7** (`examples/developer-portfolio`) |
| "Recent searches" or any client storage | Not planned (SECURITY section 2.12) |

---

## 4. Proposed Architecture

### 4.1 Layers and ownership

```mermaid
flowchart TD
  core["@yoursearch/core<br/>analysis, ranking, facets, snippets"]
  rb["@yoursearch/runtime-browser<br/>loading, integrity, Worker, latest-wins"]
  subgraph ui["@yoursearch/ui (new)"]
    ctl["./controller<br/>framework-free, DOM-free"]
    rx["./react<br/>thin bindings and components"]
    css["./styles.css and ./base.css"]
  end
  react["react (optional peer)"]
  docs["examples/documentation (new)<br/>React + Vite"]
  cli["yoursearch CLI (dev only)"]
  rb --> core
  ctl -.->|types only| rb
  ctl -.->|types only| core
  rx --> ctl
  rx --> react
  docs --> rx
  docs --> css
  docs --> rb
  docs -.->|builds the index| cli
```

| Concern | Owner | Never owned by |
| --- | --- | --- |
| Index loading, size limits, integrity, Worker and fallback, latest-wins, generations, document hydration | `runtime-browser` [E] | `ui` |
| Analysis, ranking, prefix and fuzzy matching, filters, facets, totals, snippets, highlights, `bestHeading` | `core` [E] | `ui` |
| Query text, debounce, request sequence and staleness, dedupe, combobox state, active option, selected filters, pagination, selection, error and retry presentation, announcements, ARIA ids and attributes | `ui/controller` [N] | React, `runtime-browser` |
| Rendering, DOM focus, scrolling the active option into view, dialog open state and focus restore, global shortcut, platform detection, navigation default | `ui/react` [N] | controller |
| Visual design | `styles.css` [N]; consumers override | components (no inline styles) |
| Client creation and destruction | The application; or `useSearchClient` on its behalf [N] | controller |

### 4.2 Data flow for one keystroke

```mermaid
sequenceDiagram
  participant U as User
  participant R as React binding
  participant C as Controller
  participant S as SearchClient
  U->>R: types "wor"
  R->>C: setQuery("wor")
  C-->>R: new snapshot (query "wor", status searching)
  Note over C: trailing debounce (120 ms) restarts on each keystroke
  C->>S: search({ q, filters, offset, facets }, { signal })
  Note over S: latest-wins per lane, one engine slot, buildId check
  S-->>C: SearchResponse
  C->>C: accept only if this is the latest request and not disposed
  C-->>R: new snapshot (results, total, announcement)
  R-->>U: listbox and status region update
```

### 4.3 What the UI must not duplicate

| Already in M3 | The UI does **not** | The UI does |
| --- | --- | --- |
| Latest-wins and `ABORTED` for superseded requests | Re-implement cancellation or queueing | Debounce *before* calling `search()`; guard rendering with its own request sequence |
| Query caps and validation in core | Validate `limit`, `offset`, or filter-value counts against caps | Validate only its own option types; surface `QUERY_INVALID` |
| `preload()` as retry | Re-fetch anything | Call `preload()`, then re-run the current query once `ready` |
| Loading progress | Measure downloads | Present `ClientState.loading` |
| Snippets and highlights | Recompute highlights | Split text at the given ranges |
| URL validation at build time | - | Re-check `href`s at render time (SECURITY section 2.6 defense in depth) |

---

## 5. Controller API Proposal (`@yoursearch/ui/controller`)

All of this is **[N][A]** unless tagged otherwise.

### 5.1 Creation and options

```ts
import type {
  ErrorCode,
  FilterField,
  HighlightRange,
  SearchFilters,
  SearchResponse,
  SearchResult,
} from '@yoursearch/core';
import type { ClientErrorCode, ClientState, SearchClient } from '@yoursearch/runtime-browser';

/** The part of the runtime's SearchClient the controller uses. The UI never calls suggest() or destroy(). */
export type SearchClientLike = Pick<SearchClient, 'state' | 'search' | 'preload' | 'subscribe'>;

export function createSearchController(options?: SearchControllerOptions): SearchController;

export interface SearchControllerOptions {
  /** Prefix for element ids. React passes useId(); the default comes from a module counter (`ys-1`, ...). */
  readonly idPrefix?: string;
  /** Trailing debounce for typing, in ms. Default 120 (SECURITY_AND_PERFORMANCE section 3.4); 0 disables it. */
  readonly debounceMs?: number;
  /** `limit` of each request. Default: omitted, so the index default applies (10). */
  readonly pageSize?: number;
  /** The highest `offset` loadMore() requests. Default 500, core's default `query.maxOffset`. */
  readonly maxOffset?: number;
  /** Request facet counts. Default false: no counting cost unless a filter UI is shown. */
  readonly facets?: boolean;
  readonly initialQuery?: string;
  readonly initialFilters?: SearchFilters;
  /** Enter or click on an option. Without it, the React binding navigates to `selection.href`. */
  readonly onSelect?: (selection: SearchSelection) => void;
  /** Enter with no active option, after the pending search is flushed. */
  readonly onSubmit?: (query: string) => void;
  /** Every change of the query text, for example to keep `?q=` in the URL. */
  readonly onQueryChange?: (query: string) => void;
}
```

- **Why:** one place for interaction behaviour, reusable by any framework. The ARCHITECTURE section 3.8 sketch already names a framework-free controller [D].
- **Owner:** `@yoursearch/ui`, subpath `./controller`.
- **Lifecycle:** construction is pure. It starts no timers, makes no client calls, and touches no globals beyond a module counter, so it is safe in server rendering and in React's double-invoked state initializers.
- **Runtime interaction:** none until `connect()`.
- **Duplication:** none. `debounceMs` complements the runtime's latest-wins (section 12.1). `pageSize` and `maxOffset` are not validated against the manifest; core does that.
- **Invalid options** (negative or non-integer numbers, a wrong type) throw `TypeError`, as `createSearchClient` does.

### 5.2 State and subscription

```ts
export interface SearchControllerState {
  /** The input text, exactly as typed. */
  readonly query: string;
  /** The selected filter values (OR within a field, AND across fields: core semantics). */
  readonly filters: SearchFilters;
  /** The connected client's state, passed through unchanged; null before connect(). */
  readonly client: ClientState | null;
  /** What to present (derived, section 5.3). */
  readonly status: 'idle' | 'loading' | 'searching' | 'ready' | 'error';
  /** Every page loaded so far for `resultsKey`. Kept while a newer query is searching. */
  readonly results: readonly SearchResult[];
  /** The query and filters `results` belong to; null when there are none. */
  readonly resultsKey: { readonly q: string; readonly filters: SearchFilters } | null;
  readonly total: number | null;
  readonly facets: SearchResponse['facets'];
  readonly relaxed: boolean;
  readonly truncated: boolean;
  readonly hasMore: boolean;
  readonly error: SearchUiError | null;
  /** Whether the listbox popup is shown (aria-expanded). */
  readonly expanded: boolean;
  /** Index into `results`; -1 when no option is active. */
  readonly activeIndex: number;
  /** The latest message for the live region; `id` changes on every new message. */
  readonly announcement: SearchAnnouncement | null;
}

export interface SearchUiError {
  /** 'index': the client is in its error state. 'query': this search failed; the client is still ready. */
  readonly scope: 'index' | 'query';
  readonly code: ErrorCode | ClientErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}

export type SearchAnnouncement =
  | { readonly id: number; readonly kind: 'loading' }
  | {
      readonly id: number;
      readonly kind: 'results';
      readonly total: number;
      readonly query: string;
      readonly relaxed: boolean;
    }
  | { readonly id: number; readonly kind: 'error'; readonly error: SearchUiError };

export interface SearchController {
  /** The current snapshot. The same object until something changes (useSyncExternalStore contract). */
  getState(): SearchControllerState;
  /** Called synchronously after every change, never on subscribe. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  // ... commands in section 5.4 to section 5.13
}
```

**Rules:**

- Snapshots are frozen and **structurally shared**. A change of `activeIndex` reuses the same `results`, `facets`, and `filters` objects, so memoized rows do not re-render (section 12.4).
- **Notifications are synchronous.** `setQuery()` notifies before returning. A React-controlled `<input>` then re-renders within the same event, and the caret does not jump.
- Listener semantics mirror `ClientState.subscribe`: snapshot iteration, a throwing listener does not stop the others, and the error is re-thrown in a microtask. The listener takes no argument, so it plugs straight into `useSyncExternalStore`.
- **Errors carry no English text.** Messages are formatted by the binding (section 6.3, `messages`), so the controller stays localizable.

### 5.3 Status derivation

| `client` | Query text | Request for the current key | `status` | `error` |
| --- | --- | --- | --- | --- |
| `null` | any | - | `idle` | null |
| `error` | any | - | `error` | scope `index`, from `ClientState.error` |
| any other | empty after trim | - | `idle` | null |
| `idle` or `loading` | non-empty | pending (queued in the client) | `loading` | null |
| `ready` | non-empty | debounce pending or in flight | `searching` | null |
| `ready` | non-empty | failed, not `ABORTED` | `error` | scope `query` |
| `ready` | non-empty | succeeded | `ready` | null |

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading: query typed, client idle or loading
  idle --> searching: query typed, client ready
  loading --> searching: client ready
  loading --> error: client error (index scope)
  searching --> ready: response for the current key
  searching --> error: request failed (query scope)
  ready --> searching: query, filters, or page changed
  ready --> error: generation lost or Worker failed (index scope)
  error --> loading: retry, index scope and retryable
  error --> searching: retry (query scope) or a new query
  ready --> idle: query cleared
  searching --> idle: query cleared
```

While `searching`, `results` still holds the previous key's results. The binding shows them, marked `aria-busy`, instead of flashing an empty list. `resultsKey` lets a custom renderer dim them.

### 5.4 Search input and debounce

```ts
export interface SearchController {
  /** Update the text. Searches after the debounce, or at once with `immediate`. */
  setQuery(
    query: string,
    options?: {
      readonly immediate?: boolean;
      /** True during IME composition: the text is stored, but no search is scheduled. */
      readonly composing?: boolean;
    },
  ): void;
  /** Enter with no active option: flush the pending search, then call onSubmit(query). */
  submit(): void;
}
```

**Request scheduling.** The algorithm, as specified behaviour:

1. **Key.** A request key is `{ q: query.normalize('NFC').trim(), filters, offset }`. NFC plus trim is exactly what core applies before truncation (`normalizeQueryText`), so two keys that compare equal always produce identical responses.
2. **Empty key.**
   - The controller abandons its own request in flight: it aborts the request's `AbortController` (the result is discarded; the engine work is not stopped, M3-D7).
   - It clears `results`, `total`, `facets`, `error`, and `activeIndex`, and sets `expanded: false` and `status: 'idle'`.
   - No request is sent, because core would return nothing (F4).
3. **Dedupe** (revised in revision 2). Nothing is sent only if the key equals one of:
   - the key of the **completed** results currently held, meaning a response accepted for that key; or
   - the key of a request that is **live**: issued and still unsettled, and neither aborted nor cancelled by the controller.

   A request that was aborted (by disconnect, by an empty key, or by a newer request), or that failed, or that ended with an external `ABORTED`, is **never** a dedupe target. Its key is sent again the next time it is scheduled. The dedupe check uses the request records of section 5.12. This covers trailing spaces, typing and deleting a character within the debounce window, and re-focusing, without suppressing an interrupted search.
4. **Debounce.** Typing (`setQuery` without `immediate`) restarts a single trailing timer of `debounceMs`.
5. **No debounce** for:
   - filter changes;
   - `submit()`;
   - `retry()`;
   - `loadMore()`;
   - `connect()` with a non-empty query (scheduled in a microtask, section 5.12);
   - `setQuery(..., { immediate: true })`.
6. **Issue.**
   - Increment the sequence number.
   - Cancel the controller's own previous request (section 5.12: its record is marked `superseded` **before** its `AbortController` is aborted), so it settles now as the controller's own cancellation.
   - Call `client.search(request, { signal })`. The request is a plain object, never containing functions, so `REQUEST_NOT_CLONEABLE` cannot occur.
7. **Accept** a response only if its sequence number is the latest and the controller is not disposed or disconnected. For `offset > 0`, also require `response.buildId` to equal the first page's `buildId`. On a mismatch (F9), discard the appended page and re-run the key from page 1.
8. **Composition (IME).** `composing: true` stores the text without scheduling. The binding calls `setQuery(value)` on `compositionend`, which schedules normally. `handleKeyDown` ignores every key while `isComposing` (section 5.6), so Enter that commits a composition never selects an option.

**Interaction with the runtime:** every search goes through `client.search()`, so the runtime's latest-wins, generations, and `buildId` checks still apply. The controller adds *fewer* requests (debounce, dedupe) and *stricter* rendering (sequence numbers), never a second scheduler.

### 5.5 Combobox, listbox, and ARIA attributes

```ts
export interface SearchController {
  setExpanded(expanded: boolean): void;
  /** -1 clears the active option; other values are clamped to the results. */
  setActiveIndex(index: number): void;

  readonly ids: {
    readonly combobox: string;
    readonly listbox: string;
    readonly status: string;
    option(index: number): string;
  };
  /** For the <input>: role, aria-expanded, aria-controls, aria-autocomplete, aria-activedescendant, autocomplete. */
  getComboboxAttributes(): Readonly<Record<string, string>>;
  /** For the listbox element: id, role, aria-busy. */
  getListboxAttributes(): Readonly<Record<string, string>>;
  /** For option `index`: id, role, aria-selected, aria-posinset, aria-setsize. */
  getOptionAttributes(index: number): Readonly<Record<string, string>>;
}
```

- **Why attribute getters:** the ARIA wiring is the error-prone part of a combobox. Keeping it in the controller means it is unit-tested once in Node and reused by every binding (React now, others later). The getters return **plain string records, never event handlers**, so they do not tie the controller to a DOM event model.
- **Ids:** `${idPrefix}-input`, `-listbox`, `-status`, and `-option-${index}`. Option ids use the **index**, not the document id, because document ids may contain characters that are awkward in IDREFs. `aria-activedescendant` is recomputed whenever results change.
- **`aria-setsize` is `total`** and `aria-posinset` is `index + 1`, so a screen reader says "3 of 57" even when only 10 results are loaded.
- **Expanded:** the popup is shown when the query is non-empty and there is something to show: results, a "no results" message, or an error. Typing expands it; Escape, Tab, blur, and a selection collapse it. Inside `SearchDialog` the results region is always visible, and `aria-expanded` reflects whether results exist.
- **Active option:** reset to -1 whenever `results` is replaced (a new key). It is preserved, by index, when "load more" appends. **Pointer hover does not move the active option**; it is visual only (CSS `:hover`). This avoids fights between the mouse and the keyboard.

### 5.6 Keyboard interaction

```ts
/** A DOM KeyboardEvent satisfies this structurally. */
export interface SearchKeyInput {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
}

export interface SearchController {
  /** Applies the key to the combobox. Returns true when handled; the caller then calls preventDefault(). */
  handleKeyDown(event: SearchKeyInput): boolean;
}
```

| Key (focus in the input) | Behaviour | Handled |
| --- | --- | --- |
| any key while `isComposing` | Nothing | no |
| ArrowDown | Collapsed with results: expand and activate the first option. Expanded: next option, wrapping from the last to the first | yes |
| ArrowUp | Collapsed with results: expand and activate the last option. Expanded: previous option, wrapping; from -1 to the last | yes |
| Alt+ArrowDown | Expand without activating an option | yes |
| Enter | Active option: `select(activeIndex)`. None: `submit()` | yes |
| Escape (inline `SearchBox`) | Expanded: collapse and clear the active option. Collapsed with text: clear the query | yes, when it changed something |
| Escape (inside `SearchDialog`) | Not handled by the controller; the dialog closes (section 6.3) | no |
| Tab, Shift+Tab | Collapse; focus moves normally; nothing is selected | no |
| Home, End, ArrowLeft, ArrowRight | Caret movement in the input (APG: not taken over) | no |
| PageUp, PageDown | Not handled in M4 | no |
| Ctrl+K or ⌘+K | Global, handled by `SearchDialog` (section 6.3), not by the controller | - |

The selection model is **manual**: no option is active until ArrowDown or ArrowUp (APG "list autocomplete with manual selection") (M4-D8). Keyboard handling is O(1) per key and touches only `activeIndex` and `expanded` (section 12.5).

### 5.7 Filters and facets

```ts
export interface SearchController {
  /** Replace one field's selection; an empty array clears the field. Searches at once, from page 1. */
  setFilter(field: FilterField, values: readonly string[]): void;
  /** Add or remove one value. Searches at once, from page 1. */
  toggleFilter(field: FilterField, value: string): void;
  clearFilters(): void;
}
```

- **Facets are requested only when `facets: true`** (M4-D12). Core's default is to count whenever the index has filter fields. Counting costs O(|M| * (F + V)) per query (ARCHITECTURE section 7.2), and a UI without a filter panel should not pay for it.
- **Filter fields come from the response.** `state.facets` lists each counted field with its values (at most 50, core's cap), including selected values with a count of 0. The controller does not know the fields before the first response (F2), and with empty text there is no response (F4).
- **Disjunctive counts** (core) mean that selecting a value in a field does not shrink that field's own list. The UI shows the counts as returned and does not recompute them.
- **A filter change resets** `activeIndex`, discards the loaded pages, and searches immediately.
- A field that is not in the index produces `QUERY_INVALID` (scope `query`). That is a configuration error of the page, shown as an error, never retried.

### 5.8 Pagination

```ts
export interface SearchController {
  /** Request the next page for the current key and append it. No-op unless `hasMore`. */
  loadMore(): void;
}
```

- **`hasMore`** is `total > results.length && results.length <= maxOffset`. The next offset is `results.length`, so the controller never needs to know the index's default `limit`.
- **"Load more" appends** (M4-D11). It is superseded by typing like any other search (same lane). The appended page must carry the first page's `buildId` (F9).
- **Cost:** every page re-runs the full query (ARCHITECTURE section 7.2). The controller makes no attempt to cache match sets; that would need a core change.
- **The maximum is 550 results** (offset 500 plus limit 50), so the UI never renders more than 550 options (section 12.5).

### 5.9 Result selection

```ts
/**
 * Modifier keys held when the option was chosen: from the `click` event of a primary-button
 * click, or from the `keydown` event of Enter. Nothing else produces a selection.
 */
export interface SelectionModifiers {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

export interface SearchSelection {
  readonly result: SearchResult;
  readonly index: number;
  /** `bestHeading.url`, else `document.url`, if it is http(s) or relative; otherwise undefined. */
  readonly href: string | undefined;
  readonly modifiers: SelectionModifiers;
}

export interface SearchController {
  /** Select option `index`: calls onSelect, collapses the listbox. Keeps the query. */
  select(index: number, modifiers?: SelectionModifiers): void;
}
```

The controller is DOM-free, so it **never navigates**.

**Selection contract** (revised in revision 2: no middle click in M4):

- **What selects an option:**
  - a `click` event on the option element from the primary button (`button === 0`);
  - Enter in the input while the option is active (`handleKeyDown`, section 5.6).

  Both pass the event's `ctrlKey`, `metaKey`, and `shiftKey`.
- **What does not select:**
  - `auxclick` (middle or other buttons): **no handler is registered**, so the browser's default applies (nothing on a non-link element);
  - `contextmenu`;
  - hover;
  - focus.
- **No middle-button suppression either:** `mousedown` with the middle button is not prevented, so on platforms with middle-click autoscroll that behaviour stays the browser's.
- **The React binding's default without `onSelect`:**
  - **Ctrl or ⌘ held** (`ctrlKey || metaKey`): `window.open(href, '_blank', 'noopener')`. The call happens inside the `click` or `keydown` handler, so it counts as a user activation.
  - **Otherwise,** Shift included: `window.location.assign(href)`. Shift has no special meaning in M4.
  - **An undefined `href`:** nothing happens, and the listbox still collapses.
- **With an `onSelect`,** the application decides; `modifiers` tells it what was held.

**Markup rule (M4-D9):** options are not `<a>` elements and contain **no anchors or other focusable or interactive elements** (no buttons, inputs, or `tabindex`). An `option` role has presentational children, and a focusable descendant is an axe `nested-interactive` violation. A known consequence: the browser's link affordances (middle click, "open link in new tab" in the context menu, the status-bar URL) do not exist for options in M4. They are listed as deferred under "Approval Status".

### 5.10 Error and retry handling

```ts
export interface SearchController {
  /**
   * Index scope and retryable: client.preload(), then re-run the current key once the client is ready.
   * Query scope and retryable: re-run the current key, bypassing dedupe.
   * Not retryable: no-op.
   */
  retry(): void;
}
```

**Rejection classification**, by `code` and by the client's state at the time (F6, F7):

| Rejection | Condition | Treatment |
| --- | --- | --- |
| `code === 'ABORTED'` | The request's record has `cancelled` set (the controller cancelled it) | Ignored: the controller's own cancellation |
| `code === 'ABORTED'` | The record's `cancelled` is null, and it is not the latest record | Ignored. Unreachable in practice, because issuing a newer request marks the older record first |
| `code === 'ABORTED'` | The latest record, `cancelled` null: **external** | Another caller used the same client lane (F1), or the client was destroyed. The record's outcome becomes `aborted` (not a dedupe target). Keep the previous completed results, set `status` from them, and warn once (below). No automatic re-issue, so two competing controllers can never loop |
| any | `client.state.status === 'error'` | Index scope. The error comes from the client state through the subscription, so it is not reported twice |
| `SearchClientError` | Client still `ready` | Query scope, with `retryable` from the error. For example, a chunk fetch that failed transiently or was redirected cross-origin (TD-28 deviation 4) |
| `YourSearchError` | Client still `ready` | Query scope, not retryable. For example, `QUERY_INVALID`, or `DOCSTORE_INVALID` (T-K10 path) |
| anything else | - | Query scope, code `INTERNAL_ERROR`, retryable |

**Distinguishing an external `ABORTED` from the controller's own cancellation** (revision 2):

- **One rule:** every cancellation the controller makes sets the record's `cancelled` reason **synchronously, before** `abort()` is called. The reasons are:
  - `superseded` (a newer request);
  - `cleared` (an empty key);
  - `disconnected`;
  - `disposed`.
- The runtime's scheduler rejects synchronously inside `abort()` (its `abort` listener, `scheduler.ts`). The controller's rejection handler still runs in a later microtask, and the reason was set before `abort()` was called. So the reason is always visible when the rejection is handled.
- **An `ABORTED` on a record with `cancelled === null` was not caused by this controller.**
  - Its `message` is never parsed.
  - "Another caller in the same lane" and "the client was destroyed" are not told apart. The public API offers no reliable way to do so, and both mean the same thing for the UI: this client is not exclusively this controller's.
- **The warning** is `console.warn`, **once per controller lifetime**. It names both possible causes and points to M4-D5. It is not gated on a build mode, because the package reads no `process.env` (the same rule as the runtime). It is emitted only after the record check above, never for the controller's own cancellations.
- **A later external `ABORTED`** on the same controller is handled the same way, without another warning.

- **Generation loss mid-session** (`ready -> error`): the previous results stay visible with the error message and a retry button. `hasMore` becomes false.
- **After a retry, when `ready` is published:** if the retry came from the UI, the current key is re-run immediately.
- **Non-retryable index errors** (`INDEX_TOO_LARGE`, `INDEX_FORMAT_UNSUPPORTED`, `ANALYZER_MISMATCH`, a non-retryable `INDEX_FETCH_FAILED`) show a permanent message with no retry button.
- The controller **never retries automatically**, matching the runtime's "no automatic retry loops" rule (ARCHITECTURE section 3.6).

### 5.11 Announcements

The controller decides *when* something should be announced; the binding decides the *words* (localizable `messages`).

| Event | Announcement | When |
| --- | --- | --- |
| Results for the current key settle | `results` (`total`, `query`, `relaxed`) | After the results have been unchanged for **500 ms** (provisional), so typing does not cause chatter. A newer key cancels it |
| The query is waiting on the index | `loading` | Once per load, only if the user has a pending query (not for a silent preload on focus) |
| An error appears | `error` | Immediately |

- The binding renders the status region as `role="status"` (polite), always present and empty at mount.
- Errors are also rendered visibly in an element with `role="alert"`.
- Repeating the same text (the same count twice) is announced again, because `id` changes.
- **The 500 ms delay is provisional** (revision 2). It is the only timing value in M4 without a documented source. It stays provisional until the manual NVDA and VoiceOver validation (section 8.6). The value confirmed or changed there is recorded in the implementation report and TD-29 before M4 acceptance (section 14, criterion 4). Until then no test asserts 500 ms as a contract: C-A3 uses the configured constant.

### 5.12 Lifecycle and cleanup

```ts
export interface SearchController {
  /**
   * Bind to a client: reads client.state, subscribes, and (in a microtask) searches the current
   * key if it is non-empty and has no completed results. Returns disconnect. Connecting while
   * connected disconnects first.
   */
  connect(client: SearchClientLike): () => void;
  /** Search intent (input focus, dialog open, trigger focus or hover): client.preload(). */
  activate(): void;
  /** disconnect(), then freeze: later calls are no-ops and listeners are dropped. Idempotent. */
  dispose(): void;
}
```

| Resource | Acquired | Released |
| --- | --- | --- |
| Client subscription | `connect()` | disconnect, `dispose()` |
| Debounce timer | `setQuery()` | the next `setQuery()`, empty key, disconnect, `dispose()` |
| Announcement timer | results settle | a newer key, disconnect, `dispose()` |
| The controller's own `AbortController` and request record | each request | the next request, empty key, disconnect, `dispose()` (the record is marked `cancelled` first; aborting settles the caller's promise; the engine work is not stopped, M3-D7) |
| Connect microtask | `connect()` with a key that has no completed results | disconnect, `dispose()` |
| Results and facets | responses | a new key, a filter change, `connect()` to another client (a different index), `dispose()` |
| Listeners | `subscribe()` | unsubscribe, `dispose()` |

**Rules:**

- **disconnect is reversible; `dispose()` is final.** React's StrictMode mounts, unmounts, and mounts again in development, so React uses only connect and disconnect (section 6.6). Vanilla code calls `dispose()`.
- **The controller never calls `client.destroy()`.** Whoever created the client destroys it.
- **Late settlements are ignored.** A response that arrives after disconnect or `dispose()` changes nothing.

**Request records** (revision 2). Every issued request has an internal record:

```ts
interface RequestRecord {
  readonly seq: number;
  readonly key: RequestKey; // { q, filters, offset }
  readonly abort: AbortController;
  /** Set by the controller *before* it calls abort.abort(); null while the controller has not cancelled it. */
  cancelled: null | 'superseded' | 'cleared' | 'disconnected' | 'disposed';
  outcome: 'pending' | 'completed' | 'failed' | 'aborted';
}
```

- **Live** means `outcome === 'pending' && cancelled === null`.
- **Completed** means a response was accepted for it. Its key becomes the completed-results key.
- Only live and completed records are dedupe targets (section 5.4). A record whose `cancelled` is set, or whose outcome is `failed` or `aborted`, is not.

**Disconnect and reconnect** (revision 2):

- **Disconnect** marks the live record `cancelled: 'disconnected'`, aborts it, and clears the debounce and announcement timers. It also unsubscribes from the client and cancels a pending connect microtask. It keeps the query, filters, and the **completed** results and facets.
- **Reconnect to the same client:**
  - If the current page-1 key has completed results, nothing is sent.
  - If it has none, because the request was interrupted by the disconnect, failed, or was never sent, the key **is sent again** (in a microtask). The unchanged key does not suppress it, because the interrupted record is not a dedupe target.
  - An interrupted **"load more"** page is not re-sent automatically. `hasMore` stays true, so the user can ask again.
- **Connecting to a different client** clears the results and facets (they belong to another index) and sends the current key.
- **Microtask scheduling of the connect search:** `connect()` does not call `client.search()` synchronously. It schedules the search in a microtask, and disconnect cancels it. React's StrictMode replays the effect (connect, disconnect, connect) back to back when the component mounts. If no microtask runs between those calls, only **one** request reaches the client in development, not a request that is immediately aborted. That timing is React's, not ours, so R-10 checks it in both React lanes. If a lane shows two requests, the second is still correct (the first is the controller's own cancellation), and the test records the count instead of failing. Outside StrictMode the microtask changes nothing observable.

### 5.13 Framework-free utilities

```ts
export interface HighlightSegment {
  readonly text: string;
  readonly highlighted: boolean;
}
/** Clamp, sort, and merge the ranges, then split; empty segments are omitted. */
export function splitHighlights(
  text: string,
  ranges: readonly HighlightRange[],
): HighlightSegment[];

/**
 * The URL if it parses (WHATWG URL, against a placeholder base) to http: or https:, else undefined.
 * WHATWG parsing strips tabs and newlines exactly as browsers do, so "java\nscript:" is caught.
 */
export function safeHref(url: string): string | undefined;

/** safeHref(result.bestHeading?.url ?? result.document.url). */
export function resultHref(result: SearchResult): string | undefined;
```

`splitHighlights` repeats `examples/basic/src/highlight.ts` (`segments`). This is acceptable: `examples/basic` deliberately depends on no UI package (M3-D15), and the example is not changed in M4.

### 5.14 Vanilla usage (documentation example, not a shipped binding)

```ts
import { createSearchClient } from '@yoursearch/runtime-browser';
import { createSearchController } from '@yoursearch/ui/controller';

const client = createSearchClient({ manifestUrl: '/search/manifest.json' });
const controller = createSearchController({
  onSelect: (selection) => {
    if (selection.href !== undefined) location.assign(selection.href);
  },
});
const disconnect = controller.connect(client);

input.addEventListener('focus', () => controller.activate());
input.addEventListener('input', () => controller.setQuery(input.value));
input.addEventListener('keydown', (event) => {
  if (controller.handleKeyDown(event)) event.preventDefault();
});
const unsubscribe = controller.subscribe(() => render(controller.getState()));

// Teardown: the creator of each object destroys it.
unsubscribe();
controller.dispose();
client.destroy();
```

### 5.15 Controller API review

| API | Why needed | Owning package | Lifecycle and cleanup | Interaction with the runtime | Possible duplication |
| --- | --- | --- | --- | --- | --- |
| `createSearchController` | One framework-free owner of interaction state | `ui/controller` | Pure construction | None until `connect` | None |
| `getState` / `subscribe` | Snapshot store for any binding | `ui/controller` | Listeners dropped by unsubscribe or `dispose` | Passes `ClientState` through | Mirrors `ClientState.subscribe` semantics on purpose; it is a different store |
| `connect` | Late client binding (SSR, client swap) | `ui/controller` | Returns disconnect; reversible | `client.state`, `client.subscribe` | None |
| `activate` | Preload on intent (M3-D10 removed `'intent'`) | `ui/controller` | Stateless | `client.preload()` | A thin wrapper. Kept so that focus and dialog-open behave the same in every binding |
| `setQuery` / `submit` | Input state, debounce, dedupe | `ui/controller` | Debounce timer | `client.search()` | Debounce complements latest-wins; it does not duplicate it (section 12.1) |
| `setFilter` / `toggleFilter` / `clearFilters` | Filter state | `ui/controller` | None | `filters` and `facets` in requests | None; core computes the counts |
| `loadMore` | Pagination over the existing `offset` | `ui/controller` | Pages cleared on a key change | `client.search()` with `offset` | None |
| `select` | Selection with a safe `href` | `ui/controller` | None | None | `safeHref` repeats `examples/basic` code (acceptable, section 5.13) |
| `retry` | Recovery for index and query errors | `ui/controller` | Retry flag cleared on the next `ready` or `error` | `client.preload()`, then `client.search()` | Wraps `preload()` and adds the re-run |
| `handleKeyDown`, ARIA getters, `ids` | Combobox behaviour, tested once | `ui/controller` | None | None | None |
| `splitHighlights`, `safeHref`, `resultHref` | Safe rendering (I6, SECURITY section 2.6) | `ui/controller` | None | None | Repeats `examples/basic` helpers |
| `dispose` | Final teardown for vanilla use | `ui/controller` | Idempotent | Unsubscribes; aborts its own request | None |

**Deliberately not proposed:**

- a plugin or middleware system;
- request transforms;
- per-request `prefix` and `fuzzy` overrides (the manifest defaults apply);
- a generic state-machine library;
- an event emitter class;
- a selector library;
- options to tune the keyboard model.

---

## 6. React Component API Proposal (`@yoursearch/ui/react`)

All **[N][A]**.

### 6.1 Principles

1. **React renders; the controller decides.** Components call controller commands and read snapshots. **No React code calls `client.search()`**, and no React state duplicates controller state.
2. **One controller per `SearchProvider`.** Every component inside reads the same controller, so one search session sends one request per key (F1).
3. **Hooks follow React 18.3's API surface** so that the TD-12 peer range `^18.3 || ^19` stays possible: `useSyncExternalStore`, `useId`, `forwardRef`, and no React 19-only APIs (`use`, `ref` as a prop, Actions). That range itself is decision M4-D4.
4. **No `react-dom` import.** The modal is a native `<dialog>` in the top layer, so no portal is needed. `react-dom` is a dev dependency only (server-rendering tests).

### 6.2 Provider and hooks

```tsx
import type { ReactNode } from 'react';
import type {
  SearchClientLike,
  SearchController,
  SearchControllerOptions,
  SearchControllerState,
  SearchUiError,
} from '@yoursearch/ui/controller';

export interface SearchProviderProps extends Omit<SearchControllerOptions, 'idPrefix'> {
  /** The client to search with. null renders an idle UI (server rendering, first client render). */
  readonly client: SearchClientLike | null;
  readonly messages?: Partial<SearchMessages>;
  readonly children: ReactNode;
}
export function SearchProvider(props: SearchProviderProps): ReactNode;

/**
 * Creates a client with `factory` in an effect (never during render, so never on the server),
 * destroys it in that effect's cleanup, and returns null until it exists. The factory passed on
 * later renders is ignored: an inline arrow function never recreates the client (section 6.2).
 */
export function useSearchClient<C extends SearchClientLike & { destroy(): void }>(
  factory: () => C,
): C | null;

/** The provider's controller, for imperative calls (for example setQuery from a URL). */
export function useSearchController(): SearchController;

/** Subscribe to part of the state. Re-renders only when the selected value changes (`isEqual`, default Object.is). */
export function useSearchState<T>(
  selector: (state: SearchControllerState) => T,
  isEqual?: (a: T, b: T) => boolean,
): T;
```

**`SearchProvider` behaviour:**

- It creates the controller once, in a `useState` initializer (pure, section 5.1), with `idPrefix` from `useId()` so ids match between server and client.
- It connects to the `client` prop in `useEffect` and disconnects in the cleanup. A changed `client` prop reconnects (section 5.12).
- It never disposes the controller in an effect cleanup, because StrictMode would run that cleanup and then remount. The controller is collected with the provider.
- **Callback options** (`onSelect`, `onSubmit`, `onQueryChange`) are read through refs, so the latest closure is always used without recreating anything.
- **Structural options** (`debounceMs`, `pageSize`, `maxOffset`, `facets`, `initialQuery`, `initialFilters`) are read at creation only. To change them, the app re-keys the provider. A later change is ignored silently. Revision 2 dropped the development warning of revision 1, because the package reads no `process.env` and has no build-mode switch. This is documented in the README.

**`useSearchClient(factory)` contract** (revision 2):

| Aspect | Rule |
| --- | --- |
| When the factory runs | Only in the hook's effect setup, which has an **empty dependency list**. Never during render and never on the server |
| Changing factory references | **Ignored.** The setup reads the factory that was current at that render (through a ref updated during render), so a StrictMode replay uses the latest one. A new function identity on a re-render never destroys or recreates the client. **To create a different client** (another `manifestUrl` or options), the application changes the `key` of the component that calls the hook. That is an ordinary unmount and mount |
| Ownership | The hook **owns exactly the client its setup created**. It destroys that client, and only that one, in the matching cleanup. The application must not call `destroy()` on it. `SearchProvider` and the controller never destroy it either (section 5.12) |
| Returned value | `null` on the server, during the first client render, and after the cleanup. Otherwise the client created by the most recent setup. The setup stores it in state; the cleanup sets the state to `null` before destroying it. So no committed render after a cleanup ever sees a destroyed client |
| StrictMode replay (development) | Setup creates client A; cleanup sets null and destroys A; setup creates client B. A never loads: the default `preload: 'none'` starts nothing, and the provider's connect microtask (section 5.12) has not run. Exactly one client (B) is live afterwards. With `preload: 'eager'` or `'idle'`, A may begin loading. `destroy()` aborts it, and the request log in R-16 records this as expected development-only behaviour |
| Unmount | The cleanup sets null (ignored after unmount), then destroys the client. The provider's disconnect (its own effect) runs in the same commit; the order between the two cleanups does not matter, because each only aborts or settles its own work |
| Factory throws | The error propagates from the effect, so it reaches the nearest error boundary, as React reports effect errors. A `TypeError` from invalid `createSearchClient` options is a programming error |
| Not provided | No dependency array argument, no `destroyOnUnmount` option, no client cache across components. Each call owns one client |

`useSearchState` is a small in-house memoized selector over `useSyncExternalStore`, about 20 lines. It needs no `use-sync-external-store` dependency.

### 6.3 Components and props

```tsx
import type { ReactNode } from 'react';
import type { FilterField, HighlightRange, SearchResult } from '@yoursearch/core';

export interface SearchMessages {
  readonly inputLabel: string; // 'Search'
  readonly placeholder: string; // 'Search the documentation'
  readonly resultsLabel: string; // 'Search results'
  readonly dialogTitle: string; // 'Search'
  readonly trigger: string; // 'Search'
  readonly clear: string;
  readonly close: string;
  readonly retry: string;
  readonly loadMore: string;
  readonly loading: string;
  readonly results: (total: number, query: string, relaxed: boolean) => string;
  readonly noResults: (query: string) => string;
  readonly error: (error: SearchUiError) => string;
}

/** The input (role combobox), a clear button, and the status region. */
export interface SearchBoxProps {
  readonly className?: string;
  readonly autoFocus?: boolean;
}

/** The listbox of results, with "load more", "no results", and error and retry states. */
export interface SearchResultsProps {
  readonly className?: string;
  /** Replaces the default option content (title, heading, snippet). The option element itself stays. */
  readonly renderResult?: (
    result: SearchResult,
    context: { readonly index: number; readonly active: boolean },
  ) => ReactNode;
}

/** One fieldset of checkboxes per configured field that has facets in the latest response. */
export interface SearchFiltersProps {
  readonly fields: ReadonlyArray<{
    readonly field: FilterField;
    readonly label: string;
    readonly formatValue?: (value: string) => string;
  }>;
  readonly className?: string;
}

/** A trigger button and a modal <dialog> holding SearchBox, SearchFilters, and SearchResults. */
export interface SearchDialogProps {
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Global shortcut. Default 'mod+k' (Ctrl+K, and ⌘+K on macOS); false disables it. */
  readonly shortcut?: 'mod+k' | false;
  /** Passed to the default SearchFilters; omitted means no filter panel. */
  readonly filters?: SearchFiltersProps['fields'];
  /** Replaces the default dialog content. */
  readonly children?: ReactNode;
  readonly className?: string;
}

/** Text with highlight ranges as text nodes and <mark> elements. Never HTML. */
export interface HighlightProps {
  readonly text: string;
  readonly ranges: readonly HighlightRange[];
  readonly className?: string;
}

export function SearchBox(props: SearchBoxProps): ReactNode;
export function SearchResults(props: SearchResultsProps): ReactNode;
export function SearchFilters(props: SearchFiltersProps): ReactNode;
export function SearchDialog(props: SearchDialogProps): ReactNode;
export function Highlight(props: HighlightProps): ReactNode;
```

| Component | Responsibility | Reads | Calls |
| --- | --- | --- | --- |
| `SearchBox` | `<input type="search">` with the combobox attributes, a clear button, the live status region, and IME composition events | `query`, `expanded`, `activeIndex`, `announcement`, `status` | `setQuery`, `handleKeyDown`, `activate` (on focus), `setExpanded(false)` (on blur outside the popup) |
| `SearchResults` | The listbox; one memoized option per result; scrolls the active option into view (`block: 'nearest'`, no smooth scrolling); "load more"; "no results"; error with retry | `results`, `activeIndex`, `status`, `total`, `hasMore`, `error`, `expanded` | `select` (primary-button `click` only; no `auxclick`, section 5.9), `loadMore`, `retry` |
| `SearchFilters` | A `fieldset` and `legend` per field; checkboxes with counts; "clear" | `facets`, `filters` | `toggleFilter`, `clearFilters` |
| `SearchDialog` | The trigger button; `<dialog>` with `showModal()`; Escape, backdrop click, and close button; focus into the input on open and restore on close; the global shortcut; `activate()` on trigger focus or hover | dialog open state (React state; controlled or uncontrolled) | `activate`, `setExpanded` |
| `Highlight` | `splitHighlights` into text nodes and `<mark class="ys-highlight">` | props only | - |

**Markup contract (the class hooks are public API, section 7.2):**

```html
<input id="_r_1_-input" class="ys-input" type="search" role="combobox" aria-expanded="true"
       aria-controls="_r_1_-listbox" aria-autocomplete="list" aria-activedescendant="_r_1_-option-0"
       autocomplete="off" />
<div id="_r_1_-status" class="ys-status" role="status"></div>
<ul id="_r_1_-listbox" class="ys-results" role="listbox" aria-label="Search results">
  <li id="_r_1_-option-0" class="ys-result" role="option" aria-selected="true"
      aria-posinset="1" aria-setsize="57">
    <span class="ys-result-title"><mark class="ys-highlight">Wor</mark>ker execution</span>
    <span class="ys-result-heading">Static Search Flow</span>
    <span class="ys-result-snippet">... the <mark class="ys-highlight">Worker</mark> fetches ...</span>
  </li>
</ul>
```

(The id prefix is whatever `useId()` returns; its format differs between React versions.)

**`SearchDialog` specifics:**

- **Native modal.** `showModal()` makes the rest of the page inert and puts the dialog in the top layer, so Tab moves only between the dialog's controls (and the browser's own UI, which WCAG accepts).
- **Closing.** Escape arrives as the dialog's `cancel` event. The component **always listens to `close`** to keep its open state in sync, because browsers with close watchers may close the dialog even when `cancel` is prevented. A click on the backdrop and the close button also close it.
- **Focus.** It moves to the input on open. On close it is **restored explicitly** to the element that had focus before opening (the trigger, or the element focused when the shortcut was used), not left to browser behaviour. If that element no longer exists, focus is not forced.
- **Shortcut.**
  - The listener is on `document` for `keydown`. Ctrl+K or ⌘+K opens the dialog, or focuses its input if it is already open, and calls `preventDefault()`. That stops Firefox from focusing its own search bar while the page has focus.
  - Both modifiers are accepted on every platform, so no platform detection is needed for behaviour.
  - The shortcut's *label* ("Ctrl K" or "⌘ K") is decided after hydration, in an effect, to avoid a server/client mismatch.
  - **No single-character shortcut** is offered (for example "/"), so WCAG 2.1.4 does not apply.
  - The listener is removed on unmount.
- **The query is kept** when the dialog closes and reopens. The controller owns it, so no option is needed.

### 6.4 Controlled and uncontrolled usage

- **Query: uncontrolled from React's point of view, with an imperative API and change callbacks** (M4-D7). The controller is the single source of truth. React-controlled `value` and `onChange` props on `SearchBox` would create a second source and the usual double-render and caret bugs. Apps that need to synchronize, for example with `?q=`, use `initialQuery`, `onQueryChange`, and `useSearchController().setQuery(...)`.
- **Dialog open state: controlled or uncontrolled** (`open`, `defaultOpen`, `onOpenChange`). It is UI state that the controller does not need. Its only link to the controller is `activate()` on open.
- **Filters:** the same model as the query: `initialFilters`, the controller commands, and `useSearchState(s => s.filters)`.

### 6.5 Server rendering and hydration

| Rule | Reason |
| --- | --- |
| Importing `ui/controller` or `ui/react` touches no `window`, `document`, or `navigator` | Import must be safe in Node (enforced by lint and an SSR test) |
| The controller can be created during render; it starts no timers and calls nothing | `useState` initializer on the server |
| No client is created during render. `useSearchClient` creates it in `useEffect`, and the provider takes `client: null` until then | F3: a relative URL throws without `document`; `preload: 'idle'` would load on the server |
| `useSyncExternalStore` with `getServerSnapshot` = the controller's initial snapshot | Required for server rendering; the same snapshot on both sides avoids a mismatch |
| Ids come from `useId()` | Stable across server and client |
| Platform-dependent text (the shortcut label) is computed after mount | Avoids a hydration mismatch |
| `<dialog>` is rendered closed; `showModal()` runs in an effect | The `open` attribute in HTML would make it non-modal |
| `initialQuery` must be identical on the server and the client | Otherwise the input value differs at hydration (documented) |
| No inline `style` attributes | They would be blocked by `style-src 'self'` when server-rendered |

### 6.6 Multiple instances, StrictMode, and races

- **Several components, one provider:** they share one controller, so there is one request per key. This is the supported way to combine a header box, filters, and results.
- **Several providers on one page:** each gets unique ids from `useId()`. **Each provider needs its own client** if they may search at the same time (F1). Two providers sharing one client work only if they never search concurrently. The controller warns once (`console.warn`) when it detects external supersession (section 5.10).
- **StrictMode (development):**
  - State initializers run twice; the extra controller is discarded, which is harmless because construction is pure.
  - Effects run, clean up, and run again. The provider connects, disconnects, and connects; the connect search is a microtask, so at most one request is expected (section 5.12, R-10). A `useSearchClient` client is created, destroyed, and replaced by a second one (section 6.2 contract). That costs nothing with the default `preload: 'none'`, and R-16 tests it.
- **Unmounting with requests in flight:** disconnect aborts the controller's own request. The late response is ignored (sequence number), and React state is never set after unmount, because only the subscription updates React.
- **Unmounting with the dialog open:** the shortcut listener is removed, and focus restoration is skipped when the restore target is gone.
- **A client swap during a search:** the old request is aborted, the results are cleared, and the query is re-run on the new client.

### 6.7 Usage

```tsx
import { createSearchClient } from '@yoursearch/runtime-browser';
import { SearchDialog, SearchProvider, useSearchClient } from '@yoursearch/ui/react';
import '@yoursearch/ui/styles.css';

export function SiteSearch({ navigate }: { navigate: (href: string) => void }) {
  const client = useSearchClient(() =>
    createSearchClient({ manifestUrl: `${import.meta.env.BASE_URL}search/manifest.json` }),
  );
  return (
    <SearchProvider
      client={client}
      facets
      onSelect={(selection) => {
        if (selection.href !== undefined) navigate(selection.href);
      }}
    >
      <SearchDialog filters={[{ field: 'type', label: 'Section' }]} />
    </SearchProvider>
  );
}
```

An inline composition:

```tsx
<SearchProvider client={client}>
  <div className="ys-combobox">
    <SearchBox />
    <SearchResults />
  </div>
</SearchProvider>
```

### 6.8 React API review

| API | Why needed | Lifecycle and cleanup | Runtime interaction | Duplication or abstraction risk |
| --- | --- | --- | --- | --- |
| `SearchProvider` | Owns one controller per subtree; connects the client | connect and disconnect in an effect; never disposes in a cleanup | Through the controller only | None |
| `useSearchClient` | SSR-safe, StrictMode-safe client creation | Creates in an effect with no dependencies; later factory identities ignored; destroys exactly its own client in the cleanup (section 6.2 contract) | `factory()` and `destroy()` only | Optional convenience. Apps may own the client themselves. React owns only the client's *lifetime*, never execution |
| `useSearchController`, `useSearchState` | Imperative access; fine-grained re-renders | None | None | A small in-house selector instead of a dependency |
| `SearchBox`, `SearchResults`, `SearchFilters`, `SearchDialog`, `Highlight` | The roadmap's five components | Effects for focus, scrolling, dialog, and shortcut, each cleaned up | None directly | `messages` is the one i18n hook. No theme provider, no slots system beyond `className` and `renderResult` |

---

## 7. Styling Strategy

### 7.1 Distribution

| Export | Contents | For whom |
| --- | --- | --- |
| `@yoursearch/ui/base.css` | `@layer yoursearch.base`: structural essentials only. Visually hidden text, the popup position under the input, dialog sizing, the `hidden` attribute honoured, scroll containment of the results list. About 1 KB | Headless users who style everything themselves |
| `@yoursearch/ui/styles.css` | `@layer yoursearch.base, yoursearch.theme`: the base plus the default theme on `--ys-*` tokens | Everyone else (optional import) |

- **No Tailwind**, no preprocessor, no CSS-in-JS, and no runtime styling dependency (TD-12) [D].
- **`@layer yoursearch`:** any unlayered consumer rule wins regardless of specificity [D].
- **No inline styles** in components (strict CSP and server rendering, section 6.5). Every visual state is expressed through attributes that CSS can select: `[aria-selected="true"]`, `[aria-busy="true"]`, `[data-status="error"]`, and `[aria-expanded]`.
- **Without any CSS**, the components still render correct semantics. Only the visually hidden status text would be visible, which is why `base.css` exists (M4-D14).
- **CSS is copied into `dist/`** by a build script (tsc does not copy CSS, ARCHITECTURE section 4). `sideEffects` lists `*.css` so bundlers keep the imports (section 10.4).

### 7.2 Tokens and class hooks

**Tokens** (initial set; names are public API once released):

| Token | Purpose |
| --- | --- |
| `--ys-font-family`, `--ys-font-size`, `--ys-line-height` | Typography (inherit by default) |
| `--ys-color-text`, `--ys-color-muted`, `--ys-color-background`, `--ys-color-surface`, `--ys-color-border` | Surfaces |
| `--ys-color-accent`, `--ys-color-accent-contrast` | The active option and buttons |
| `--ys-color-highlight-background`, `--ys-color-highlight-text` | `<mark>` |
| `--ys-color-focus`, `--ys-focus-width`, `--ys-focus-offset` | Focus indicator |
| `--ys-radius`, `--ys-space-1`, `--ys-space-2`, `--ys-space-3`, `--ys-shadow` | Shape and spacing |
| `--ys-dialog-width`, `--ys-dialog-max-height`, `--ys-results-max-height` | Layout |
| `--ys-duration` | Transitions (0 under reduced motion) |

**Class hooks (public API):**

- **Search box:** `ys-combobox`, `ys-input`, `ys-clear`, `ys-status`.
- **Results:** `ys-results`, `ys-result`, `ys-result-title`, `ys-result-heading`, `ys-result-snippet`, `ys-highlight`, `ys-more`, `ys-empty`.
- **Errors:** `ys-error`, `ys-retry`.
- **Filters:** `ys-filters`, `ys-filter-group`, `ys-filter-option`, `ys-filter-count`, `ys-filters-clear`.
- **Dialog:** `ys-dialog`, `ys-dialog-trigger`, `ys-dialog-close`, `ys-shortcut`.

A consumer `className` is added to each component's root, next to its hook class.

### 7.3 Dark mode, responsiveness, focus, motion, and forced colors

- **Dark mode** (M4-D14):
  - Tokens have light defaults and a dark set under `@media (prefers-color-scheme: dark)`.
  - The attribute `data-ys-theme="light|dark"` on any ancestor forces a scheme. That suits sites with a manual theme toggle.
  - `color-scheme` is set accordingly, so native controls (checkboxes, scrollbars) match.
  - *Alternative considered:* `light-dark()`. It is more compact but needs newer engines (Safari 17.5) and ties the theme to the host's `color-scheme`.
- **Responsive:** below about 40 rem the dialog fills the viewport, so content reflows at 320 CSS px (WCAG 1.4.10). Long titles and URLs wrap (`overflow-wrap: anywhere`), and text spacing overrides do not clip (1.4.12).
- **Focus:** a visible `:focus-visible` outline on every interactive element. The active option has its own distinct style, because focus stays in the input. Indicators meet 1.4.11 contrast (3:1) in both schemes.
- **Target size:** options, buttons, and checkbox labels are at least 24 x 24 CSS px (WCAG 2.5.8).
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` sets `--ys-duration: 0s`. No JavaScript animation exists. Scrolling the active option into view never uses smooth scrolling.
- **Forced colors:** `@media (forced-colors: active)` uses system colors (`Highlight`, `CanvasText`, `Mark`) for the active option, focus, and highlights. No information is carried by color alone, because the active option also gets a border.

### 7.4 Customization levels

1. **Tokens:** override `--ys-*` on `:root` or a container.
2. **Class hooks:** unlayered consumer CSS on `ys-*` classes.
3. **`className` per component.**
4. **`renderResult`** for custom option content. The option element and its ARIA stay with the component.
5. **Headless:** import `base.css` only, or nothing.
6. **Controller only:** use `ui/controller` with any rendering technology.

The documentation example demonstrates levels 1-4 (section 9.6).

---

## 8. Accessibility Requirements

### 8.1 Patterns

- **Combobox:** the WAI-ARIA APG "combobox with listbox popup":
  - DOM focus stays in the input;
  - options are referenced by `aria-activedescendant`;
  - `aria-autocomplete="list"`, because the list filters by the typed text and nothing is inline-completed;
  - the manual selection model (M4-D8).
- **Listbox and options:** `role="listbox"` with an accessible name. `role="option"` elements with `aria-selected="true"` on the active one only, plus `aria-posinset` and `aria-setsize`. Options contain no focusable elements (M4-D9).
- **Dialog:** a native `<dialog>` opened with `showModal()` (implicitly `aria-modal`), labelled by its title. Escape closes it, and focus returns to the opener.
- **Filters:** a native `fieldset` and `legend`, and native checkboxes with visible labels including the count. A change searches without moving focus (WCAG 3.2.2: no change of context).
- **Status:** one `role="status"` region per search box, present from mount, inside the dialog when the box is in the dialog (content outside a modal dialog can be ignored by screen readers). Errors are rendered in a `role="alert"` element.

### 8.2 Keyboard

Section 5.6 for the combobox. Additionally:

- Tab order inside the dialog: input, filters, "load more" or "retry", close.
- The trigger is a native `<button>`, so Enter and Space open the dialog.
- Every interactive element is reachable by keyboard (2.1.1), and there is no keyboard trap (2.1.2): Escape and the close button always exit.

### 8.3 Focus management

| Moment | Focus |
| --- | --- |
| Dialog opens | The input (also with `autoFocus` on an inline `SearchBox`) |
| Arrow keys | Stay in the input; the active option is scrolled into view with `block: 'nearest'` so it is never hidden (2.4.11 Focus Not Obscured) |
| Dialog closes | Explicitly restored to the opener, if it still exists |
| Selection inside a single-page app | The app's job. The documentation example moves focus to the target heading (`tabindex="-1"`) after navigating, and documents the pattern |
| Retry | Stays on the retry button. Results replace the error without moving focus |

### 8.4 WCAG 2.2 AA criteria in scope

| Criterion | How M4 meets it | Checked by |
| --- | --- | --- |
| 1.3.1 Info and relationships | Roles, `fieldset` and `legend`, labels | axe, ARIA snapshot (P) |
| 1.4.3 / 1.4.11 Contrast | Token values verified in both schemes, highlights included | axe (static states), manual for hover and focus states |
| 1.4.4 Resize text / 1.4.10 Reflow / 1.4.12 Text spacing | rem-based layout; full-screen dialog under 40 rem | Playwright at 320 px and with a text-spacing stylesheet |
| 1.4.13 Content on hover or focus | The popup is dismissible (Escape), hoverable, and persistent | Keyboard and pointer tests (P) |
| 2.1.1 / 2.1.2 Keyboard, no trap | Section 5.6, section 8.2 | Keyboard-flow tests (P) |
| 2.1.4 Character key shortcuts | Only a modifier shortcut exists | Review |
| 2.4.3 Focus order / 2.4.7 Focus visible | Natural order; `:focus-visible` styles | Tests (P) plus manual |
| 2.4.11 Focus not obscured (minimum) | The active option is scrolled into view; the dialog never covers the input | Bounding-box test (P) |
| 2.5.3 Label in name | The visible placeholder or label text is contained in the accessible name | axe plus review |
| 2.5.8 Target size (minimum) | At least 24 x 24 px | Bounding-box test (P) |
| 3.2.1 On focus / 3.2.2 On input | Focus only preloads; filters search without a context change | Review plus tests |
| 3.3.2 Labels | Input label (visually hidden via `base.css` when no visible label is wanted) | axe |
| 4.1.2 Name, role, value | Attributes from the controller getters | Controller unit tests plus axe |
| 4.1.3 Status messages | Section 5.11 | Live-region tests (P) plus manual |

Reduced motion (section 7.3) goes beyond AA (2.3.3 is AAA) and is included because it costs nothing.

### 8.5 Automated vs manual

| Can be automated | Needs a person with a screen reader |
| --- | --- |
| ARIA attributes and their values per state (controller, Vitest) | Whether NVDA and VoiceOver announce the active option when `aria-activedescendant` changes |
| Roles, names, and states in the rendered DOM (`toMatchAriaSnapshot`) | Whether the result count is announced once, not too early or too late, and not interrupted by typing echo |
| Live-region *content* and its timing (P) | Whether loading and error announcements are understandable |
| axe rules (names, roles, contrast of static states, nested-interactive, duplicate ids) | Reading of highlights (`<mark>`) and snippets |
| Keyboard flows, focus movement, focus restoration (P) | Dialog entry and exit experience (VoiceOver rotor, NVDA browse and focus mode switching) |
| Target sizes, reflow at 320 px, reduced-motion computed styles (P) | Filter checkbox announcements with counts |
| Forced-colors rendering where the engine supports the emulation | Overall usability in Windows High Contrast |

**Zero axe violations are not proof of WCAG conformance** (revision 2). axe checks a subset of the success criteria, and only on the states a test puts the page in. It cannot judge many criteria at all: whether announcements are timely and understandable, whether the focus order makes sense, whether a label describes its purpose, or contrast on hover and focus states. Automated checks (axe, ARIA snapshots, keyboard and focus tests) are necessary but not sufficient. **The manual validation of section 8.6 is mandatory for M4 acceptance** (section 14, criterion 4). M4 never states WCAG 2.2 AA conformance on the basis of automated results alone. The implementation report states what was checked automatically, what was checked manually (environment, versions, date), and what remains unchecked.

### 8.6 Manual screen-reader checklist (recorded in the M4 pull request)

Environments: **NVDA with Firefox, and NVDA with Chrome (Windows); VoiceOver with Safari (macOS).** iOS stays M5.

1. Open the dialog with the trigger and with Ctrl/⌘+K: the dialog name and the input label are announced.
2. Type a query: the result count is announced once after typing stops. "No results" is announced for a miss.
3. ArrowDown and ArrowUp: each active option's title is announced, with its position "n of total".
4. Enter on an option: navigation happens, and on the documentation site focus lands on the target heading.
5. Escape: the dialog closes, and focus returns to the trigger.
6. Filters: checkbox label, state, and count are announced; a change updates the announced count.
7. Retry: with the index unavailable (the example's fault switch), the error is announced, the retry button works, and the results are announced afterwards.
8. Loading: a query typed before the index has loaded announces loading, then results.
9. Windows High Contrast: focus, the active option, and highlights remain visible.

---

## 9. Documentation Example Architecture (`examples/documentation`)

### 9.1 Purpose

The example is a static React + Vite documentation site that dogfoods YourSearch end to end:

- installation and configuration (an MDX guide page and the README);
- Markdown, MDX, and JSON indexing;
- static index generation with the CLI;
- browser runtime integration;
- the UI components, filters, and keyboard navigation;
- custom styling;
- a static `dist/` that any static server can serve.

It uses **public package APIs only**, which `check-deps` enforces (rule 5, exported subpaths).

### 9.2 Structure

```text
examples/documentation/
|- package.json               @yoursearch/example-documentation (private)
|- yoursearch.config.json      three sources (markdown, mdx, json); filters; store
|- index.html                  Vite entry (no inline script or style)
|- vite.config.ts
|- content/
|  |- guides/*.mdx             self-authored: install, configure, React components, theming
|  |- reference/errors.json    self-authored: client and core error codes, with package and retryable
|  `- generated/               gitignored: copies of docs/*.md and package READMEs (section 9.3)
|- scripts/
|  |- prepare-content.ts       copies the repository docs into content/generated/
|  |- build-pages.ts           Markdown and MDX into page data (mdast), anchors via github-slugger
|  |- build.ts                 prepare, then yoursearch build, then build-pages, then vite build, then route shells
|  `- serve.ts                 small static server with an optional strict CSP (pattern of examples/basic)
|- src/
|  |- main.tsx, App.tsx        layout, header with SearchDialog
|  |- router.ts                about 50 lines: History API, link interception, scroll and focus to anchors
|  |- DocPage.tsx              renders page data (mdast) to React elements; never HTML strings
|  `- theme.css                custom tokens, class-hook overrides, dark-mode toggle
|- e2e/                        Playwright: journey, keyboard, axe, CSP, anchors
|- test/                       Vitest: content preparation, page data, the server
`- README.md
```

### 9.3 Content sourcing (M4-D18)

The config's directory is the project root (section 2.7), so `examples/documentation/yoursearch.config.json` **cannot include `../../docs`**. Path confinement rejects it, deliberately.

| Option | Assessment |
| --- | --- |
| **A. Copy at build time** (recommended) | `scripts/prepare-content.ts` copies `docs/*.md` (the six design documents; **not** `docs/reviews/`, which are long internal planning records) and the package READMEs into the gitignored `content/generated/`. The config indexes only paths inside the example. Path confinement stays intact, and the copy step is plain, visible example code |
| B. A config at the repository root | Pollutes the root. The example is no longer self-contained, and `yoursearch build` at the root could be mistaken for a project build |
| C. The programmatic `build()` API from `@yoursearch/indexing` with the repository as the root | Hides the CLI, which is the documented path the example should demonstrate |
| D. Symbolic links | Rejected by path confinement on purpose |

**Sources** (illustrative config):

| Source id | Adapter | Content | Type | Facets |
| --- | --- | --- | --- | --- |
| `docs` | `markdown` | `content/generated/docs/*.md` | `doc` | `type`, `source` |
| `guides` | `mdx` | `content/guides/*.mdx` (with one `<Callout title>` using `indexAttributes`) | `guide` | `type`, `source` |
| `errors` | `json` | `content/reference/errors.json`, `records: "errors"`, metadata `package`, `retryable` | `reference` | `type`, `metadata.package` |

The JSON reference is self-authored from the documented error codes, so it is a fixture under PRODUCT_VISION section 10 (self-authored content only).

### 9.4 Build pipeline

```mermaid
flowchart LR
  repo["docs/*.md and READMEs<br/>(repository)"] --> prep["prepare-content.ts<br/>copy to content/generated/"]
  own["content/guides/*.mdx<br/>content/reference/errors.json"] --> cli
  prep --> cli["yoursearch build<br/>JSON config"]
  cli --> idx["public/search/<br/>manifest and artifacts"]
  prep --> pages["build-pages.ts<br/>page data with anchors"]
  own --> pages
  pages --> vite["vite build"]
  idx --> vite
  vite --> shells["route shells<br/>dist/docs/slug/index.html"]
  shells --> out["dist/: static site"]
```

- `yoursearch build` writes into `public/search/`, which Vite copies to `dist/search/`. The client uses `manifestUrl: ${import.meta.env.BASE_URL}search/manifest.json`.
- **Route shells:** `index.html` is copied to `dist/<route>/index.html` for every page route, so deep links work on any static host without rewrite rules. This is the static-website demonstration; host-specific deployment is M5.
- **Base path:** M4 serves at `/`. A base path (GitHub Pages project sites) needs the index URLs and Vite's `base` to agree, which is an **M5 deployment decision** (R9).

### 9.5 Page rendering and anchors (M4-D19)

A documentation site must render the pages that results link to, and its heading anchors must equal the anchors in the index (CONTENT_MODEL section 4.6).

| Option | Assessment |
| --- | --- |
| **A. In-example mdast renderer** (recommended) | `build-pages.ts` parses with the **already pinned** `unified`, `remark-parse`, `remark-gfm`, `remark-frontmatter`, and `remark-mdx`, then slugs headings with `github-slugger` 2.0.0, the same package and version the adapters use for the default `github` anchors. It writes page data as JSON. `DocPage.tsx` renders the mdast to React elements: headings, paragraphs, lists, tables, code, links, and emphasis. MDX JSX renders an allowlist (`Callout`); ESM and expressions are dropped, as the adapter does. **No new dependency, no HTML strings, no `dangerouslySetInnerHTML`** |
| B. `@mdx-js/rollup` plus a Markdown renderer | The idiomatic MDX site, but new dependencies, and MDX executes code at build time |
| C. Markdown to HTML (rehype) injected as HTML | Requires HTML injection, which contradicts I6 and the lint rule |

**Anchor parity is tested:** for every document in the index, every stored heading anchor exists as an `id` in the rendered page (DOC-4).

**Renderer contract and negative fixtures** (revision 2). The renderer is deliberately constrained. Every mdast node type is either **supported** or handled by a **defined fallback**. The output never contains HTML taken from the source, and every fallback emits a build warning naming the file and line. A fallback is never a silent pass-through.

| Construct | Handling |
| --- | --- |
| Headings, paragraphs, emphasis, strong, delete (GFM), inline code, code blocks, block quotes, lists (ordered, unordered, task lists as read-only text markers), tables (GFM), thematic breaks, hard breaks | **Supported.** Rendered as the corresponding React elements |
| Links | **Supported.** Relative links to another prepared document (`./ARCHITECTURE.md#x`) are rewritten to the site route and anchor; other `href`s pass `safeHref` (section 5.13). **Fallback:** an unresolvable relative `.md` link or an unsafe URL (`javascript:`, `data:`, ...) renders its text without a link |
| Fenced code with a language (`mermaid` included) | **Supported as code.** Diagrams are shown as their source, not rendered. A diagram renderer would be a new dependency and is out of scope. The repository docs contain 12 Mermaid blocks |
| Frontmatter (`yaml`) | Not rendered (metadata only) |
| Raw HTML (`html` nodes, block or inline) in Markdown | **Fallback:** rendered as literal text (React escapes it), with a warning. The repository docs contain none outside code (checked 2026-12-12) |
| Images | **Fallback:** the alt text as plain text. The repository docs contain none |
| GFM footnote references and definitions, link and image references with definitions | **Fallback:** references render as their literal label text (for example `[^1]`); definitions render as plain paragraphs at their position. The repository docs contain no footnotes |
| MDX ESM (`import`, `export`) and expressions (`{...}`) | Dropped, as the MDX adapter drops them (CONTENT_MODEL section 6.2) |
| MDX JSX, allowlisted (`Callout`, with its string-literal `title`) | **Supported** |
| MDX JSX, not allowlisted | **Fallback:** the element is dropped and its children are rendered, which matches the adapter indexing the children's text |
| MDX JSX named in the config's `excludeComponents` | Dropped with its children (matches the index) |
| MDX JSX `script`, `style`, `iframe`, `template`, `noscript` (any case) | Dropped with its children (matches the adapter) |
| JSX attributes other than the allowlisted string literals (expressions, event handlers, `style`, `dangerouslySetInnerHTML`) | Ignored, never passed to React |
| Any other node type | **Fallback:** its text content as plain text, with a warning |

**Negative fixtures (DOC-2N)** cover at least:

- **Raw HTML in Markdown:** `<script>` (block and split inline), `<img onerror>`, `<iframe>`, an HTML comment.
- **Links and images:** `javascript:` with inserted tabs and newlines; `data:` links; an image with a remote URL; reference-style links whose definition is missing.
- **Footnotes:** a footnote reference and its definition.
- **MDX code:** `import` and `export` statements; inline and block expressions.
- **MDX JSX elements:**
  - a non-allowlisted component with children;
  - a component from `excludeComponents`;
  - `<script>` written as JSX;
  - a component with an `onClick` expression, a `style`, and a `dangerouslySetInnerHTML` attribute.
- **Headings:**
  - a heading containing inline code and emphasis (its anchor must equal the one the Markdown adapter stores for the same file);
  - duplicate headings (`usage`, `usage-1`);
  - a title H1 followed by `## Usage` (anchor order, CONTENT_MODEL section 4.6).
- **Unknown nodes:** an unknown node type injected into the mdast.

Pathological nesting is not a renderer concern in M4. The example renders only trusted repository content. Parser-time hardening for adversarial Markdown is the M5 carry-forward (SECURITY section 2.4).

### 9.6 UI integration and custom styling

- **Header:** a `SearchDialog` with filters for `type` and `metadata.package`. Ctrl/⌘+K opens it.
- **`onSelect`** uses the in-example router. After navigation, focus moves to the target heading (section 8.3).
- **`useSearchClient`** creates the client in an effect with the default `preload: 'none'`. `activate()` on trigger focus or hover starts loading before the dialog opens.
- **`theme.css`** demonstrates styling: brand tokens, a class-hook override (`.ys-result-heading`), a custom `renderResult` that shows the result `type` as a badge, and a light/dark toggle through `data-ys-theme`.
- A development-only fault switch (`?fault=index-404`), handled by `serve.ts`, makes the retry flow demonstrable. It is used by the e2e tests and the manual checklist.

### 9.7 What stays in M5

- Deployment to the reference host (Q17) and from CI.
- Host guides and cache headers.
- Base path.
- The scripted six-step journey against the *deployed* output (roadmap M5).
- The full benchmark suite.

M4's journey test runs against the locally built `dist/` from a plain static server.

---

## 10. Package Structure and Dependency Analysis

### 10.1 Layout

```text
packages/ui/
|- package.json            @yoursearch/ui
|- README.md
|- tsconfig.json, tsconfig.build.json   (jsx: react-jsx; DOM lib)
|- src/
|  |- controller/          index.ts, controller.ts, keys.ts, aria.ts, highlight.ts, href.ts, errors.ts
|  |- react/               index.ts, provider.tsx, hooks.ts, search-box.tsx, search-results.tsx,
|  |                       search-filters.tsx, search-dialog.tsx, highlight.tsx, messages.ts
|  `- styles/              base.css, theme.css (concatenated into styles.css by the build script)
|- test/                   Vitest (Node): controller, utilities, SSR, built package
`- e2e/                    Playwright: harness pages (esbuild-bundled React), specs
```

### 10.2 One package or two (M4-D1)

| | **One package, subpaths** (recommended) | Two packages (`ui-core`, `ui-react`) |
| --- | --- | --- |
| Policy | Matches ARCHITECTURE section 2.3: split only with a second binding | Premature: one binding exists |
| Consumer setup | One install; `react` an *optional* peer, so controller-only users are not forced to install React | Two installs for React users |
| Tree-shaking | Subpath entries: importing `./controller` never loads React code (tested) | Same |
| Versioning | One version | Two versions in lockstep |
| Later split | Possible without breaking subpath imports if re-exported | - |

### 10.3 Dependencies (M4-D3, M4-D4, M4-D16)

| Dependency | Kind | Reason |
| --- | --- | --- |
| `@yoursearch/core` | `dependencies` (`workspace:*`) | Types only (`SearchResult`, `HighlightRange`, ...). The built JS contains no import of it (tested) |
| `@yoursearch/runtime-browser` | `peerDependencies` (plus a `devDependency` for building) | Types only. The application imports `createSearchClient` itself, so it already owns the runtime version. A peer keeps one copy and lets the package manager warn on a mismatch |
| `react` | `peerDependencies` `^18.3 \|\| ^19`, marked optional in `peerDependenciesMeta` (M4-D4) | Only `./react` imports it. TD-12 and check-deps rule 2 already require a peer |
| `react-dom` | **not** a peer; `devDependency` only | No portal is needed (native `<dialog>`). Used by the server-rendering tests |
| `@types/react`, `@types/react-dom` | dev | Typecheck |
| `@axe-core/playwright` | root dev | TD-13 planned it. **Its license is MPL-2.0** (axe-core): acceptable for a development-only tool, but outside the permissive list that applies to runtime dependencies. To be confirmed at admission |
| `eslint-plugin-react-hooks` | root dev, **optional** | Catches hook dependency mistakes. Without it, hook rules rely on review |
| `vite` | example dev | 8.4.0 is already in the lockfile (via Vitest) |
| `@vitejs/plugin-react` | example dev, **only if needed** | Vite can transform TSX on its own; the plugin adds Fast Refresh. Start without it |
| `react`, `react-dom` | example `dependencies` | The example is a React application (needs M4-D17) |
| unified packages, `github-slugger` | example dev | **Already pinned** by `@yoursearch/adapters`; same exact versions, no new lockfile entries |

**Runtime dependency count** of `@yoursearch/ui`: 0 beyond workspace packages and peers. This matches the TD summary target ("`ui` 0 beyond `runtime-browser`").

Every new dependency follows TD-02: an exact version at least 7 days old, chosen at its step, with no install scripts unless reviewed, and recorded in TECHNICAL_DECISIONS. **No jsdom, no Testing Library, no Tailwind, no router, no state library, no `use-sync-external-store`.**

### 10.4 Exports, tree-shaking, CSS, declarations

```json
{
  "name": "@yoursearch/ui",
  "type": "module",
  "sideEffects": ["**/*.css"],
  "exports": {
    "./controller": { "types": "./dist/controller/index.d.ts", "default": "./dist/controller/index.js" },
    "./react": { "types": "./dist/react/index.d.ts", "default": "./dist/react/index.js" },
    "./styles.css": "./dist/styles.css",
    "./base.css": "./dist/base.css",
    "./package.json": "./package.json"
  }
}
```

(Illustrative; no manifest is written in this review.)

- **No root `.` export** (M4-D1). A bare `@yoursearch/ui` import would hide whether React is pulled in; the subpaths make it explicit (ARCHITECTURE section 3.8 names them).
- **JS is side-effect-free**: no module-level registration. The id counter is lazy.
- **Built output** comes from `tsc -b` (TD-03), like every library package. `jsx: react-jsx` emits imports of `react/jsx-runtime`.
- **Declarations:** `.d.ts` and declaration maps from tsc. They are checked to compile in a consumer project without `skipLibCheck` (B-4).
- **Built-artifact tests:**
  - `dist/controller/**` imports no `react`;
  - no file imports `@yoursearch/core` or `@yoursearch/runtime-browser` at run time;
  - `dist/react/**` imports only `react`, `react/jsx-runtime`, and `../controller/**`;
  - no `eval`, `new Function`, or `dangerouslySetInnerHTML` anywhere in `dist/`.

### 10.5 React version compatibility (M4-D4)

TD-12 fixes the peer range `^18.3 || ^19` [D].

- **Approved (M4-D4):** keep it, with the reduced React 18.3 lane **required**. Write against the 18.3 API subset (section 6.1), and add a reduced Playwright lane with React 18.3 through npm-aliased dev dependencies (`react-18`) in the UI harness build.
- **Alternative (not chosen):** narrow to `^19`. That needs a TD-12 change, but there is no second lane, and React 19 APIs become available.

Untested support must not be claimed, so the range follows whatever is tested.

### 10.6 Tooling changes M4 would make

| File | Change | Step |
| --- | --- | --- |
| `scripts/check-deps.ts` | `ALLOWED_WORKSPACE_DEPS` entries for `@yoursearch/ui` (core, runtime-browser) and `@yoursearch/example-documentation` (runtime-browser, ui, plus the CLI as dev); add both to `NO_NODE`. **Rule 2 amended:** examples may depend on React as applications (M4-D17) | S1, S8 |
| ARCHITECTURE section 3.1 rule 5 | Same amendment in words: "Among published packages, only `ui` may depend on React, and only as a peer" | S0 |
| `eslint.config.js` | `packages/ui/src/**`: no Node, no `eval`, no `innerHTML`-family properties, `no-restricted-syntax` banning the `dangerouslySetInnerHTML` JSX attribute; `packages/ui/src/controller/**`: additionally no DOM globals (`window`, `document`, `navigator`, `location`) and no UI framework imports (as core); `examples/documentation/src/**`: the `examples/basic` HTML rules plus the JSX ban; `.tsx` files covered | S1, S4, S8 |
| `tsconfig.build.json` | Reference `packages/ui` | S1 |
| `vitest.config.ts` | Only if `.test.tsx` files are used; server-rendering tests can use `createElement` in `.test.ts` and avoid this | S4 |
| Root `package.json` scripts | `build` adds `node scripts/build-ui.ts` (CSS copy, size report); `test:e2e` adds the `ui` and documentation configs; `example:documentation` | S7, S5, S9 |
| `.gitignore` | `examples/documentation/content/generated/`, `examples/documentation/public/search/` | S8 |
| CI workflow files | **None.** The browsers job runs `pnpm test:e2e` | - |

### 10.7 Published size (M4-D20)

- **What is measured:**
  - **Controller entry:** `ui/controller`, bundled.
  - **React entry:** `ui/react`, bundled, with `react` external. It includes the controller.
  - **CSS:** `styles.css` and `base.css`, raw and gzip.

  Measurement uses the M3 settings: esbuild bundle and minify, ESM, ES2022, platform browser, gzip level 9, through a `scripts/build-ui.ts` that reuses the settings exported by `scripts/build-runtime-browser.ts`.
- **What a React consumer ships on first load:**
  - the runtime client's initial load (6,359 gzip bytes bundled, M3);
  - plus `ui/react`;
  - plus React itself, which the consumer has anyway.
- **Recommendation:** follow the M3 precedent.
  - Measure at S7.
  - Propose provisional budgets from that measurement, for a **separate approval**. As approved (M4-D20), the measurement is all that M4 commits to; no UI budget exists until that approval.
  - Only if budgets are approved: gate them in the authoritative Linux Node 24 job next to the runtime gate. That is a change to the existing `pnpm bundle-size` script, not to the workflow.
  - Calibration of all budgets remains **M5**.
  - Until measured, no number is promised. As an order of magnitude only, a target under about 10 KB gzip for `ui/react` seems reasonable for the scope in section 6. That target is not a claim.

---

## 11. Testing Strategy

**Tools follow the repository conventions:** Vitest in Node for logic and server rendering, and Playwright in Chromium, Firefox, and WebKit for everything rendered (TD-13: no jsdom, no Testing Library). Tool codes: **V** Vitest (Node); **P** Playwright in all three browsers; **P-C** Chromium only; **M** manual. Test IDs use their own prefixes so they never collide with M3's.

### 11.1 Controller unit tests (V, fake client and fake timers)

A fake `SearchClientLike` records requests, resolves or rejects them on demand, and publishes scripted `ClientState`s. Vitest fake timers drive the debounce and announcement timers.

| ID | Behaviour |
| --- | --- |
| C-L1 | Construction is pure: no timers, no client calls, and no global access (asserted with spies on `globalThis`) |
| C-L2 | `connect` reads `client.state`, subscribes, and searches a non-empty initial query once; disconnect unsubscribes, clears timers, and aborts its own request |
| C-L3 | Connect, disconnect, connect back to back (the StrictMode sequence, no microtask in between) on the same client with a non-empty initial key: exactly **one** request reaches the client (the connect microtask of the first connect was cancelled) |
| C-L4 | Connecting to another client clears results and facets and re-runs the key |
| C-L5 | `dispose` is idempotent; every later command is a no-op; a late response changes nothing; listeners receive nothing |
| C-L6 | Snapshot identity: unchanged state returns the same object; `activeIndex` changes reuse `results`, `facets`, and `filters` |
| C-L7 | Listener isolation: a throwing listener does not stop the others |
| C-L8 | **Disconnect during an in-flight request, then reconnect to the same client** (revision 2): the in-flight record is marked `disconnected` and aborted; its late response or rejection changes nothing; after reconnect the **same key is sent again exactly once**; its response is accepted and becomes the completed results. Variants: the fake rejects synchronously inside `abort()`; the fake resolves the original request after the disconnect anyway (the result is discarded); the disconnect happens while the debounce timer is pending (the timer is cleared, and reconnect sends the key) |
| C-L9 | Reconnect after **completion**: disconnect, then reconnect to the same client with completed results for the key: nothing is sent. Reconnect after a **failed** request (query scope) or an **external `ABORTED`**: the key is sent again. Reconnect with an interrupted "load more": page 1 is kept, the page is not re-sent, `hasMore` stays true |
| C-Q1 | Trailing debounce: N keystrokes within the window produce one request with the last text |
| C-Q2 | `debounceMs: 0` sends at once; `immediate`, `submit`, filter changes, `retry`, and `loadMore` bypass the debounce |
| C-Q3 | Dedupe: an NFC-equal, trim-equal key sends nothing; typing and deleting within the window sends nothing |
| C-Q4 | Empty key: no request; the controller's own request is aborted; results are cleared; status `idle` |
| C-Q5 | Stale protection: responses to older sequence numbers are never applied, including when they resolve after the newer one |
| C-Q6 | Self-aborted and superseded rejections (`ABORTED`) are ignored silently |
| C-Q7 | External `ABORTED` (the fake client rejects the latest record, whose `cancelled` is null): previous completed results kept, no re-issue, the record is not a dedupe target (the next schedule of the same key sends it), exactly one `console.warn` per controller even after several external aborts |
| C-Q10 | Own cancellations never warn: superseded, cleared, disconnected, and disposed requests, each rejected with `ABORTED` synchronously inside `abort()` (as the runtime's scheduler does) and asynchronously; the `cancelled` reason is set before `abort()` in every path; `console.warn` is never called |
| C-Q8 | IME: `composing` stores text without a request; a key with `isComposing` is not handled |
| C-Q9 | Requests are plain cloneable objects; `facets` is sent only when enabled |
| C-K1 to C-K8 | Every row of the section 5.6 table: ArrowDown, ArrowUp (with wrapping and from -1), Alt+ArrowDown, Enter with and without an active option, Escape inline (collapse, then clear), Tab, Home, End, and PageUp/PageDown not handled, return values |
| C-A1 | Combobox, listbox, and option attributes in every state (expanded, active, busy, `posinset`, `setsize`) |
| C-A2 | Ids are unique per `idPrefix`; the default prefix counter is unique per controller |
| C-A3 | Announcements: results after the stable delay, cancelled by a newer key; loading only with a pending query; errors immediately; repeated text gets a new id |
| C-F1 | `toggleFilter`, `setFilter`, and `clearFilters` send immediately, from page 1, and reset `activeIndex` |
| C-F2 | Facet values are passed through as returned (including selected zero counts) |
| C-P1 | `loadMore` appends with `offset = results.length`; `hasMore` respects `total` and `maxOffset`; a no-op without `hasMore` |
| C-P2 | A page with another `buildId` is discarded and the key is re-run from page 1 |
| C-P3 | A keystroke during a "load more" supersedes it; the appended page is never applied to the new key |
| C-E1 | Classification table of section 5.10, row by row |
| C-E2 | Index-scope retry: `preload()`, then the current key is re-run once `ready` is published; nothing is re-run without a UI retry |
| C-E3 | Query-scope retry bypasses dedupe; non-retryable errors make `retry` a no-op |
| C-E4 | `ready -> error` mid-session: previous results kept, `hasMore` false, error scope `index` |
| C-S1 | Selection: `onSelect` receives `href` from `bestHeading.url`, else `document.url`; unsafe URLs give `undefined`; the listbox collapses |
| C-S2 | Modifiers: Enter with Ctrl, ⌘, or Shift passes them to `onSelect` unchanged; `select()` without modifiers passes all false |
| C-U1 | `splitHighlights`: unsorted, overlapping, and out-of-range ranges; empty text; ranges at code-unit boundaries |
| C-U2 | `safeHref`: http, https, relative, `javascript:` with tabs and newlines inserted, `data:`, `vbscript:`, mixed case, leading controls and spaces |

### 11.2 Controller integration against the real runtime (V)

The real public client in Node: `createSearchClient({ manifestUrl: 'http://127.0.0.1:<port>/search/manifest.json', worker: false })`, over a small `node:http` static server in the test serving a CLI-built fixture (`fixtures/project-mixed`). The main-thread executor is the runtime's public `worker: false` path. Whether it runs unmodified in Node (fetch, `crypto.subtle`, `TextDecoder`) is to be confirmed at S2; the runtime's own Vitest suites run the same executor in Node.

| ID | Behaviour |
| --- | --- |
| C-I1 | Typing a sequence: one response per settled key; the results equal a direct `client.search()` of the final key |
| C-I2 | Filters and facets against the fixture's `type`, `tags`, `source`, and `metadata.category` |
| C-I3 | Pagination up to `total`; the concatenated pages equal one large request (core guarantees order) |
| C-I4 | Index error (manifest 404): index-scope error, retry after the server recovers, then results |
| C-I5 | Generation loss (a chunk 404 after `ready`): index-scope error, retry, recovery |
| C-I6 | `QUERY_INVALID` (a filter field not in the index): query-scope error, client still `ready` |

### 11.3 React component tests in real browsers (P)

**Harness:** `packages/ui/e2e/page/*.tsx`, bundled with esbuild (already a dev dependency) when the test server starts, with React, `ui/react`, and `styles.css`. It loads the **standalone runtime client** from `/runtime/client.js`, as the M3 harness does, so the Worker path is real. It is served by a test server with fault injection.

**Recommendation (M4-D22):** reuse `packages/runtime-browser/e2e/server.ts` from the `ui` e2e code by relative path. It is test code only and never shipped, so the package boundary for shipped code is untouched. *Alternative:* move it to a shared test-support folder, which touches M3 test files.

| ID | Behaviour |
| --- | --- |
| R-1 | Inline `SearchBox` and `SearchResults`: typing shows results; `aria-activedescendant` follows ArrowDown and ArrowUp; Enter selects; the default navigation works |
| R-2 | `SearchDialog`: trigger opens it; Ctrl/⌘+K opens it (`ControlOrMeta+K`); Escape, the close button, and a backdrop click close it; focus returns to the opener; the shortcut works from inside an unrelated input |
| R-3 | Focus stays in the input during arrow navigation; the active option is visible (bounding box inside the listbox viewport) |
| R-4 | Filters: checkbox toggles search; counts update; zero-count selected values are shown and can be cleared; focus does not move |
| R-5 | Retry: index 404, error shown with retry; the server recovers; retry shows results (uses the M3 fault server) |
| R-6 | "Load more": appends; `aria-setsize` equals `total`; ends at `total` |
| R-7 | Status region content per section 5.11 (results, no results, loading, error), exactly once per settled key |
| R-8 | `Highlight` and results: text resembling markup renders as text; `<mark>` count equals the ranges; no `dangerouslySetInnerHTML` in the DOM output path (lint plus built scan) |
| R-9 | Multiple providers on one page with separate clients: unique ids, independent results. With a shared client: the documented warning appears; nothing loops |
| R-10 | StrictMode harness: one effective client, no leaked Worker (`page.workers()`). The number of `search` calls reaching the client for the initial key is recorded: one is expected (section 5.12 microtask); two, with the first being the controller's own cancellation, is recorded as React's effect timing in that lane, not a failure. Never a `console.warn` |
| R-11 | Unmount during a search and with the dialog open: no errors in the console; the shortcut listener is gone |
| R-12 | Strict CSP (`STRICT_CSP` of M3): zero `securitypolicyviolation` events, Worker path in use |
| R-13 | Re-render budget (deterministic, not timing): ArrowDown re-renders at most two option rows (render counters in the harness); typing does not re-render `SearchFilters` unless facets change |
| R-14 | Responsive: dialog at a 320 px viewport has no horizontal scrolling; text-spacing stylesheet causes no clipping |
| R-15 | React 18.3 lane (required by M4-D4): R-1, R-2, R-10, and R-16 against the aliased React 18.3 build |
| R-16 | **`useSearchClient`** (revision 2), with a factory spy and a `destroy()` spy, in a page with a StrictMode root and one without: **(a) setup:** the factory runs only after mount, never during render; the first render returns `null`. **(b) re-renders** with a new inline factory on every render (20 forced re-renders): no additional factory call, no `destroy()`. **(c) StrictMode setup, cleanup, setup again:** two factory calls, the first client destroyed exactly once, before the second is returned; no committed render sees the first client after its destruction; the first client never causes a network request (`preload: 'none'`; the request log has no request attributable to it, and at most one manifest request in total once a search runs). **(d) unmount:** the live client is destroyed exactly once; no `setState` warning. **(e) remount** via a new `key`: a new client, the old one destroyed. **(f) factory throws:** the error reaches a test error boundary |
| R-17 | Pointer selection (revision 2): a primary-button click selects; Ctrl/⌘+click opens a new page (`window.open` with `noopener`, observed through the `popup` event or a stub); a **middle click (`auxclick`) does nothing**, with no selection and no navigation; options contain no focusable descendants (DOM check plus axe `nested-interactive`) |

### 11.4 Accessibility automation

| ID | Behaviour | Tool |
| --- | --- | --- |
| A-1 | axe with the WCAG 2.0, 2.1, and 2.2 A and AA tags on each state: closed, open and empty, results, active option, filters, no results, loading, error, dark scheme | P |
| A-2 | ARIA snapshots (`toMatchAriaSnapshot`) of the combobox, listbox, dialog, and filters in the key states | P |
| A-3 | Target sizes of at least 24 x 24 px for options, buttons, and checkbox labels (bounding boxes) | P |
| A-4 | Reduced motion (`reducedMotion: 'reduce'`): computed transition durations are 0 | P |
| A-5 | Forced colors: the active option and focus remain distinguishable (computed styles), where Playwright's emulation is supported | P (supported engines) |
| A-6 | Focus visible: every interactive element has a non-zero outline or box-shadow on `:focus-visible` | P |
| M-1 to M-9 | The checklist of section 8.6 | M |

### 11.5 Server rendering and hydration

| ID | Behaviour | Tool |
| --- | --- | --- |
| S-1 | `renderToString` of `SearchProvider` with every component and `client: null` in Node: no global access, deterministic markup, the dialog closed, no `style` attributes | V |
| S-2 | Importing `ui/controller` and `ui/react` in Node without DOM globals succeeds | V |
| S-3 | Hydration: harness page with server-rendered markup produced at build time, then `hydrateRoot` with a client from `useSearchClient`; no recoverable hydration errors (`onRecoverableError`), no console errors; search works afterwards | P |

### 11.6 Built package (V)

| ID | Behaviour |
| --- | --- |
| B-1 | Exports resolve: `./controller`, `./react`, `./styles.css`, `./base.css`; no root export |
| B-2 | Import graph of `dist/` (section 10.4 built-artifact rules) |
| B-3 | The CSS files exist, contain only `@layer yoursearch.*` rules, and contain no `@import` of remote URLs |
| B-4 | A consumer fixture project type-checks against the built declarations with `exactOptionalPropertyTypes` and without `skipLibCheck` |
| B-5 | Size report written; budgets enforced once approved (M4-D20) |

### 11.7 Documentation example (V for scripts, P end to end)

| ID | Behaviour | Tool |
| --- | --- | --- |
| DOC-1 | `prepare-content.ts` copies exactly the configured files; generated output is reproducible | V |
| DOC-2 | Page data: every page has headings with github-slugger anchors; MDX ESM and expressions are dropped; only allowlisted JSX renders | V |
| DOC-2N | **Negative fixtures** (revision 2), one file per unsupported construct in `examples/documentation/test/fixtures/` (Markdown and MDX). Each is run through `build-pages.ts` and the rendered output (`renderToStaticMarkup` in Node) is compared with an expected result. Each asserts the defined fallback of section 9.5, the build warning, and the absence of any HTML from the source: `<script>`, `<style>`, `<iframe>`, event-handler attributes, and `javascript:` URLs never appear in the output | V |
| DOC-3 | Journey: build, serve `dist/` with the plain static server, open the home page, Ctrl/⌘+K, type, filter by `type`, ArrowDown, Enter, arrive at the page **and** the heading anchor, with focus on the heading | P |
| DOC-4 | Anchor parity: for every indexed document, each stored heading anchor exists as an `id` in the rendered page | P (one browser suffices, Chromium; it checks content, not an engine) |
| DOC-5 | Markdown, MDX, and JSON results each appear for a known query; `metadata.package` facet works | P |
| DOC-6 | Strict CSP: zero violations; Worker execution (`execution: 'worker'`); every request stays on the origin | P |
| DOC-7 | Retry with the fault switch (`?fault=index-404`) | P |
| DOC-8 | axe on the home page, a document page, and the open dialog, in light and dark | P |
| DOC-9 | Deep link: a route opened directly (route shell) renders the page; the custom theme is applied | P |

### 11.8 Browser matrix and manual validation

- **Every P test runs in Chromium, Firefox, and WebKit**, following the M3 convention, unless marked otherwise. Exceptions:
  - DOC-4 (Chromium; content check);
  - A-5 (engines where the emulation exists);
  - R-15 (one browser for the React 18.3 lane, Chromium, to limit CI time).
- **Manual:** NVDA with Firefox and NVDA with Chrome on Windows, and VoiceOver with Safari on macOS (section 8.6). Playwright's WebKit is not Safari (M3 limitation), which is why VoiceOver uses real Safari.
- **CI:** the new Playwright configs join `pnpm test:e2e`, so the existing Linux browsers job runs them. Its 30-minute timeout must be re-checked once the suites exist (R10).

---

## 12. Performance Considerations

No performance improvement is claimed. M4 adds **deterministic behaviour tests** (request counts, re-render counts) and **non-gating diagnostics**; reference measurements remain M5.

### 12.1 Debounce and latest-wins together

| Mechanism | What it bounds | What it cannot do |
| --- | --- | --- |
| Debounce (controller, 120 ms) | The number of requests *dispatched* per typing burst: one per pause of at least 120 ms | Nothing about a request already dispatched |
| Latest-wins (runtime) | Queued work: at most one pending request per lane; superseded results are never delivered | Interrupt an engine query that has started (M3-D7) |
| Sequence check (controller) | Rendering: only the latest key's response is applied | Save engine work |

- **Without debounce,** every keystroke reaches `search()`. The first one dispatches at once (the slot is free), and each later one supersedes the queued one. Per burst that is the first query, the last query, and whatever was dispatched whenever the slot freed. On the **main-thread fallback** each of those blocks the main thread while typing.
- **With debounce,** a continuous burst usually dispatches one query.
- **The cost** is up to 120 ms added before the first results of each pause. The M3 smoke figures (non-reference) put a synthetic-1k Chromium search at p50 6.7 ms on the main thread and 22.3 ms through the Worker, so the debounce dominates perceived latency for small indexes. Tuning `debounceMs` against the 50 ms and 100 ms keystroke targets is **M5** (roadmap M4 consideration; TD-25).

### 12.2 Avoiding duplicate queries

- Dedupe by key (section 5.4, step 3).
- One controller per session (F1), so components never issue parallel requests.
- No suggestions requests (M4-D10). The engine slot is shared between lanes, so a per-keystroke `suggest()` would compete with `search()` for it.
- Facets only when needed (M4-D12).
- Reconnecting with an unchanged key sends nothing **when that key has completed results** (C-L9). An interrupted key is sent again (C-L8), so dedupe never suppresses a search that has not completed.

### 12.3 Avoiding stale rendering

- Sequence numbers.
- `buildId` continuity across pages (F9).
- The runtime already guarantees per-generation delivery (M3-D5, M3-D8).
- Results of a previous key stay visible only while `status` is `searching`, marked `aria-busy`.

### 12.4 React re-render frequency

- One snapshot per change, with structural sharing (section 5.2).
- Components select narrowly (`useSearchState`), and option rows are memoized by result and `active`.
- Expected per keystroke: the input, the status region, and (when results arrive) the list.
- Per arrow key: two option rows and the input's `aria-activedescendant`.
- R-13 asserts the arrow-key bound with render counters (deterministic, not timing).
- Loading progress updates are throttled by the runtime (every min(256 KiB, 5 %)) and re-render only components that select `client`.

### 12.5 Large result lists and keyboard navigation

- The maximum is 550 options (offset 500 + limit 50). Each page is at most 50 hydrated results, cloned once from the Worker (SECURITY section 4.5).
- No virtualization in M4: `aria-setsize` and `posinset` work without it, and the listbox scrolls inside a bounded height.
- A diagnostic records the time to render 550 options with highlights in the harness (Chromium, non-gating). Virtualization is revisited only if that or M5 data shows a problem.
- Keyboard navigation is O(1): it changes `activeIndex` and scrolls one element.

### 12.6 Dialog opening and closing

- Opening calls `activate()`, which starts the index load if needed. `SearchDialog` also calls `activate()` on trigger focus and hover, so loading starts before the click.
- First-open cost is the index load: about 65-75 ms for project-mixed and about 0.9-1.0 s for synthetic-1k in Chromium in the M3 smoke run (non-reference).
- Closing keeps the controller, results, and client, so a reopen is instant.
- `<dialog>` needs no portal and no focus-trap library.

### 12.7 Multiple components, memory, and cleanup

- Multiple components cost one controller and one request per key.
- Multiple providers with separate clients each load their own index: memory roughly doubles (M3 smoke: about 18 MiB steady for synthetic-1k in Chromium). This is documented as the price of independent sessions.
- The controller holds at most 550 results plus facets. Everything is released on a new key, disconnect, or `dispose`. The document-store cache stays bounded by the runtime's `docStoreCacheBytes`.

### 12.8 SSR safety

Section 6.5. Nothing runs on the server except pure construction and rendering; no client exists there, and no timers are started.

---

## 13. Implementation Sequence

Each step ends with `pnpm verify` (and `pnpm test:e2e` where Playwright changes), a report, and a stop for approval, as in M3. No push without an explicit request.

### S0: Decisions record (docs only)

- **Objective:** record the approved decisions as TD-29, and commit this review in its approved form (revision 2). Add pointers in the roadmap and the architecture.
- **Files:**
  - `docs/TECHNICAL_DECISIONS.md` (TD-29, the status line, the summary-table note);
  - `docs/reviews/M4_PLANNING_REVIEW.md`;
  - `docs/IMPLEMENTATION_ROADMAP.md` (status line, M4 planning pointer);
  - `docs/ARCHITECTURE.md` (status line, the section 3.1 rule 5 amendment as approved for M4, the section 3.8 pointer).

  No other file.
- **Depends on:** approval of this review (given 2026-12-12, with the revisions applied here).
- **Public API:** none.
- **Tests:** none (docs only). Checks: `pnpm format:check` (Prettier ignores `docs/`, so this confirms nothing else changed), and a relative-link and anchor check over the changed documents.
- **Acceptance:** the decisions and qualifications match the approval exactly. The diff touches documentation only. No commit until it is separately authorized.
- **Risks / decisions:** None.

### S1: `packages/ui` scaffold and framework-free utilities

- **Objective:** create the package with real code only: `splitHighlights`, `safeHref`, `resultHref`, and error classification (internal). Add the tooling for the new package.
- **Files:** `packages/ui/{package.json,README.md,tsconfig*.json,src/controller/{index,highlight,href,errors}.ts,test/*}`, `tsconfig.build.json`, `scripts/check-deps.ts` (allowed edges, `NO_NODE`), `eslint.config.js` (ui and controller blocks).
- **Depends on:** S0.
- **Public API:** `@yoursearch/ui/controller` with the three utilities. **No `./react` export yet** (no stub exports, ARCHITECTURE section 2.3).
- **Tests:** C-U1, C-U2; a check-deps test case if the script is tested.
- **Acceptance:** verify green; the controller folder passes the DOM-free lint rules.
- **Risks / decisions:** M4-D1, M4-D3 (peer on the runtime).

### S2: Controller core (state, lifecycle, requests)

- **Objective:**
  - `createSearchController` with state and snapshots;
  - `subscribe`, `connect`/disconnect, and `dispose`;
  - `activate`, `setQuery`, and `submit` with debounce, dedupe, IME, and the sequence guard;
  - status derivation;
  - error classification and `retry`.
- **Files:** `src/controller/controller.ts`, tests, a fake client.
- **Depends on:** S1.
- **Public API:** `createSearchController`, `SearchController` (the lifecycle, query, and retry commands), the state types.
- **Tests:** C-L1 to C-L9, C-Q1 to C-Q10, C-E1 to C-E4, C-I1, C-I4, C-I5.
- **Acceptance:** all green; integration against the real runtime in Node proven (or the fallback recorded if Node cannot run the main-thread executor).
- **Risks / decisions:** M4-D5, M4-D6, M4-D13; R3 (Node viability of the runtime).

### S3: Controller interaction (combobox, keyboard, filters, pagination, selection, announcements)

- **Objective:**
  - `handleKeyDown`, `setExpanded`, and `setActiveIndex`;
  - the ARIA getters and `ids`;
  - the filter commands with facets;
  - `loadMore` with the `buildId` check;
  - `select`;
  - the announcement model.
- **Files:** `src/controller/{keys,aria}.ts`, `controller.ts`, tests.
- **Depends on:** S2.
- **Public API:** the remaining controller commands and types.
- **Tests:** C-K1 to C-K8, C-A1 to C-A3, C-F1, C-F2, C-P1 to C-P3, C-S1, C-S2, C-I2, C-I3, C-I6.
- **Acceptance:** the controller is feature-complete for M4; no DOM or React import (lint plus B-2 later).
- **Risks / decisions:** M4-D8, M4-D10, M4-D11, M4-D12; the 500 ms announcement delay (provisional).

### S4: React foundation (provider, hooks, `Highlight`) and server rendering

- **Objective:** add React as an optional peer and as dev dependencies (admission per TD-02). Add `SearchProvider`, `useSearchClient`, `useSearchController`, `useSearchState`, `Highlight`, and `messages`. Set the tsconfig `jsx`. Add the server-rendering tests. Add the Playwright harness infrastructure for `ui`: the esbuild page bundling and the server wiring.
- **Files:** `packages/ui/src/react/{index,provider,hooks,highlight,messages}.ts(x)`, `packages/ui/e2e/{playwright.config.ts,page/*,fixtures.ts}`, `package.json` (peer and dev dependencies, `./react` export), ESLint JSX rules, `pnpm-lock.yaml`.
- **Depends on:** S3.
- **Public API:** `@yoursearch/ui/react` (provider, hooks, `Highlight`).
- **Tests:** S-1, S-2, R-8 (`Highlight` part), R-10 (StrictMode, provider only), R-16 (`useSearchClient`), and R-15's React 18.3 lane for R-10 and R-16.
- **Acceptance:** `renderToString` works without DOM globals; the harness runs in three browsers.
- **Risks / decisions:** M4-D4 (React range and lane), M4-D7 (state model), M4-D16 (dependencies).

### S5: Components (`SearchBox`, `SearchResults`, `SearchFilters`, `SearchDialog`)

- **Objective:** the four interactive components with the full keyboard, focus, dialog, and shortcut behaviour. The `ui` Playwright suite joins `pnpm test:e2e`.
- **Files:** `src/react/search-{box,results,filters,dialog}.tsx`, e2e specs, root `package.json` (`test:e2e`).
- **Depends on:** S4.
- **Public API:** the four components and their props.
- **Tests:** R-1 to R-7, R-9 to R-14, R-17, S-3 (hydration), and the R-15 lane (required).
- **Acceptance:** keyboard flows open, navigate, select, escape, filter, and retry pass in Chromium, Firefox, and WebKit.
- **Risks / decisions:** M4-D9, M4-D15, M4-D22; R5 (dialog cancel and close-watcher differences), R6 (`aria-activedescendant` in WebKit and VoiceOver).

### S6: Styling and accessibility automation

- **Objective:**
  - `base.css` and `theme.css`, and the built `styles.css`;
  - the tokens, class hooks, dark mode, responsive layout, focus, reduced motion, and forced colors;
  - axe in the `ui` suite (`@axe-core/playwright`).
- **Files:** `packages/ui/src/styles/*`, e2e specs, root dev dependency.
- **Depends on:** S5.
- **Public API:** `./styles.css` and `./base.css` (exported at S7 with the build script), the token and class-hook names.
- **Tests:** A-1 to A-6, plus R-14 re-run with the styles.
- **Acceptance:** zero axe violations at WCAG 2.2 AA in every listed state, in light and dark.
- **Risks / decisions:** M4-D14, M4-D16 (axe); contrast of highlight colors in both schemes.

### S7: Packaging, built-artifact tests, and size

- **Objective:**
  - `scripts/build-ui.ts` (CSS copy and concatenation, size measurement with the M3 settings);
  - `pnpm build` and `pnpm bundle-size` include `ui`;
  - the built-package tests.
- **Files:** `scripts/build-ui.ts`, root scripts, `packages/ui/package.json` (CSS exports, `sideEffects`), `test/built-artifacts.test.ts`.
- **Depends on:** S6.
- **Public API:** the CSS exports.
- **Tests:** B-1 to B-5.
- **Acceptance:** measured sizes reported; **stop for the budget decision** (M4-D20), as M3 did at S7.
- **Risks / decisions:** M4-D20.

### S8: `examples/documentation`, content and static site (no search yet)

- **Objective:**
  - the content preparation, the config, and the CLI index build;
  - page data and the mdast renderer;
  - the router;
  - the Vite build, the route shells, and the static server.
- **Files:** `examples/documentation/**` (except the search integration), `.gitignore`, `scripts/check-deps.ts` (example edges, rule 2 amendment), ESLint block.
- **Depends on:** S7 (it consumes the built `ui` only at S9, but the package layout must be final).
- **Public API:** none.
- **Tests:** DOC-1, DOC-2, DOC-2N, a server test, DOC-9 (without search).
- **Acceptance:** `pnpm example:documentation` builds and serves the static site; every page renders; there are no HTML strings.
- **Risks / decisions:** M4-D17, M4-D18, M4-D19, M4-D21; R4 (Vite and the Worker URL), R8 (anchor mismatch).

### S9: Documentation example search integration and end-to-end tests

- **Objective:**
  - `SearchDialog` with filters, `useSearchClient`, `onSelect` through the router, focus to the heading;
  - the custom theme and `renderResult`;
  - the fault switch;
  - the example's Playwright suite;
  - the README.
- **Files:** `examples/documentation/src/*`, `e2e/*`, `playwright.config.ts`, root `test:e2e`.
- **Depends on:** S8.
- **Public API:** none.
- **Tests:** DOC-3 to DOC-8.
- **Acceptance:** the journey passes in three browsers under the strict CSP on the Worker path, with zero axe violations.
- **Risks / decisions:** R4, R9 (base path stays M5).

### S10: CI confirmation

- **Objective:** confirm that the existing jobs run everything (the browsers job runs `pnpm test:e2e`; the Vitest include patterns pick up the new tests), and record the job duration. No workflow file change is expected. If one becomes necessary (for example the timeout), it is proposed separately.
- **Files:** none expected.
- **Depends on:** S9.
- **Public API:** none.
- **Tests:** a partial CI run on push (with approval to push).
- **Acceptance:** partial run green; browsers job time recorded.
- **Risks / decisions:** R10.

### S11: Acceptance (manual accessibility, diagnostics, documentation, report)

- **Objective:**
  - the manual NVDA and VoiceOver checklist (section 8.6), recorded in the pull request;
  - diagnostics: render counts and the timing of 550 options (non-gating);
  - the `ui` README;
  - ARCHITECTURE section 3.8 "As implemented";
  - TD-29 completion;
  - the M4 implementation report;
  - the full CI run (TD-27).
- **Files:** docs, `packages/ui/README.md`, `docs/reviews/M4_IMPLEMENTATION_REPORT.md`.
- **Depends on:** S10.
- **Public API:** none.
- **Tests:** M-1 to M-9; full CI.
- **Acceptance:** the section 14 criteria.
- **Risks / decisions:** manual findings may need fixes (handled as reported deviations).

---

## 14. Acceptance Criteria (M4 exit)

From the roadmap [D], extended **[N][A]**:

1. **Zero axe violations at WCAG 2.2 AA** in every state listed in A-1 and DOC-8, in Chromium, Firefox, and WebKit. This is a **necessary, not a sufficient**, condition. It does not by itself show WCAG conformance (section 8.5), and criterion 4 is required in addition.
2. **Keyboard flows pass** in all three browsers: open (trigger and shortcut), navigate, select, escape, filter, retry, and load more (R-1 to R-6, DOC-3).
3. **No `dangerouslySetInnerHTML`** and no HTML-parsing APIs in `packages/ui/src` and `examples/documentation/src` (lint), and none in the built `ui` output (B-2).
4. **The manual accessibility validation is mandatory:** the checklist of section 8.6 is recorded for NVDA with Firefox, NVDA with Chrome, and VoiceOver with Safari (environment, versions, date). Every finding is fixed or recorded as a known limitation with the maintainer's approval. **The announcement delay** (provisional 500 ms, section 5.11) is confirmed or changed by this validation, and the final value is recorded in TD-29 and the implementation report.
5. **The controller is framework-free and DOM-free:** lint rules plus B-2. The React bindings never call `client.search()` (code review plus a lint rule restricting `search(` calls to the controller folder, if practical).
6. **Public APIs only** in `examples/documentation` (`check-deps` rule 5); the example builds with the CLI and serves from a plain static server **under the strict CSP with zero violations**, searching on the Worker path (DOC-6).
7. **Server rendering:** S-1 and S-2 pass; hydration (S-3) passes in three browsers.
8. **Anchor parity** (DOC-4) passes for every indexed document.
9. **Sizes:** the `ui` entries and CSS are measured and reported (M4-D20). If the maintainer approves `ui` budgets after the S7 measurement, they are met; **no `ui` budget is approved yet**. **The M3 runtime budgets are unchanged**, with no regression in the runtime groups.
10. **React lanes:** the React 19 suites and the reduced React 18.3 lane (R-15) pass (M4-D4).
11. **No change** to `@yoursearch/core`, `@yoursearch/runtime-browser`, the manifest format, the CLI, or the CI workflow files, unless separately approved.
12. **CI:** a full CI run (TD-27) on the head commit is green, including the browsers job with the new suites.
13. **Documentation:** the `ui` README, the example README, TD-29, the ARCHITECTURE "As implemented" notes, and the M4 implementation report.

---

## 15. Risks and Unresolved Questions

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R1 | Shared-client lane competition (F1) surprises users with two search widgets | Medium | Medium | One provider shares one controller; one `console.warn` per controller on an external `ABORTED` (section 5.10); documented. A per-caller lane is a possible later runtime decision, not M4 |
| R2 | `aria-activedescendant` support differences (historically weaker in Safari with VoiceOver) | Medium | High (a11y) | Manual VoiceOver pass in S11; fallback options (for example, announcing the active option through the status region) only if the pass finds a problem |
| R3 | The runtime's main-thread executor may not run unmodified in Node for C-I tests | Low | Low | The runtime's Vitest suites run the same executor in Node; otherwise C-I tests move to Playwright |
| R4 | Vite pre-bundling relocates `runtime-browser` and breaks `new URL('./worker.js', import.meta.url)` in dev for installed packages; the Worker fails silently to the main thread | Medium | Medium | DOC-6 asserts Worker execution on the production build; dev behaviour checked at S8 with the package *installed* (not linked); `optimizeDeps.exclude` or a custom `worker` factory documented if needed |
| R5 | `<dialog>` Escape and `cancel` behaviour differs between engines (close watchers) | Medium | Low | Always synchronize on `close`; R-2 in three browsers |
| R6 | Playwright's WebKit is not Safari; the keyboard tests may pass where Safari differs | Medium | Medium | Manual Safari and VoiceOver pass; iOS in M5 |
| R7 | Announcement timing (500 ms) is wrong for screen-reader users | Medium | Medium | Validated manually; one constant to tune |
| R8 | Heading anchors on rendered pages differ from the index | Medium | Medium | The same slugger; DOC-4 parity test over every document |
| R9 | Base path for the M5 deployment (GitHub Pages project site) needs index URLs and Vite `base` to agree | High (at M5) | Medium | Explicitly deferred to M5; M4 serves at `/` |
| R10 | The browsers CI job grows past its 30-minute timeout | Low | Low | Measure at S10; propose a split or a timeout change separately |
| R11 | Supporting React 18.3 without a test lane would be an untested claim | Medium | Medium | Resolved by M4-D4: the React 18.3 lane is required (R-15) |
| R12 | axe-core's MPL-2.0 license conflicts with a stricter policy reading | Low | Low | Dev-only; explicit approval in M4-D16 |
| R13 | `ui/react` size on top of the client initial load is larger than expected | Low | Medium | Measured at S7 before budgets are set; the overrun rule from M3 applies after approval |
| R14 | Scope creep from the documentation site (rendering, routing, content) | Medium | Medium | Minimal renderer and router; user documentation and deployment stay M5 |

**Unresolved questions** (with recommendations; the decisions are in section 16):

- Whether a future runtime version should offer per-caller lanes (outside M4).
- Whether the documentation site should prerender pages (static site generation) for content without JavaScript and SEO. **Recommendation: not in M4.** Server rendering is proven in the `ui` tests, and prerendering adds build tooling. Revisit at M5 with the deployment.
- Whether `examples/basic` should later use `splitHighlights` and `safeHref` from `ui`. **Recommendation: no.** It proves the runtime alone.

---

## 16. Decisions (Approved in Principle, 2026-12-12)

All 22 decisions were approved in principle by the maintainer on 2026-12-12, as recommended in the "Recommendation" column, with the qualifications and revisions listed at the top of this document ("Revision 2" and "Approval Status"). Where a row says *revised*, *condition*, *provisional*, or *measurement only*, that qualification is part of the approval. TD-29 records the same table.

| # | Decision | Recommendation (approved) | Alternatives (not chosen) |
| --- | --- | --- | --- |
| **M4-D1** | Package structure | One package `@yoursearch/ui` with `./controller`, `./react`, `./styles.css`, `./base.css`; **no root export** | Two packages (`ui-core`, `ui-react`); a root export |
| **M4-D2** | Scope boundary | No change to core, runtime-browser, the manifest, the CLI, the M3 budgets, or the CI workflow files in M4 | Allow runtime changes (for example per-caller lanes) |
| **M4-D3** | Dependency kinds | `@yoursearch/core` as a dependency (types only); `@yoursearch/runtime-browser` as a **peer**; `react` as an **optional peer**; no `react-dom` peer. **Condition:** the generated declaration imports and pnpm's behaviour (workspace peer, optional peer, `strictPeerDependencies`, consumer install) are verified and reported before the manifest entries are final (S1, S4) | runtime-browser as a regular dependency |
| **M4-D4** | React version range | Keep `^18.3 \|\| ^19` (TD-12), 18.3-compatible APIs, and a reduced React 18.3 Playwright lane. **The lane is required** (R-15) | Narrow to `^19` (TD-12 change, no extra lane) |
| **M4-D5** | Sessions and clients | One controller per client per search session; all components of a provider share it; separate concurrent sessions need separate clients; one `console.warn` per controller on an external `ABORTED`, identified by the request record (section 5.10) | A per-caller lane in the runtime (rejected for M4 by M4-D2) |
| **M4-D6** | Controller lifecycle | Pure construction; `connect(client)` returns disconnect (reversible); `dispose()` final; the controller never creates or destroys clients; `useSearchClient(factory)` creates in an effect and destroys on unmount. **Revised:** request records distinguish completed results from live, cancelled, failed, or aborted requests; reconnecting to the same client re-sends an interrupted key; the connect search is a microtask (section 5.12). The `useSearchClient` contract ignores later factory identities and owns exactly its own client (section 6.2) | The controller takes the client at creation |
| **M4-D7** | Query state ownership | The controller is the single source of truth; no controlled `value` prop; `initialQuery`, `onQueryChange`, and imperative `setQuery` | Fully controlled `value` and `onChange` props |
| **M4-D8** | Selection model | Manual: no option active until arrow keys; Enter without an active option calls `onSubmit` | Automatic: first result active, Enter opens it (DocSearch-like) |
| **M4-D9** | Option markup and navigation | Options are not links and contain no focusable or interactive elements; selection by primary-button `click` or Enter; the default opens a new tab with Ctrl/⌘ and otherwise uses `location.assign`; **no middle click or `auxclick` handling in M4** (revision 2) | `<a>` inside options (an axe `nested-interactive` violation) |
| **M4-D10** | Suggestions | Not used by the M4 UI | Opt-in suggestions in the controller |
| **M4-D11** | Pagination | `loadMore()` appending, up to `maxOffset` (default 500) | Numbered pages; no pagination |
| **M4-D12** | Facets and filters | `facets` option, default false; the filter UI is built from response facets and appears only after a query | Always request facets (core default) |
| **M4-D13** | Debounce | Trailing 120 ms, **provisional**; no debounce for filters, submit, retry, load more, or connect; dedupe by an NFC-trimmed key, only against completed or live requests (revised, section 5.4); tuning with M5 data | Leading-edge debounce; no debounce |
| **M4-D14** | Styling | `@layer yoursearch.base` and `yoursearch.theme`; `base.css` and `styles.css`; `--ys-*` tokens; dark mode through `prefers-color-scheme` plus `data-ys-theme`; no inline styles | `light-dark()`; a single CSS file |
| **M4-D15** | Dialog implementation | Native `<dialog>` with `showModal()`; explicit focus restoration; the Ctrl/⌘+K shortcut; no single-key shortcut | A custom focus trap and a portal (needs `react-dom`) |
| **M4-D16** | New development dependencies | React and `react-dom`, `@types/react`, `@types/react-dom`, `@axe-core/playwright` (**MPL-2.0**, dev only), optionally `eslint-plugin-react-hooks`; Vite 8.4.0 (already locked) for the example, `@vitejs/plugin-react` only if needed. No jsdom or Testing Library (TD-13). **Condition:** exact versions chosen at their steps under TD-02, the axe-core license confirmed at admission, and package-manager behaviour verified as for M4-D3 | Vitest browser mode or Testing Library for component tests |
| **M4-D17** | Dependency rule amendment | `check-deps` rule 2 and ARCHITECTURE section 3.1 rule 5: among *published* packages only `ui` may depend on React (as a peer); private examples may depend on React as applications | Keep the rule and exempt only `examples/documentation` by name |
| **M4-D18** | Example content sourcing | Copy `docs/*.md` (not `docs/reviews/`) and the package READMEs at build time into a gitignored folder; self-authored MDX guides and a JSON error-code reference | A config at the repository root; the programmatic `build()` API |
| **M4-D19** | Example page rendering | In-example mdast-to-React renderer with the already-pinned unified packages and `github-slugger`; an MDX JSX allowlist | `@mdx-js/rollup` plus a Markdown renderer (new dependencies) |
| **M4-D20** | `ui` size budgets | **Measurement only:** measure at S7 with the M3 settings and report. **No budget is approved.** A budget proposal (and whether it is gated in the existing Linux Node 24 step) follows the measurement and needs its own approval; calibration at M5 | Approve budgets now |
| **M4-D21** | Example routing and static output | A History API router of about 50 lines with no dependency; per-route HTML shells; served at `/`; **deployment base-path support stays in M5**, as does host deployment | A router dependency; hash routing (conflicts with heading anchors) |
| **M4-D22** | Test infrastructure reuse | The `ui` e2e code reuses `packages/runtime-browser/e2e/server.ts` by relative path, **for tests only**: never imported by shipped code or by the example's `src/` | Move the fault server to a shared test-support folder (touches M3 tests) |

---

## Appendix: Review Against the Brief's Final Requirements

| Requirement | Result |
| --- | --- |
| Architectural claims verified against source | Every [E] statement cites the file it was verified in (section 2). Not verified (marked as such): Vite's dev behaviour for installed packages (R4), the Node viability of the main-thread executor for C-I tests (R3), axe-core's license (to confirm at admission), and engine differences of `<dialog>` cancel handling (R5) |
| Incompatibilities with the M3 public API | F1-F9 (section 2.10). None needs a runtime change; F1 is the one with a usability cost |
| Unnecessary abstractions | Rejected: a plugin system, request middleware, a state-machine library, a selector dependency, a router, a portal, a theme provider, a vanilla binding package, virtualization, suggestions. Kept with justification: ARIA attribute getters (section 5.5), the announcement model (section 5.11), `messages` (section 6.3), `useSearchClient` (section 6.8) |
| Lifecycle and cleanup requirements | Section 5.12 (controller resources), section 6.2 and section 6.6 (React effects, StrictMode, unmount), section 6.3 (dialog listeners, focus restoration); tested by C-L1 to C-L9, C-Q7, C-Q10, R-10, R-11, R-16. Revision 2 added the request records (section 5.12), the reconnect rules, and the `useSearchClient` contract (section 6.2) |
| React does not own search execution | Section 4.1, section 6.1: React calls controller commands only; acceptance criterion 5 |
| No Tailwind as a runtime dependency of `ui` | Section 7.1 and section 10.3: plain CSS, no styling dependency; Tailwind stays an M7 example question (Q9) |
| Documentation example uses public APIs only | Section 9.1; `check-deps` rule 5; acceptance criterion 6 |
| No M5 or later work absorbed | Section 2.11 and section 3.2: deployment, host guides, base path, reference benchmarks, budget calibration, iOS, `.tsbuildinfo` packaging, Actions upgrades, the S9 CSP port, the no-progress timeout, and pathological Markdown all stay out |
