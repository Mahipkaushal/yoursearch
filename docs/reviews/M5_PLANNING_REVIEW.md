# M5 Planning Review: Release Readiness for v0.1.0

> Status: **approved in principle with qualifications (maintainer, 2026-12-24)**; the outcome of each decision is in section 14.1 and in [TECHNICAL_DECISIONS TD-31](../TECHNICAL_DECISIONS.md). Step S0 (documentation only) is in progress on branch `milestone/m5-release`. Written 2026-12-23 as planning and audit only: nothing in this review has been implemented, and no package name, version, manifest, workflow, or dependency was changed while preparing it.
> *Revision 2026-12-24 (S0):* the consumer-journey findings are renumbered **J-1 to J-7** (they were D-1 to D-7, which collided with decisions D-1 to D-13), and section 5.A now states which measurements used the adapter's exact parser configuration. Nothing else in sections 1 to 13 changed.
> Audited state: `main` at `166270d` (merge of PR #6, M4). Related: [IMPLEMENTATION_ROADMAP](../IMPLEMENTATION_ROADMAP.md) (M5 and its "Proposed release path"), [TECHNICAL_DECISIONS](../TECHNICAL_DECISIONS.md) (TD-19, TD-27, TD-28, TD-29, TD-30), [SECURITY_AND_PERFORMANCE](../SECURITY_AND_PERFORMANCE.md) (section 2.4, section 3, section 5), [PRODUCT_VISION](../PRODUCT_VISION.md) (section 8, section 10).

**How to read this review.** Every statement is marked as one of:

- **[Verified]**: checked during this audit, by reading the code, running a command, or querying a public service. The command or file is named.
- **[Assumption]**: believed true but not verified here; each one names how M5 verifies it.
- **[Recommendation]**: a proposal that needs maintainer approval.

Every finding has an ID and one classification:

- **Blocker:** must be resolved before v0.1.0 is published.
- **Required:** must be completed during M5.
- **Deferred:** safe to move beyond v0.1.0.
- **Optional:** useful but not necessary.

The audit environment was the maintainer's development machine: Windows 11, Node 24.23.0, pnpm 11.29.0, npm 11.21.3. The working tree stayed clean throughout (`git status --short` empty before and after). Scratch builds, tarballs, the consumer project, and the parser measurements were written to a temporary directory outside the repository.

---

## 1. Executive Summary

M4 is merged and `main` is healthy. The product code needed for v0.1.0 exists. What is missing is everything that turns it into a release:

- publishable manifests;
- release tooling;
- a bounded Markdown parser;
- an automated consumer journey;
- user documentation.

**M5 can begin**, starting with a documentation-only step S0 that records the decisions in section 14. The most important results of the audit are below.

1. **The Markdown parse-time gap is larger than SECURITY_AND_PERFORMANCE section 2.4 records.** **[Verified]**
   - Nested emphasis is not the only quadratic shape.
   - A document with many separate short lists, which is ordinary-looking content, grows quadratically: 227 KiB took 19 s.
   - Mixed `*_` delimiter runs and MDX nested braces are also superlinear.
   - The JSON adapter's `contentFormat: 'markdown'` path parses field text with no Markdown size cap at all.
   - The planned "delimiter runs and container nesting" scan alone would not catch the list case. The hardening design must use a deterministic work estimate (section 5.A).
2. **No package can be published as it is.** **[Verified]**
   - All seven packages are `private: true`.
   - None has a `repository` field, which npm provenance requires.
   - Every tarball ships `dist/.tsbuildinfo`, and two ship `bundle-size-report.json`.
   - Source maps and declaration maps point to `../src/*.ts`, which is not packed.
   - The `workspace:` and `catalog:` conversions are correct.
3. **The consumer journey works from tarballs, but only at the Node level.** **[Verified]** An npm install of the seven packed tarballs into an empty project worked through these steps:
   - `yoursearch init`;
   - a build over Markdown, MDX, and JSON sources;
   - `query`;
   - a main-thread `createSearchClient` search over HTTP;
   - the `ui` controller;
   - a React 19 server render of the `ui` components.

   The browser part (Worker under a bundler, CSS, React 18.3, a real page) has no automated test outside the workspace.
4. **There is no release infrastructure at all.** **[Verified]**
   - No versioning tool, changelog, tag, release workflow, licence check, or audit step.
   - TD-19 is still "Open".
   - GitHub's private vulnerability reporting is **disabled** (`GET /repos/Mahipkaushal/yoursearch/private-vulnerability-reporting` returns `{"enabled": false}`), although `SECURITY.md` tells reporters to use it.
5. **There are no conflicting npm packages.** **[Verified]** `yoursearch` and all six `@yoursearch/*` names return 404 from the npm registry (2026-12-23). Ownership of the `@yoursearch` scope cannot be checked anonymously; creating the npm organization is the check and the reservation. No software product was found that makes a rename necessary.
6. **Several documents are stale** after the M4 merge, and two documents promise checks that do not exist: a licence check (PRODUCT_VISION section 10, SECURITY section 2.11) and `pnpm audit` in CI (SECURITY section 2.11).

**Proposed changes to the reduced M5 scope** (TD-30 "Proposed release path"):

- The Markdown hardening covers the four superlinear shapes and the JSON Markdown path, not only nesting.
- Publication readiness adds `repository` metadata, a source-map decision, and version-constant synchronization.
- Release tooling adds the licence check, `pnpm audit`, and enabling private vulnerability reporting.
- The consumer journey test covers a Vite production build and `vite dev`, React 18.3, and the no-bundler path.
- Documentation is **hosted on GitHub Pages** (your requirement). The reduced path had deferred deployment of `examples/documentation`, so the base-path work (M4-D21) returns to M5 (decision D-8).

---

## 2. Verified Current Milestone Status

### 2.1 Repository and CI state **[Verified]**

| Item | State | How verified |
| --- | --- | --- |
| `main` head | `166270d`, the merge of PR #6 (head `e513591`), merged 2026-12-23 06:44:32 UTC | `git log`; `GET /repos/.../pulls/6` |
| Changes after the last full CI run | `1c6fd61..166270d` touches 6 documentation files only (`docs/`, two READMEs) | `git diff --stat 1c6fd61 166270d` |
| Last full-tier run (TD-27) | [51130736619](https://github.com/Mahipkaushal/yoursearch/actions/runs/51130736619) attempt 3, green on `1c6fd61` | M4 acceptance record |
| CI on `main` after the merge | Push run 51268808464 on `166270d`: success (partial tier: Linux and Windows, browsers, bundle gate) | `GET /repos/.../actions/runs?branch=main` |
| M3 bundle budgets | Reproduced by this audit's `pnpm build` (Windows, Node 24.23, gzip 9). Every value equals the M3 acceptance record. | Build output |
| Tags, releases, changelogs | None | `git tag`; file listing |
| Changesets, release workflow, Pages workflow, Dependabot, `.npmrc` | None | `git ls-files` |
| GitHub Pages | Not enabled (`has_pages: false`) | `GET /repos/...` |
| Private vulnerability reporting | **Disabled** | `GET /repos/.../private-vulnerability-reporting` |

The M3 bundle budgets as reproduced:

| Bundle | Gzip bytes | Budget |
| --- | --- | --- |
| Worker | 21,592 | 22,000 |
| Client initial load | 6,356 | 6,750 |
| Bundler-consumer initial load | 6,359 | 6,750 |
| Main-thread fallback | 20,734 | 21,500 |
| `ui/react` | 9,573 | none (measured only) |
| First load | 15,541 | none (measured only) |

### 2.2 Milestones

| Milestone | Status | Evidence |
| --- | --- | --- |
| M0-M2 | Accepted (M2 2026-12-10, PR #2, `7ff890a`; cleanup PR #3, `c09d7b5`) | Roadmap M2 acceptance |
| M3 | Accepted 2026-12-12, merged (PR #4 `4994515`, PR #5 `c6be87f`) | Roadmap M3 acceptance, TD-28 |
| M4 | Accepted 2026-12-23, **merged** (PR #6 `166270d`) | This audit (section 2.1) |
| M5 | Not started. The scope is the "Proposed release path" (TD-30), pending approval. | Roadmap M5 |

### 2.3 Stale or incorrect documentation (finding group S)

| ID | Location | Problem | Class |
| --- | --- | --- | --- |
| S-1 | Status lines of `IMPLEMENTATION_ROADMAP`, `TECHNICAL_DECISIONS`, `ARCHITECTURE`, `M4_IMPLEMENTATION_REPORT` | They say the merge to `main` is pending or by pull request; it happened (PR #6, `166270d`) | Required |
| S-2 | Status lines of `CONTENT_MODEL`, `PRODUCT_VISION`, `SECURITY_AND_PERFORMANCE` | They mention only M0-M3 | Required |
| S-3 | TD-29 "Status" paragraph and the heading "manual findings M-3, M-4, and M-5 (... not committed)" | They say the fixes are uncommitted and list items as "open before acceptance"; they were committed (`b80fb68`, `1c6fd61`) and M4 is accepted | Required |
| S-4 | TD-29 "Provisional values" | It says the confirmed announcement delay is recorded before M4 acceptance; TD-30 superseded this (the delay stays provisional) | Required |
| S-5 | TD-30, first bullet | "M-3 and M-4 (not committed yet)": committed in `b80fb68` | Required |
| S-6 | TD-02 "As implemented at M0" | It says no build-script allowlist and no catalogs exist; `pnpm-workspace.yaml` has `allowBuilds` (esbuild denied) and a `zod` catalog | Required |
| S-7 | TD-19 and Q11 | Still "Open"; M5 must decide them (section 3, section 5.C) | Required |
| S-8 | Q9 (Tailwind in an example) | Still listed as open in TD-12 and the roadmap; TD-29 S9 decided it for `examples/documentation` | Required |
| S-9 | `README.md` | Status says "M2 and M3 accepted ... The UI comes in a later milestone"; the layout lacks `packages/ui` and `examples/documentation` | Required |
| S-10 | `CONTRIBUTING.md` | `pnpm build` is described as "Compile `@yoursearch/core`"; `pnpm test:e2e` as runtime plus basic only (it runs four suites); `example:documentation` is missing | Required |
| S-11 | `SECURITY_AND_PERFORMANCE` section 2.11 | It claims "`pnpm audit` and a license check in CI" and "automated dependency updates"; none exists | Required (implement or correct) |
| S-12 | `SECURITY_AND_PERFORMANCE` section 5.7 | Rows for artifact-size growth and smoke benchmarks "every PR" are not implemented; the table reads as current policy | Required (mark planned or deferred) |
| S-13 | `ARCHITECTURE` section 2 layout | `scripts/` is described as including a "license check"; none exists | Required (resolved by C-4) |
| S-14 | TD-01 | "The exact list will be published as a `browserslist` query"; it is not | Optional (state the browser baseline in the user docs instead) |
| S-15 | `PRODUCT_VISION` section 8 | v0.1 criteria still include a manual screen-reader pass, deployment of `examples/documentation`, and published benchmark results; TD-30 said section 8 is amended when the reduced path is approved | Required (decision D-11) |
| S-16 | `SECURITY_AND_PERFORMANCE` section 2.4 | It describes only nested emphasis; this audit found more superlinear shapes (section 5.A) | Required |

**No architecture/implementation mismatch** was found in the product code paths this audit read (adapters, packaging, CLI `init`, runtime entry points). The mismatches are documentation status (S-1 to S-16) and promised but unimplemented checks (S-11, S-12, S-13). **[Verified]** for the files read; the audit did not re-read every *As implemented* note against the code.

**Undocumented decisions found:**

- Publishing relies on pnpm copying the root `LICENSE` into each tarball (B-11). Nothing records it.
- The CLI's `$schema` path assumes a hoisted `node_modules` (B-17).
- The adapter and indexing `VERSION` constants must be bumped by hand alongside `package.json` (B-8). A test guards them, but no decision describes the release step.

---

## 3. Product Identity and Naming Assessment

### 3.1 Current identifiers **[Verified]**

| Identifier | Value | Where |
| --- | --- | --- |
| CLI package and bin | `yoursearch`, bin `yoursearch` -> `./dist/bin.js` | `packages/cli/package.json` |
| Scoped packages | `@yoursearch/core`, `config`, `adapters`, `indexing`, `runtime-browser`, `ui` | `packages/*/package.json` |
| Private workspace packages (never published) | `yoursearch-monorepo`, `@yoursearch/example-basic`, `@yoursearch/example-documentation`, `@yoursearch/example-m1-playground`, `@yoursearch/benchmarks`, `@yoursearch/ui-e2e-react-18` | manifests (all `private: true`) |
| Config file and work directory | `yoursearch.config.json` (or `.ts/.mts/.mjs/.js` with `--allow-code-config`), `.yoursearch/` | TD-15, CLI `init` |
| Runtime identity | `@yoursearch/runtime-browser@<version>` in the Worker handshake | `src/runtime-version.ts` (generated) |
| CSS hooks | `ys-*` classes, `--ys-*` custom properties, `data-ys-theme`, `@layer yoursearch.*` | `packages/ui/src/styles` |
| GitHub repository | `Mahipkaushal/yoursearch` (public, MIT) | GitHub API |

**Why the decision must be final before publishing:** a later rename breaks more than the package names. It also changes:

- the config file name;
- the `.yoursearch/` directory;
- the runtime handshake string;
- the CSS class and property prefixes users override.

**[Recommendation]**

### 3.2 Availability (checked 2026-12-23) **[Verified]**

| Name | npm registry | Note |
| --- | --- | --- |
| `yoursearch` | 404 (unclaimed) | Reserved only by a first publish |
| `@yoursearch/core`, `config`, `adapters`, `indexing`, `runtime-browser`, `ui` | 404 each | - |
| `@yoursearch/cli`, `your-search`, `yoursearch-cli`, `yoursearchjs` | 404 each | Checked as confusable or fallback names |
| npm search "yoursearch" | 4 unrelated results, none containing the name | `registry.npmjs.org/-/v1/search` |
| Scope `@yoursearch` (org or user) | **Not determinable anonymously**: `npmjs.com/org/yoursearch` and `npmjs.com/~yoursearch` answer 403 to scripted requests | **[Assumption]** available; verified when the maintainer creates the org |

### 3.3 Naming conflicts

| Finding | Assessment |
| --- | --- |
| `yoursearch.com` (different search product) | Out of scope by maintainer decision; not a reason to rename |
| "YourSearch AI", a hosted commercial AI search product (listed on aichief.com) | Different category (paid hosted AI search, not a developer library); possible confusion in web search results only. Low. |
| `robertjgabriel/yoursear.ch` (GitHub), a scraper that aggregates search engines | Small unrelated project, different spelling. Low. |
| `yousearch` (GitHub and SourceForge projects) | Different name. None. |
| npm, the CLI bin, PyPI | No package or command named `yoursearch` found | None |

**[Verified]** by npm registry queries and two web searches (2026-12-23). No trademark search was made; that is outside this audit, which is not legal advice.

### 3.4 Naming findings

| ID | Finding | Class |
| --- | --- | --- |
| N-1 | Q11 and TD-19 are open. The final package naming decision must be recorded before publication work starts (maintainer requirement): a new TD (proposed TD-31) closes Q11 | Blocker |
| N-2 | The `@yoursearch` scope must be created as a free npm organization by the maintainer (2FA on). This is both the availability check and the reservation. If it is taken, fall back to a prepared alternative scope (decision D-2); Q11's change list applies (manifests, `scripts/check-deps.ts`, the `$schema` path in `init`, docs). | Blocker |
| N-3 | The unscoped `yoursearch` can only be reserved by publishing. There is a small squatting window until the first publish. Publishing a `0.1.0-rc.0` early (D-6) closes it without a placeholder package | Required |
| N-4 | Optional repository presentation: description, topics, and homepage on GitHub are empty | Optional |

---

## 4. M5 Scope and Release Objectives

### 4.1 Objectives

1. `yoursearch@0.1.0` and the six `@yoursearch/*@0.1.0` packages are published in lockstep from CI, with npm provenance.
2. A developer who has never cloned the repository can complete the journey in section 5.D with only the published packages, in React 19 and React 18.3.
3. Markdown, MDX, and JSON-with-Markdown ingestion cannot be made to take unbounded time by content. Rejection is deterministic and visible in the publication report.
4. Minimal user documentation exists and is hosted on GitHub Pages.
5. Performance on a representative corpus is measured on desktop and throttled mobile and recorded. Budgets are not recalibrated.
6. The release candidate passes the full CI tier (TD-27) and the checklist in section 12.

### 4.2 Workstreams in scope

| Workstream | Reduced-path item (TD-30) | Changes proposed by this review |
| --- | --- | --- |
| A. Ingestion hardening | 1 | Cover the four superlinear shapes and the JSON Markdown path; a work-estimate budget, not only nesting limits |
| B. Publishable packages | 2 | Add `repository`, `homepage`, `bugs`; the source-map decision; version-constant synchronization; README links; a packed-content check |
| C. Release automation | 3 | Add the licence check and `pnpm audit` (already promised), enabling private vulnerability reporting, a protected publish job, and a rollback runbook |
| D. Consumer journey | 4 | Add a Vite production build and `vite dev`, the no-bundler path, the newest Node line, and a registry re-run against the RC |
| E. Documentation | 5 | Hosted on GitHub Pages (maintainer requirement): this brings the M4-D21 base path back into M5 |
| F. Performance sanity | 6 | Extend the smoke harness: throttling, a corpus option, and UI keystroke-to-results |
| G. RC validation | 7 | Add the consumer test and the packed-content check to the RC gate |
| S. Status cleanup | - | Documentation corrections S-1 to S-16 |

### 4.3 Out of scope for v0.1.0 (unchanged)

- PDF adapter (M6) and URL ingestion and crawling (M7).
- Server-side, hybrid, vector, or AI search (M8, M9; non-goals).
- Database integration and index partitioning (M10).
- Advanced analytics, commercial hosting, paid services, and a custom domain.
- New UI features or public API additions beyond what a blocker forces.
- Per-host deployment guides beyond GitHub Pages essentials, the full benchmark suite, budget calibration, and the manual screen-reader pass (TD-30).

---

## 5. Findings by Workstream

### 5.A Markdown and Content Ingestion Hardening

**Where content is parsed today** **[Verified]**:

| Path | Code | Bound before parsing |
| --- | --- | --- |
| Markdown and MDX files | `packages/adapters/src/internal/markdown-adapter.ts`, `parser.parse(file.text)` in `createMarkdownLikeAdapter().load` | Byte cap only: `limits.markdownFileBytes`, default 2 MiB, ceiling 16 MiB (TD-26 #12); checked by `stat` and `readFile({ maxBytes })` in `file-source.ts` |
| JSON fields with `contentFormat: 'markdown'` | `packages/adapters/src/json.ts`, `mapRecord` -> `texts()` -> `markdownToText()` | **None for Markdown.** Only the JSON file cap: 20 MiB by default, 160 MiB ceiling. All `content` paths of one record are joined, then parsed. |
| Raw HTML inside Markdown | `packages/adapters/src/internal/html.ts`, `htmlToText` (rehype-parse) | The enclosing Markdown's bound |
| YAML frontmatter | `frontmatter.ts` | 64 KiB, `maxAliasCount: 50`, core schema (SECURITY section 2.4) |
| After parsing | `markdown-extract.ts` (iterative walk) | `astDepth` 256 (`AST_DEPTH_EXCEEDED`) |

**Measurements** **[Verified]**. Standalone scripts imported the pinned versions from `packages/adapters/node_modules` on the development machine with Node 24.23. Single runs, wall clock. They are indicative, not reference numbers.

- **Exact configuration** (values in bold, plus the one-list and blockquote/JSX rows): a script that builds the adapter's parser configuration, `remark-parse`, `remark-gfm`, `remark-frontmatter`, optionally `remark-mdx`, then the `withoutTreeTransforms` step. In the nested-list row this is the 400-level value (3.3 s); the 1,000-level value is not.
- **Earlier script** (all other values): `remark-parse` and `remark-gfm` (plus `remark-mdx`), without `remark-frontmatter` and without `withoutTreeTransforms`. *Correction 2026-12-24:* the first version of this paragraph said every value came from the exact configuration.

| Shape | Input | Size | Parse time |
| --- | --- | --- | --- |
| Nested emphasis `*a ... a*` | 1,000 / 2,000 / 4,000 levels | 6 / 12 / 23 KiB | 0.55 s / 2.3 s / **12.8 s** |
| Mixed delimiter run `*_*_...` | 4,000 / 8,000 pairs | 8 / 16 KiB | 1.0 s / **4.5 s** |
| Many separate short lists (`- a\n- b\n\ntext\n\n` repeated) | 1,000 / 2,000 / 4,000 / 8,000 | 28 / 57 / 113 / 227 KiB | 0.4 s / 1.3 s / **5.1 s** / **19.1 s** |
| Nested lists by indentation | 100 / 200 / 400 / 1,000 levels | 10 / 40 / 157 / 979 KiB | 0.1 s / 0.5 s / **3.3 s** / 41.7 s |
| MDX nested expression braces `{{{...1}}}` | 1,000 / 2,000 / 4,000 | 2 / 4 / 8 KiB | 0.24 s / 0.67 s / **2.5 s**, then fails (`MDX_SYNTAX_ERROR`) |
| GFM table, 8,000 columns x 21 rows | 168,000 cells | 344 KiB | 5.9 s (about linear in cells) |
| Ordinary paragraphs, headings, inline markup | up to 4,000 blocks | up to 242 KiB | linear, about 0.3-0.7 s per 240 KiB |
| One list with 20,000 items | - | 137 KiB | 1.3 s |
| Raw HTML nesting `<div>` x 8,000 | - | 86 KiB | 10 ms |
| Backtick runs, reference definitions, `www.` autolink literals | up to 8,000 | up to 215 KiB | linear |
| Blockquotes `>` x 20,000 (with and without spaces); MDX `<A>` x 20,000 | - | 20-137 KiB | 0.4-1.1 s, **no stack overflow** |

By quadratic extrapolation, 2 MiB of the "many lists" shape would take tens of minutes. **[Assumption]**: not measured at that size. Lists are ordinary content, so a large generated changelog or API listing can trigger this cost without any adversarial intent.

| ID | Finding | Class |
| --- | --- | --- |
| A-1 | Parser time is not bounded for Markdown and MDX files (SECURITY section 2.4 "Known gap"). The measurements above confirm it and extend it to four shapes. | **Blocker** |
| A-2 | The many-separate-lists shape is quadratic. Neither a delimiter-run limit nor a nesting limit catches it, so the design planned in SECURITY section 2.4 ("delimiter runs or container nesting") is insufficient on its own. | **Blocker** |
| A-3 | The JSON `contentFormat: 'markdown'` path parses record text bounded only by the JSON file size (20 MiB by default), with no structural check. A single JSON record can carry any of the shapes above. | **Blocker** |
| A-4 | MDX nested braces cost quadratic time before failing with `MDX_SYNTAX_ERROR`. 8 KiB took 2.5 s, so the default 2 MiB cap admits far longer inputs. | Required (covered by the same budget) |
| A-5 | Deep nesting no longer overflows the stack in the adapter pipeline: TD-26 #19 holds (tests `packages/adapters/test/markdown.test.ts` "parses nesting far beyond any platform stack limit" and `mdx-json.test.ts` "parses deeply nested JSX ..."). **Note:** the same parsers *with* `remark-gfm`'s tree transform overflowed at about 5,968 (`>`) and 5,696 (`<A>`) levels under Node's default stack. The stripping in `withoutTreeTransforms` is therefore load-bearing; a regression test for the `>`-without-spaces form would protect it. | Optional (extra regression test) |
| A-6 | Wide GFM tables are linear but expensive (about 35 s at 2 MiB, extrapolated). | Required (decide: include table cells in the budget, or document) |
| A-7 | Raw HTML (rehype-parse), code spans, reference definitions, and autolink literals scaled linearly in this audit. | None needed (recorded) |
| A-8 | No adversarial test covers parse *time*. Existing adversarial tests cover depth, YAML, binary content, invalid MDX, prototype keys, and size (`fixtures/project-adversarial`, adapter tests, `indexing/test/build.test.ts`). | Required |
| A-9 | SECURITY section 2.4 must be updated with these measurements and the chosen bound (S-16). | Required |

**Recommended design** **[Recommendation]** (decision D-3):

1. **A linear pre-parse scan**, `scanMarkdownStructure(text, { mdx })`, internal to `@yoursearch/adapters`.
   - It runs on the decoded string, after the byte cap, before `parser.parse`.
   - It runs for Markdown files, MDX files, and the JSON `contentFormat: 'markdown'` text.
   - It is one pass over the text, outside fenced code blocks, splitting blocks at blank lines.
   - It counts by code units of the decoded string. Its result depends only on the bytes, which keeps ARCHITECTURE section 6.3 determinism.
2. **A work estimate rather than only per-feature caps.** The quadratic shapes cost about k^2 for k structures in one scope, so the scan computes:
   - the sum over blocks of (emphasis and strikethrough delimiter characters)^2;
   - the sum over blocks of (link and image openers `[`)^2;
   - for MDX, the sum over blocks of (expression brace depth)^2 and (JSX openers)^2;
   - (list blocks in the document)^2;
   - the maximum container nesting (blockquote markers plus list indentation levels);
   - optionally, GFM table cells.

   A document is rejected when any estimate exceeds its fixed limit. Per-feature hard caps (for example container nesting <= 100) back up the estimates.
3. **Calibration.**
   - Fix the limits so that the worst *accepted* input at the 16 MiB ceiling parses in a bounded time. Proposed target: under 2 s per file on the development machine, recorded as a non-gating measurement, never as a test assertion.
   - Every real document in the repository must pass. The corpus for that check: `docs/`, the package READMEs, `fixtures/project-mixed`, `fixtures/corpus-dev`, and `examples/documentation/content`.
4. **Outcome.**
   - A new diagnostic, proposed `MARKDOWN_TOO_COMPLEX`, through `context.logger.invalid`. The existing `onInvalid` policy then decides whether the build fails, and the publication report lists the document as excluded (`INVALID`, with the code).
   - For a JSON record: `JSON_RECORD_INVALID` with the same reason.
   - **No wall-clock limit.** SECURITY section 2.4 already rejects it.
5. **Limits are fixed in v0.1, not configurable.** The same policy as the other per-field limits (SECURITY section 3); configurability can come later without a format change.
6. **Determinism and versions.** Rejection changes output only for documents that were previously accepted with pathological structure, and the fixtures are expected to stay unchanged. The adapter `VERSION` changes at release anyway (B-8).

**Tests to add** **[Recommendation]**:

- An adversarial matrix: each shape just below and just above its limit, for Markdown, MDX, and JSON-with-Markdown. Each case asserts the exact diagnostic code, the exclusion in the publication report, and that sibling documents are still indexed.
- A no-false-positive suite: every repository document listed above passes the scanner.
- Unit tests for the scanner's block splitting, fenced-code skipping, CRLF input, a BOM, and a file that ends inside a fence.
- `fixtures/project-adversarial` gains one file per shape (generated at test time where large). The determinism report then covers the rejections on Linux, macOS, and Windows.
- A non-gating diagnostic script (for example `benchmarks/src/run-markdown-limits.ts`) that records parse times at each accepted limit.

### 5.B Publishable npm Packages

**Tarball inspection** **[Verified]**: `pnpm build`, then `pnpm pack --pack-destination <temp>` in each package, then `tar -tzf` and the packed `package.json`.

| Package | Files | `.tsbuildinfo` | Maps | Report | LICENSE | Packed dependencies |
| --- | --- | --- | --- | --- | --- | --- |
| `yoursearch` | 36 | yes | 16 | - | yes | the four `@yoursearch/*` packages at `0.0.0` |
| `@yoursearch/core` | 92 | yes | 44 | - | yes | `minisearch ~7.2.0` |
| `@yoursearch/config` | 33 | yes | 14 | - | yes | core `0.0.0`, `zod 4.6.7` |
| `@yoursearch/adapters` | 60 | yes | 28 | - | yes | core `0.0.0`, unified packages (exact), `zod 4.6.7` |
| `@yoursearch/indexing` | 92 | yes | 44 | - | yes | config and core `0.0.0`, `zod 4.6.7` |
| `@yoursearch/runtime-browser` | 90 | yes | 40 | **yes** | yes | core `0.0.0` |
| `@yoursearch/ui` | 75 | yes | 34 | **yes** | yes | core `0.0.0`; peers `@yoursearch/runtime-browser ^0.0.0`, `react ^18.3 \|\| ^19` (optional) |

No test files, `src/`, or `e2e/` files are packed. `files: ["dist", "README.md"]` (plus `schema` for config) works as intended apart from the items below.

| ID | Finding | Evidence | Class |
| --- | --- | --- | --- |
| B-1 | All seven publishable packages are `private: true`; `npm publish` refuses them | `packages/*/package.json` | **Blocker** |
| B-2 | No `repository` field in any manifest. npm provenance checks that `repository.url` matches the GitHub repository the workflow runs in, and fails the publish otherwise. Also missing: `homepage`, `bugs`. **[Assumption]** about the exact npm check: it is documented npm behaviour; the RC publish (D-6) proves it. | manifests | **Blocker** |
| B-3 | Scoped packages publish as restricted by default; they need `publishConfig.access: "public"` (or `--access public`, or Changesets `access: "public"`). Without it the first publish fails; nothing leaks. | manifests | Required |
| B-4 | `dist/.tsbuildinfo` is in every tarball (the M3 and M4 carry-forward) | `tar -tzf` | Required |
| B-5 | `dist/bundle-size-report.json` is in the `runtime-browser` and `ui` tarballs (the M3 carry-forward). CI uploads the runtime report from `dist/`, so excluding it through `files` (`"!dist/bundle-size-report.json"`) avoids a workflow change. | `tar -tzf`; `ci-matrix.yml` | Required |
| B-6 | `.js.map` and `.d.ts.map` files reference `../src/*.ts` (`"sources":["../src/index.ts"]`), and `src` is not packed, so every map is broken for consumers. Bundlers such as Vite may warn about missing sources (**[Assumption]**, verified by the consumer test). Options: (a) pack `src` so maps and "go to definition" work, or (b) stop packing maps. | `dist/index.js.map` in core | Required (decision D-4) |
| B-7 | Package READMEs: "Not published yet" banners, contributor-oriented content, and relative links `../../docs/...` that do not resolve on npmjs.com or in `node_modules`. Affected READMEs: adapters, config, core, indexing, runtime-browser, and ui. | READMEs | Required |
| B-8 | Version constants. `packages/adapters/src/version.ts` and `packages/indexing/src/version.ts` are hand-kept `'0.0.0'` (they enter the manifest and `buildId`) and are guarded by `packages/indexing/test/version.test.ts`. `runtime-version.ts` is generated at build. `packages/cli/test/cli.test.ts` lines 53 and 70 hardcode `'0.0.0'`. A Changesets version bump edits only `package.json`, so the release step needs a version-sync script (or generated constants) and the CLI test must read the version from `package.json`. CLI snapshots may also change. | files named | Required |
| B-9 | The `workspace:*` -> `0.0.0`, `workspace:^` -> `^0.0.0`, and `catalog:` -> `4.6.7` conversions are correct in every packed manifest. With lockstep versions the internal dependencies are exact. | packed `package.json` | Verified, none |
| B-10 | The CLI bin has `#!/usr/bin/env node`, and `npx yoursearch` works after an npm install of the tarball | `dist/bin.js`; consumer smoke test | Verified, none |
| B-11 | `LICENSE` is in every tarball because pnpm copies the root `LICENSE` when a package has none (file identical to the root). Publishing with the npm CLI instead would omit it. Publish with pnpm, and assert `LICENSE` in the packed-content check (B-14). | `diff` of the packed and root `LICENSE` | Required (assert it) |
| B-12 | Engines. `config`, `adapters`, `indexing`, and `cli` declare `>=22.18`; `core`, `runtime-browser`, and `ui` declare none, by design (TD-01). The floor 22.18 is not itself tested: CI installs the latest 22.x. Node 22 reaches end of life in April 2027 (TD-01 plans a documented major change). | manifests; `ci-matrix.yml` | Optional (run the RC consumer test once on 22.18.0) |
| B-13 | Peers. `ui` -> runtime-browser `workspace:^` becomes `^0.1.0` at release (>=0.1.0 <0.2.0), matching lockstep. `react` is an optional peer `^18.3 \|\| ^19`, with no `react-dom` peer (M4-D3). The npm install of React 19 with the tarballs succeeded. | packed manifest; smoke test | Verified, none |
| B-14 | No automated check of packed contents exists. Add one: pack all seven packages and assert an allowlist per tarball. It must assert: no `.tsbuildinfo` or size report; `LICENSE`, `README.md`, and `package.json` present; no `workspace:` or `catalog:` left; `private` absent; `repository.directory` correct; and every `exports` target present in the tarball. | - | Required |
| B-15 | Export maps are unchanged and fit the documented use. `core`: `.` and `./errors`. `runtime-browser`: `.` and `./worker`; the standalone files (`dist/standalone/*`) are not exported, which suits copying but needs documentation (J-5). `ui`: no root export (M4-D1). `cli`: `./package.json` only, because programmatic builds go through `@yoursearch/indexing`. | manifests | Verified, none (document) |
| B-16 | `publint` or `@arethetypeswrong/cli` as one-off checks at the RC | - | Optional |
| B-17 | `yoursearch init` writes `"$schema": "./node_modules/@yoursearch/config/schema/yoursearch.config.schema.json"` (`packages/cli/src/commands/init.ts:105`). That works under npm, because `@yoursearch/config` is hoisted (verified in the consumer project). Under pnpm's isolated layout a consumer that installs only `yoursearch` has no top-level `@yoursearch/config` (**[Assumption]**, verified in J-2). Options: document `pnpm add -D @yoursearch/config`, or ship the schema in the CLI package and point to it. | `init.ts`; smoke test | Required |

### 5.C Release Automation

| ID | Finding | Class |
| --- | --- | --- |
| C-1 | No versioning tool, changelog, release workflow, or tags exist. TD-19 (Changesets, lockstep before 1.0, provenance from CI only) is still "Open". | **Blocker** |
| C-2 | Private vulnerability reporting is disabled on the repository, but `SECURITY.md` sends reporters there. Only the maintainer can enable it (repository Settings -> Security). | **Blocker** |
| C-3 | `SECURITY.md` says "no published releases yet" and gives no supported-version table. Update it at release: 0.1.x supported, fixes released as patch versions. | Required |
| C-4 | The licence check promised by PRODUCT_VISION section 10 ("CI checks licenses before the first release") and SECURITY section 2.11 does not exist. Proposal: a script using pnpm's built-in `pnpm licenses list --prod --json`, so no new dependency, that fails when a production dependency of a publishable package is outside the permissive list (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, plus reviewed exceptions recorded in TECHNICAL_DECISIONS). Development-only licences (MPL-2.0 axe-core, EPL/GPL elkjs) are already recorded in TD-29 and stay out of scope, because nothing from them is published. | Required |
| C-5 | `pnpm audit` (SECURITY section 2.11) does not run anywhere. Proposal: `pnpm audit --prod` in the release workflow, failing on high or critical advisories in production dependencies. Not in the per-push CI, where registry flakiness would block unrelated work. | Required |
| C-6 | A release workflow is needed: `.github/workflows/release.yml`, manual dispatch only. Minimal design: (1) a `verify` job: checkout of the release commit, frozen install, build, `pnpm run verify`, pack, the packed-content check, licence check, audit, and the consumer journey smoke test, with no secrets and `contents: read`; (2) a `publish` job: needs `verify`, runs in a protected GitHub environment (for example `npm`) with the maintainer as required reviewer, has `id-token: write`, and publishes with provenance. Third-party actions are pinned by commit SHA. The workflow takes no input that becomes a shell command. | Required (decision D-7: workflow changes) |
| C-7 | Publish authentication. Option (a) is npm trusted publishing (OIDC): no long-lived token, provenance automatic. **[Assumption]**: it needs a recent npm CLI and is configured per existing package on npmjs.com, and pnpm's support must be confirmed, so the very first publish may need a token. Option (b) is a short-lived granular npm token stored as an environment secret, revoked after the first publish, then a move to trusted publishing. | Required (decision D-6) |
| C-8 | Versioning tool. TD-19 recommends Changesets. Proposal: `@changesets/cli` as the only new dev dependency (admission check at the step), `fixed` group of the seven packages, `access: "public"`, `baseBranch: "main"`, and the default changelog generator, which needs no GitHub token. The version step runs locally and is committed; no Changesets bot pull requests are needed for a single maintainer. The alternative, a manual `pnpm -r exec` version bump plus a hand-written `CHANGELOG.md`, has no dependency but no per-package changelogs. | Required (decision D-5) |
| C-9 | Tagging. One annotated tag `v0.1.0` on the release commit, plus a GitHub Release with the changelog. Changesets' per-package tags (seven tags per release) are switched off. **[Assumption]**: the `--no-git-tag` option of `changeset publish`, verified at the step. | Required |
| C-10 | No rollback procedure. npm versions cannot be reused, and `npm unpublish` is limited (time window and dependents). The runbook: `npm deprecate` the bad version with a message, publish a patch, and move `latest` with `npm dist-tag` if needed. Document it in a `RELEASING.md` or a CONTRIBUTING section. | Required |
| C-11 | GitHub Actions `@v4` majors emit Node 20 deprecation warnings (M4 S10 note). The new release workflow should use current majors, SHA-pinned. Updating `ci.yml` and `ci-matrix.yml` is separate. | Required for release.yml; Optional for CI (Deferred unless warnings become failures) |
| C-12 | Automated dependency updates (SECURITY section 2.11, Dependabot or Renovate) | Deferred |
| C-13 | A donation option (GitHub `FUNDING.yml`) | Deferred (maintainer's future decision) |

### 5.D End-to-End Consumer Journey

**Done in this audit** **[Verified]** (Node level, npm, Windows, Node 24.23, React 19 from the registry):

1. An empty project with `npm install` of the seven tarballs plus `react@19` and `react-dom@19`: 130 packages, no errors.
2. `npx yoursearch init` detected the Markdown and MDX folders and wrote `yoursearch.config.json` with the content-exposure notice. A JSON source was added by hand (`init` does not detect JSON).
3. `npx yoursearch build`: 3 documents, `outDir` `public/yoursearch`, all budgets ok.
4. `npx yoursearch query "theme"` found the MDX document, and `query "raw byte"` found the JSON record.
5. A local Node HTTP server served `public/`. `createSearchClient({ manifestUrl, worker: false })` from `@yoursearch/runtime-browser` returned the Markdown document for "install".
6. `@yoursearch/ui/controller` imported and created a controller. `@yoursearch/ui/react` exported `Highlight`, `SearchBox`, `SearchDialog`, `SearchFilters`, `SearchProvider`, `SearchResults`, `useSearchClient`, `useSearchController`, and `useSearchState`, and `renderToString` with React 19 succeeded.

**Not covered** (and not covered by any existing test outside the workspace):

- a real browser;
- the Worker loaded through a consumer's bundler;
- the stylesheet imports;
- React 18.3 from the registry;
- pnpm as the consumer's package manager;
- a static server plus a typed search in a page.

| ID | Finding | Class |
| --- | --- | --- |
| J-1 | No automated consumer journey test exists. `packages/ui/test/consumer/` type-checks against built declarations inside the workspace; the M4 S1 and S7 tarball checks were one-off and manual. | **Blocker** (the test must exist and pass for the RC) |
| J-2 | The Worker under consumer bundlers. A Vite *production* build works in the workspace example (DOC-6, `execution: 'worker'`). The *dev server* path was never checked (TD-29, S9). **[Assumption]**: Vite's dependency pre-bundling may break `new URL('./worker.js', import.meta.url)` inside `node_modules`; if so, the fix is documentation (`optimizeDeps.exclude`) or the runtime's `worker` factory option. | Required |
| J-3 | React 18.3 from the registry with the tarballs. The workspace React 18.3 lane (R-15) bundles against a test project, not a published install. | Required |
| J-4 | pnpm as the consumer package manager (strict peers, isolated layout; affects B-17) | Required |
| J-5 | No-bundler path. `dist/standalone/` holds `client.js`, its chunk, the fallback chunk, and `worker.js`. `examples/basic` copies them inside the workspace. Consumers need documented copy instructions and the same-origin rule. | Required (documentation plus one test case) |
| J-6 | Base path. `init`'s default `outDir` `public/yoursearch` fits Vite's `public/`, served at `/yoursearch/manifest.json`. On a GitHub Pages project site the manifest URL must include `/<repo>/` (E-2). | Required (documentation) |
| J-7 | Next.js, webpack, and other bundlers are not tested | Deferred (documented as untested) |

**Proposed test** **[Recommendation]** (`scripts/consumer-journey.ts`, or a dedicated Playwright config; decision D-7 on where it runs):

1. `pnpm build`, then pack the seven packages into a temporary directory.
2. Create a fresh project outside the workspace, then `npm install` the tarballs plus exact pins of `react`/`react-dom` (19.3.1 lane and 18.3.1 lane) and `vite` 8.4.0, the version the repository already uses.
3. Write Markdown, MDX, and JSON content and a JSON config; run `npx yoursearch build --strict` and `npx yoursearch query`.
4. Write a small React page: `SearchProvider`, `useSearchClient`, `SearchDialog`, and `@yoursearch/ui/styles.css`. Run `vite build`, serve `dist/` with a plain static server, then use Playwright (Chromium, Firefox, WebKit) to open the page, type a query, check a result from each source type, and check `execution: 'worker'`.
5. `vite dev`, same check in Chromium.
6. The no-bundler variant: copy the `dist/standalone` files and use a page with `<script type="module">`, in Chromium.
7. Repeat steps 2 and 3 with pnpm (Linux) to cover B-17 and strict peers.
8. At the RC (D-6), re-run steps 2-5 against the registry versions instead of the tarballs.

### 5.E Documentation Readiness

| ID | Finding | Class |
| --- | --- | --- |
| E-1 | No user documentation exists. The six `docs/*.md` files are design documents. The package READMEs are contributor-oriented (B-7); `ui/README.md` (233 lines) is the most complete. The root README describes development from the repository only. | **Blocker** (minimal set below) |
| E-2 | Hosting on GitHub Pages (maintainer requirement) differs from the reduced path, which deferred deploying `examples/documentation` and its base path. A project site is served under `/yoursearch/`, so the example needs base-path support (M4-D21): the router base, Vite `base`, the manifest URL, links, and the route shells. The Pages build also needs Chromium for the Mermaid diagrams (TD-29 S9), which the browsers job already installs. | Required (decision D-8) |
| E-3 | GitHub Pages constraints to document. No custom response headers, so no header-based CSP: only `<meta http-equiv>`, which cannot express `frame-ancestors`. **[Assumption]**: a fixed short cache lifetime on all files, so `manifest.json` revalidation relies on the runtime's `cache: 'no-cache'` fetch (M3-D16), and old hashed files disappear on deploy (`INDEX_FETCH_FAILED` -> retry; Q17). | Required |
| E-4 | Required content facts already exist in the design docs and only need user-facing wording: public index exposure (SECURITY section 2.10), CSP directives (section 2.6, T-W5, T-E2), trusted vs untrusted configs (section 2.9), no phrase search (Q6), the CJK limitation (Q7), and the browser baseline (TD-01). | Required |
| E-5 | The configuration reference can be written from `packages/config/schema/yoursearch.config.schema.json`, which is already generated by `pnpm config-schema`. A generator is optional. | Required (reference); Optional (generator) |
| E-6 | Per-host guides (Netlify, Cloudflare Pages, Vercel), relevance tuning beyond a short `--explain` section, and a custom-adapter guide | Deferred |

**Minimum documentation set for v0.1.0** **[Recommendation]**. The source of truth is Markdown under a new `docs/guide/`: readable on GitHub, linked from the npm READMEs, and rendered on GitHub Pages by `examples/documentation`, which would also index `docs/guide/` (a change to its content preparation, M4-D18).

| Page | Contents |
| --- | --- |
| Getting started | The six-step journey with React; under 10 minutes |
| Installation | Packages and their roles, Node `>=22.18`, browser baseline, React `^18.3 \|\| ^19`, npm and pnpm (B-17) |
| Configuration reference | Every config key, defaults, limits, `--allow-code-config`, `--strict` |
| Content sources | Markdown, MDX (parsed, never evaluated), JSON mapping and `contentFormat`, frontmatter aliases, URL mapping, anchors (`github` slugger), the new structural limits (A) |
| CLI | `init`, `build`, `validate`, `query --explain`, `inspect --publication`, exit codes |
| React UI | Provider, `useSearchClient`, components, `renderResult`, `onSelect` and focus after a selection in a single-page application (the M-4 pattern), the keyboard model |
| Browser runtime without React | `createSearchClient`, states, errors and retry, `preload`, `worker` option, the standalone files without a bundler (J-5), the controller for other frameworks |
| Styling and theming | `styles.css` vs `base.css`, `--ys-*` tokens, `data-ys-theme`, class hooks, keeping the listbox as the scroll container (F-2 rule) |
| Static hosting and caching | `manifest.json` revalidated and hashed files immutable; GitHub Pages specifics (E-3); base paths (J-6); same-origin rule (M3-D3) |
| Security and content exposure | Public index, `store.content`, `inspect --publication`, CSP directives, untrusted pull requests |
| Troubleshooting | Each `SearchClientError` code, `integrity: 'unavailable'` on plain HTTP, Worker fallback reasons, `INDEX_TOO_LARGE`, `MARKDOWN_TOO_COMPLEX`, stale manifest after a deploy |

### 5.F Performance Sanity Checks

**Existing evidence** **[Verified]**:

- **M3 browser smoke run:** `benchmarks/results/2026-12-12-800de7a-dirty-win32-node24-browser-smoke.json`, summarized in M3 report section 9.1. It was run on the development machine with no throttling.
  - Synthetic 1k documents (3.38 MB raw index), Chromium Worker: load 971 ms, first result 1,192 ms, search p95 62.6 ms.
  - Firefox Worker: load 3,329 ms.
  - `fixtures/project-mixed`: first result 102-223 ms in every browser and mode.
- **M4 550-option diagnostic** (TD-29 S11): load more 19-77 ms.
- **Core Node benchmarks** (TD-25), which are not browser numbers.

| ID | Finding | Class |
| --- | --- | --- |
| F-1 | The smoke harness (`benchmarks/src/run-browser-smoke.ts`) has no CPU or network throttling, no corpus option (synthetic 1k and project-mixed only), and no keystroke-to-results measurement through the UI (it measures runtime round trips). | Required (extend the harness; benchmark code only) |
| F-2 | The representative corpus is undefined. The maintainer's portfolio content is outside this repository. **[Recommendation]**: (1) the `examples/documentation` index (real developer documentation, already built by the repo); (2) a synthetic corpus sized to the intended integration, with the size stated by the maintainer; synthetic 1k stays as an upper reference. | Required (decision D-9) |
| F-3 | Measurements to record: time to ready and to first result; query round trip p50 and p95 in Worker and main-thread modes; UI keystroke-to-rendered results in Chromium, reported with and without the 120 ms debounce; Chromium steady memory and main-thread load peak (the Worker peak stays unavailable). Profiles: the development desktop, and Chromium with 4x CPU throttling plus "fast 4G" network emulation through CDP (SECURITY section 4.4 reference mobile). Firefox and WebKit unthrottled only (no CDP). | Required |
| F-4 | Budgets: the M3 budgets were "reviewed again at M5" (M3-D11). Per the maintainer, they are not recalibrated from desktop data: record the review outcome as "unchanged for v0.1.0" in the new TD. No UI budget (M4-D20). | Required (record) |
| F-5 | Release-blocker criteria for performance **[Recommendation]**: a blocker is a *functional* failure on the representative corpus under throttled mobile (a load error, an unexpected fallback, a crash, a tab running out of memory, unbounded memory growth across 100 queries). Missing the 50 ms desktop or 100 ms mobile keystroke targets (TD-25 goals, not an SLA) is recorded and documented, and debounce tuning goes to the backlog. | Required (decision D-9) |
| F-6 | The full benchmark suite, `oss-docs` corpus, CI smoke regression gate (SECURITY section 5.7), Worker peak memory, throttled Firefox and WebKit, the T3 stalled-load timeout, and the debounce and announcement-delay tuning | Deferred |

### 5.G Full CI and Release-Candidate Validation

**Current strategy** **[Verified]** (`ci.yml`, `ci-matrix.yml`, TD-27):

- The gate job skips push runs covered by a same-repository pull request.
- Partial tier: Linux and Windows x Node 22 and 24.
- Full tier (manual dispatch): adds macOS, then the determinism comparison over all six reports.
- `browsers (ubuntu-latest, Node 24)` runs `pnpm test:e2e` (four Playwright suites) in both tiers.
- The bundle gate runs in the Ubuntu Node 24 job.

| ID | Finding | Class |
| --- | --- | --- |
| G-1 | A full-tier run on the RC head commit is mandatory (TD-27). GitHub assigns no macOS runners to this repository in the IST evening; plan the dispatch for an IST morning. | **Blocker** (must pass) |
| G-2 | The consumer journey test (J-1) and the packed-content check (B-14) are not in CI. Proposal: a `consumer (ubuntu-latest, Node 24)` job in `ci-matrix.yml` (both tiers) plus a pnpm and Windows CLI-only variant in the full tier; or the release workflow only. | Required (decision D-7) |
| G-3 | Newest Node line. TD-01 says the CI matrix includes "the newest release line", but the matrix is Node 22 and 24 only. **[Assumption]**: Node 26 is current (released April 2026) and LTS since October 2026; verify at the step. Proposal: run the consumer journey (CLI part) on it at the RC; adding it to the matrix is optional. | Required (RC check) |
| G-4 | Browser tests run on Linux only (TD-27, risk R9); Windows and macOS browsers are not tested | Deferred (document) |
| G-5 | `browsers` uploads `test-results` for the runtime and basic suites only, not `ui` or `examples/documentation` | Optional |
| G-6 | The release must publish exactly the validated commit: the release workflow checks out the tag, and the checklist confirms that the tag's SHA equals the full-run SHA | Required |

---

## 6. Security and Release Blockers

| # | Blocker | Workstream | Resolution |
| --- | --- | --- | --- |
| 1 | Unbounded Markdown and MDX parse time, including the quadratic many-lists shape (A-1, A-2) | A | Deterministic structural work budget with tests |
| 2 | JSON `contentFormat: 'markdown'` parses unbounded text (A-3) | A | Same scanner, applied per record |
| 3 | Final naming decision not recorded; scope not reserved (N-1, N-2) | Naming | New TD closes Q11; maintainer creates the npm org |
| 4 | Packages are `private` and lack `repository` (needed for provenance) (B-1, B-2) | B | Manifest metadata step |
| 5 | No versioning, changelog, or publish workflow; TD-19 open (C-1) | C | Changesets (or the alternative), `release.yml` |
| 6 | Private vulnerability reporting disabled while `SECURITY.md` points to it (C-2) | C | Maintainer enables it |
| 7 | No automated consumer journey from packed packages (J-1) | D | Consumer journey test, passing |
| 8 | No user documentation (E-1) | E | Minimum documentation set |
| 9 | Full CI tier on the RC head commit (G-1) | G | Manual dispatch, IST morning |

Required items with a security dimension that are not blockers: licence check (C-4), `pnpm audit` (C-5), SHA-pinned release actions and a protected publish environment (C-6, C-11), publish authentication hygiene (C-7), tarball contents (B-4 to B-6, B-14), `SECURITY.md` content (C-3), and the GitHub Pages CSP limits (E-3).

---

## 7. Deferred Beyond v0.1.0

Each item is safe to defer because it changes no published API, artifact format, or security guarantee of v0.1.0, or because TD-30 already deferred it.

| Item | Source |
| --- | --- |
| Manual screen-reader validation (NVDA confirmation of M-3 to M-5, M-10 to M-12, NVDA + Chrome, VoiceOver + Safari); the 500 ms announcement delay stays provisional | TD-30 |
| F-1 (Firefox diagram tests under parallel load, documentation site only), F-4, F-5, F-12 (site presentation), and `ui` polish F-6, F-8, F-9 | TD-30 |
| Full benchmark suite, budget calibration, UI budget, Worker peak memory, CI smoke regression gate | Roadmap M5 (TD-30 deferral), F-6 |
| Per-host guides beyond GitHub Pages; relevance-tuning and custom-adapter guides | E-6 |
| Next.js, webpack, and framework build plugins (Q14: after v0.1, as wrappers over `@yoursearch/indexing`) | J-7, Q14 |
| CJK bigram mode (Q7; documented as a limitation) | Q7 |
| T3 stalled-load timeout; middle-click; per-caller runtime lanes | TD-28, TD-29 |
| Dependabot or Renovate; `FUNDING.yml` | C-12, C-13 |
| CI actions `@v4` -> current majors in `ci.yml` (unless warnings become failures) | C-11 |
| Windows and macOS browser runs | G-4 |
| Configurable structural limits | Section 5.A item 5 |

---

## 8. Package Publication Readiness Assessment

| Package | Role for a consumer | Install as | Ready now? | Must change before publishing |
| --- | --- | --- | --- | --- |
| `yoursearch` | CLI: `init`, `build`, `validate`, `query`, `inspect` | dev dependency | No | B-1, B-2, B-4, B-6, B-7, B-8 (`cli.test.ts`), B-17 |
| `@yoursearch/core` | Search core; types for custom adapters | transitive (direct for adapter authors) | No | B-1, B-2, B-3, B-4, B-6, B-7 |
| `@yoursearch/config` | Config schema, `defineConfig`, loader | transitive (direct for TS configs) | No | B-1 to B-4, B-6, B-7 |
| `@yoursearch/adapters` | Markdown, MDX, JSON adapters | transitive | No | B-1 to B-4, B-6 to B-8; **A-1 to A-3** |
| `@yoursearch/indexing` | Build pipeline; programmatic builds | transitive (direct for programmatic builds) | No | B-1 to B-4, B-6 to B-8 |
| `@yoursearch/runtime-browser` | `createSearchClient`, Worker, standalone files | dependency | No | B-1 to B-7 |
| `@yoursearch/ui` | Controller, React bindings, CSS | dependency (React optional peer) | No | B-1 to B-7 |

**Verified as ready:**

- dependency conversion in the packed manifests (B-9);
- the export maps and the CLI bin (B-10, B-15);
- `engines` (B-12);
- peers (B-13);
- independent installability with npm at the Node level (section 5.D).

**Versioning strategy** **[Recommendation]**:

- Lockstep (TD-19 fixed group). All seven packages publish `0.1.0` together.
- Pre-1.0, a minor version may break the artifact format or API, and the changelog says so.
- Patch versions are compatible.
- The runtime handshake (`RUNTIME`) already pins the Worker to the same release.

---

## 9. Proposed Implementation Sequence

Every step ends with a report and stops for approval (milestone gates). Branch: `milestone/m5-release`, created from `main` at `166270d`. Push policy: decision D-10.

| Step | Content | Main outputs |
| --- | --- | --- |
| **S0** (docs only) | Commit this review. Add the new TD, proposed TD-31 "v0.1.0 release decisions": naming final (closes Q11 and TD-19), versioning, publish authentication, docs hosting, hardening design, performance criteria, budgets unchanged. Amend PRODUCT_VISION section 8 (D-11). Status cleanup S-1 to S-10 and S-15; mark S-11 and S-12 as planned or deferred; close Q9. | Docs |
| Maintainer actions (parallel with S0-S2) | Create the npm org (2FA); enable private vulnerability reporting; create the protected `npm` environment; later, enable Pages (source: GitHub Actions) | Settings outside the repository |
| **S1** | Markdown hardening (A): measurement script, scanner, wiring into the Markdown, MDX, and JSON paths, diagnostic code, tests, determinism fixtures, SECURITY section 2.4, CONTENT_MODEL reason codes | Adapter change plus tests |
| **S2** | Publishable packages (B): manifest metadata, `private` removed, `publishConfig`, `files` exclusions, source-map decision, README rewrites with absolute links, version-sync script, packed-content check (B-14) | Manifests, scripts, READMEs |
| **S3** | Release tooling (C): Changesets configuration (or the alternative), licence check, `SECURITY.md`, `RELEASING.md` runbook, `release.yml` (dry-run mode first) | Tooling, workflow (D-7) |
| **S4** | Consumer journey test (D): tarballs; React 19 and 18.3; Vite build and dev; no-bundler; pnpm; CI job (D-7) | Test plus CI job |
| **S5** | Documentation (E): `docs/guide/`; root README, CONTRIBUTING, package READMEs; `examples/documentation` base path and GitHub Pages workflow | Docs, example change, Pages workflow |
| **S6** | Performance sanity (F): harness extension, runs, result files, report section | Benchmark code, results |
| **S7** | Release candidate (G): version `0.1.0-rc.0` (if D-6), full CI tier, RC publish to the `next` dist-tag, registry consumer re-run, fixes if any | RC on npm |
| **S8** | Release: version `0.1.0`, full CI tier on the release commit, publish, `v0.1.0` tag, GitHub Release, post-publish verification, M5 implementation report, roadmap acceptance record | v0.1.0 |

S1 and S6 are independent of the rest and could run in either order. S1 comes first because it is the security blocker with the most design uncertainty.

---

## 10. Dependencies Between Workstreams

```text
S0 decisions (naming, versioning, auth, hosting, budgets)
 |-- S1 hardening (A) --------------------------------------+
 |-- S2 packages (B) --+-- S3 release tooling (C) ----------+
 |                     +-- S4 consumer journey (D) ---------+
 |                     +-- S5 documentation (E) <-- S4 -----+--> S7 RC --> S8 release
 |-- S6 performance (F) ------------------------------------+
 maintainer actions (npm org, private reporting, environment, Pages) --> S3, S5, S7
```

- **B before C and D:** the publish job and the consumer test need final manifests and `files` rules. D can begin on current tarballs, but its assertions follow B.
- **D before E is finished:** the guides document only what the consumer test proves (Worker under `vite dev`, no-bundler copy, pnpm `$schema`).
- **A before the RC:** the adapter `VERSION` and the documentation of the new diagnostic must be final in the published code.
- **N-1 and N-2 before S3's publish job and S7:** the names must be reserved.
- **E-2 (base path) depends on the maintainer enabling Pages.** It does not block the npm publish if D-8 is approved as proposed.

---

## 11. Acceptance Criteria per Workstream

**A. Ingestion hardening**

1. Every shape in the section 5.A table above its limit is rejected before parsing with the new diagnostic code, in Markdown, MDX, and JSON-with-Markdown, and the publication report lists it.
2. Every repository document named in the no-false-positive suite passes.
3. The worst accepted input at each limit parses within the agreed target on the development machine (recorded, not asserted).
4. The full-tier determinism comparison includes the adversarial project with the new files and is green.
5. SECURITY section 2.4 states the bound, and the known-gap note is closed.

**B. Publishable packages**

1. The packed-content check passes for all seven tarballs: no `.tsbuildinfo` or size report; `LICENSE`, `README.md`, and `repository` with the right `directory`; maps resolved per D-4.
2. `private` is removed and `publishConfig.access` is public for scoped packages.
3. The version-sync script plus `version.test.ts` keep the constants equal to `package.json`, and the CLI test reads the version from it.
4. README links are absolute; no "Not published yet".

**C. Release automation**

1. `release.yml` runs in dry-run mode end to end with no secret in the `verify` job.
2. The publish job requires environment approval, has `id-token: write` only there, and uses SHA-pinned actions.
3. The licence check and `pnpm audit --prod` pass.
4. Changelogs are generated for `0.1.0`.
5. `SECURITY.md` is updated, and private reporting is enabled (maintainer).
6. The `RELEASING.md` runbook covers RC, release, deprecate, and patch.

**D. Consumer journey**

1. The scripted journey passes from tarballs in Chromium, Firefox, and WebKit: React 19 with a Vite production build, React 18.3 with a Vite production build, `vite dev` (Chromium), the no-bundler page (Chromium), and a pnpm install (CLI and build).
2. A search returns Markdown, MDX, and JSON results with `execution: 'worker'`.
3. The same journey passes against the registry RC.

**E. Documentation**

1. The minimum set in section 5.E exists under `docs/guide/` and is linked from the root and package READMEs.
2. Every command and snippet in "Getting started" is exercised by the consumer test or copied from it.
3. The documentation site is live on GitHub Pages under the project base path, search works there, and the DOC suite passes with the base path (if D-8 is approved as proposed: by the end of M5, not before the npm publish).

**F. Performance**

1. One result file per profile (desktop; throttled mobile Chromium) for each agreed corpus, with environment metadata.
2. A report section compares the results with the TD-25 goals without changing any budget.
3. No functional failure under F-5's criteria.

**G. Release-candidate validation**

The section 12 checklist is complete for the RC and for the release commit.

---

## 12. Proposed Release-Candidate Validation Checklist

Run for `0.1.0-rc.N` and again for the `0.1.0` release commit.

**Before tagging**

- [ ] All M5 steps approved; working tree clean; the release commit is on `main` (merged by pull request).
- [ ] `pnpm install --frozen-lockfile` from a clean clone.
- [ ] `pnpm run verify`: format, lint (type-aware), typecheck, `check-deps`, Vitest.
- [ ] `pnpm bundle-size`: M3 budgets unchanged and green (authoritative: CI Ubuntu, Node 24).
- [ ] `pnpm test:e2e`: runtime, basic, `ui` (React 19 and the 18.3 lane), and the documentation suites in Chromium, Firefox, and WebKit (CI `browsers` job).
- [ ] The packed-content check on all seven tarballs.
- [ ] The licence check; `pnpm audit --prod` with no high or critical advisory.
- [ ] The consumer journey test from tarballs (section 5.D, all lanes).
- [ ] **The full CI tier (TD-27) on the head commit:** six test jobs (Linux, macOS, and Windows x Node 22 and 24), `browsers`, and the cross-platform determinism comparison over six reports from the same attempt. Dispatch it in the IST morning.
- [ ] The consumer journey (CLI part) on the newest Node line and on Node 22.18.0.
- [ ] Changelog reviewed; versions lockstep; the `VERSION` constants and `RUNTIME` equal `package.json`.
- [ ] `SECURITY.md` updated; private vulnerability reporting enabled.

**Publish**

- [ ] The tag (`v0.1.0-rc.N` or `v0.1.0`) points to the full-run SHA.
- [ ] `release.yml` dispatched for the tag; `verify` green; environment approval given; publish succeeds for all seven packages (`next` for an RC, `latest` for the release).
- [ ] The npm page of each package shows provenance linked to the workflow run.

**After publishing**

- [ ] The consumer journey against the registry versions (fresh project, npm and pnpm).
- [ ] `npm view <pkg>@<version>` for all seven: dependencies resolved to the same version; no `workspace:` or `catalog:`.
- [ ] GitHub Release with notes; for 0.1.0, `latest` dist-tag check.
- [ ] Roadmap M5 acceptance record and the M5 implementation report.

**Rollback:** see C-10. Never unpublish to "fix" a release. Deprecate, then patch.

---

## 13. Final Recommendation

**M5 can begin**, with S0 (documentation only), once the decisions below are approved.

- **Nothing in the code base prevents the start.** The product is merged, green on `main`, and functionally installable from tarballs.
- **Readiness for a release candidate depends on:**
  - the nine blockers in section 6;
  - three maintainer actions outside the repository (npm organization, private vulnerability reporting, the protected environment, and later GitHub Pages).
- **The largest uncertainty is A,** the Markdown structural budget: its limits need calibration against real content to avoid false rejections. It is therefore scheduled first.

---

## 14. Decisions Requiring Maintainer Approval

| # | Decision | Recommendation |
| --- | --- | --- |
| D-1 | Approve this plan and the revised reduced M5 scope (section 4.2) | Approve |
| D-2 | Final names: `yoursearch` and `@yoursearch/*` (no rename), recorded in TD-31; the maintainer creates the `@yoursearch` npm org; a fallback scope chosen in advance in case it is taken | Keep the names; create the org before S2 ends |
| D-3 | Hardening design (section 5.A): a deterministic pre-parse work-estimate budget for Markdown, MDX, and JSON-with-Markdown; fixed limits in v0.1; rejection as an invalid document through `onInvalid`; diagnostic name `MARKDOWN_TOO_COMPLEX`; GFM table cells included or only documented (A-6) | Approve; include table cells |
| D-4 | Source maps (B-6): (a) pack `src` so maps work, or (b) do not pack `.map` files | (a): maps and "go to definition" work for an open-source library |
| D-5 | Versioning (C-8): Changesets with a fixed group, the default changelog, versioning done locally, one `v0.1.0` tag; or a manual bump with a hand-written changelog | Changesets, as TD-19 recommends |
| D-6 | Publish authentication and RC (C-7, N-3): first publish as `0.1.0-rc.0` to the `next` dist-tag with a short-lived granular token in a protected environment, then trusted publishing for `0.1.0` and later | Approve |
| D-7 | Workflow changes (C-6, G-2, E-2): a new `release.yml`, a new Pages workflow, and a `consumer` job in `ci-matrix.yml` | Approve all three |
| D-8 | Documentation hosting (E-2): `docs/guide/` Markdown as the source; the GitHub Pages deployment of `examples/documentation` with base-path support is required within M5 but does not block the npm publish | Approve |
| D-9 | Performance (F-2, F-5): the representative corpus (the `examples/documentation` index plus a synthetic corpus at the intended integration size, which the maintainer states) and the functional-failure-only blocker criteria; budgets unchanged | Approve, and state the intended corpus size |
| D-10 | Push policy for `milestone/m5-release`: push per step (CI after each) or once at the end as in M4. The RC needs pushes. | Push after each approved step from S1 on, so CI covers the hardening early |
| D-11 | Amend PRODUCT_VISION section 8 for v0.1: replace the manual screen-reader pass with the automated gates (TD-30); replace "deployment of `examples/documentation`" with GitHub Pages hosting of the documentation; replace "published benchmark results" with the recorded sanity measurements | Approve, worded in S0 |
| D-12 | New development dependency `@changesets/cli` (if D-5), with an admission check at S3. The consumer test installs exact pins of `react`, `react-dom`, and `vite` from the registry into a temporary project at test time (network access, no repository dependency). | Approve |
| D-13 | Newest Node line at the RC (G-3), and Node 22.18.0 once (B-12) | Approve |

### 14.1 Maintainer Decisions (2026-12-24)

The table above is kept as proposed. The maintainer approved the reduced M5 scope in principle with these qualifications; [TECHNICAL_DECISIONS TD-31](../TECHNICAL_DECISIONS.md) records them with their open items.

| # | Outcome | Differs from the recommendation |
| --- | --- | --- |
| D-1 | Approved, subject to the qualifications below | - |
| D-2 | `yoursearch` and `@yoursearch/*` retained. No npm organization is created, no fallback scope is chosen, nothing is published yet; namespace ownership and the publishing strategy need separate verification | Yes: no org creation and no fallback scope in M5 for now (N-2 stays open) |
| D-3 | Approved; GFM table cells are included in the work-estimate budget. The algorithm and limits still need implementation and validation | - |
| D-4 | Option (b): no unusable source-map files are shipped | Yes: (b) instead of (a) |
| D-5 | Changesets | - |
| D-6 | npm trusted publishing preferred from the first release, if technically supported. No RC publication and no token without separate maintainer authorization | Yes: no token-based first publish and no RC without a further authorization |
| D-7 | Approved: release, GitHub Pages, and consumer CI workflow changes within M5. Stable publishing stays behind explicit maintainer approval | - |
| D-8 | Approved: GitHub Pages hosting is part of M5 | - |
| D-9 | Corpora: 1,000 documents (normal-project validation), 10,000 (large-project validation), 50,000 (stress diagnostics only, not a v0.1 support commitment) | Sizes stated. The F-5 blocker criteria are not confirmed yet (TD-31 open item 6) |
| D-10 | Push after each approved implementation step from S1 on, after local validation. Nothing is pushed during S0 | - |
| D-11 | Approved with the revised scope and the hosting decision | - |
| D-12 | Approved: Changesets, and exact-pinned `react`, `react-dom`, and `vite` for isolated consumer testing | - |
| D-13 | Node 22.18.0 stays the minimum; Node 26 is included in RC validation | - |
| B-17 | Direction: ship the JSON schema as an asset of the CLI package; not implemented in S0 | Chosen over documenting `pnpm add -D @yoursearch/config` |
| C-4 | Licence allowlist: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0; anything else needs explicit review | - |

**Consequences for this plan:**

- **N-2 and N-3** stay open until namespace ownership is verified. Blocker 3 (section 6) is half resolved: the naming decision is recorded, but the reservation is not.
- **S7** publishes an RC only after a separate authorization (D-6).
- **The 10,000-document corpus** of D-9 is larger than the default index budgets if it is the M1 synthetic generator's (27.5 MiB raw and 7.52 MiB gzip, TD-25, against 25 MiB and 5 MiB). This conflict stays open (TD-31 open item 5) and is decided in S6. S0 does not resolve it and changes no budget, limit, or corpus.
