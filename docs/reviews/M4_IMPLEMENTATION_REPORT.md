# M4 Implementation Report: Search UI and `examples/documentation`

> Status: **accepted 2026-12-23** (maintainer). Steps S0-S9 and S11 (`4c1dde0` to `ab493ef`), the post-S11 fixes F-2 and F-3 (`e120a7f`), M-3, M-4, and F-13 (`b80fb68`), and F-14 (`1c6fd61`) are on branch `milestone/m4-ui`, pushed once on 2026-12-22. S10: push run [51127816444](https://github.com/Mahipkaushal/yoursearch/actions/runs/51127816444) (partial tier) and full run [51130736619](https://github.com/Mahipkaushal/yoursearch/actions/runs/51130736619) (attempt 3), both green on `1c6fd61`. Merged to `main` by PR #6 (merge commit `166270d`, 2026-12-23). Under [TD-30](../TECHNICAL_DECISIONS.md#td-30-release-priorities-the-product-before-documentation-quality-maintainer-2026-12-22) (2026-12-22), manual screen-reader testing and documentation-site presentation are deferred, not release prerequisites (section 10).
> Plan: [M4 planning review](./M4_PLANNING_REVIEW.md) (revision 2); decisions: [TECHNICAL_DECISIONS TD-29](../TECHNICAL_DECISIONS.md#td-29-m4-search-ui-decisions-approved-in-planning-2026-12-12); manual checklist: [M4 manual accessibility checklist](./M4_MANUAL_ACCESSIBILITY_CHECKLIST.md).

This report separates what was **planned**, what was **implemented**, the **deviations** and their approval, the **browser findings**, the **acceptance evidence**, and what is **open** or **deferred**.

## 1. Summary

| Item | Planned | Implemented |
| --- | --- | --- |
| `@yoursearch/ui/controller` | Framework-free, DOM-free controller over `SearchClient`: debounce, request records, keyboard model, filters, paging, announcements, ARIA getters (review section 5) | All of it |
| `@yoursearch/ui/react` | Provider, hooks, `SearchBox`, `SearchResults`, `SearchFilters`, `SearchDialog`, `Highlight`; React `^18.3 \|\| ^19` (review section 6) | All of it, with a React 18.3 lane |
| Styles | `base.css` and `styles.css` in `@layer yoursearch.base` and `yoursearch.theme`, `--ys-*` tokens (review section 7) | All of it |
| `examples/documentation` | React and Vite site built from the repository's documents, CLI index, mdast renderer, router, static output, search dialog, custom theme, fault switch (review section 9) | All of it, plus Tailwind CSS styling and Mermaid diagrams rendered at build time (maintainer requests, section 4) |
| Tests | 83 automated test IDs (C, R, A, B, S, DOC) and the manual checklist M-1 to M-9 (review section 11) | All 83 automated IDs covered, plus the post-S11 regression tests; manual checklist: run in NVDA + Firefox only (9 of 12 passed, 3 partial; section 9.2) |
| Sizes | Measured, no UI budget (M4-D20) | Measured; the M3 runtime bundles are unchanged |
| Protected packages | No change to core, the runtime, the manifest, the CLI, the M3 budgets, or CI (M4-D2) | Comments and test names only (maintainer-requested typography cleanup) |

**Roadmap exit criteria:**

- *Zero axe violations at WCAG 2.2 AA:* met in every automated state (A-1, DOC-8), in three browsers and both schemes. Necessary, not sufficient. The automated acceptance review found one state that A-1 and DOC-8 did not cover (F-2); it is fixed, and both suites now include it.
- *Keyboard flows pass:* met (R-1 to R-6, DOC-3) in Chromium, Firefox, and WebKit.
- *No `dangerouslySetInnerHTML`:* met (lint in `packages/ui/src` and `examples/documentation/src`; built-output scan B-2).

## 2. Public API (as implemented)

**`@yoursearch/ui/controller`**

- `createSearchController(options)`. Options: `idPrefix`, `debounceMs` (120), `pageSize`, `maxOffset` (500), `facets` (false), `initialQuery`, `initialFilters`, and the callbacks `onSelect`, `onSubmit`, `onQueryChange`.
- The controller: `getState`, `subscribe`, `connect(client)` (returns the disconnect function), `activate`, `setQuery`, `submit`, `setFilter`, `toggleFilter`, `clearFilters`, `loadMore`, `retry`, `setExpanded`, `setActiveIndex`, `handleKeyDown`, `select(index, modifiers)`, `ids`, `getComboboxAttributes`, `getListboxAttributes`, `getOptionAttributes`, and `dispose`.
- `splitHighlights`, `safeHref`, `resultHref`, and the types `SearchClientLike`, `SearchControllerState`, `SearchSelection`, `SearchUiError`, `SearchErrorCode`, and the rest listed in the package index.

**`@yoursearch/ui/react`**

- `SearchProvider` (controller options, `client`, `messages`), `useSearchClient(factory)`, `useSearchController()`, and `useSearchState(selector, isEqual?)`.
- `SearchBox`, `SearchResults` (`renderResult`, which returns a result's `title` and `details`), `SearchFilters` (`fields`), `SearchDialog` (`open`, `defaultOpen`, `onOpenChange`, `shortcut`, `filters`, `children`), and `Highlight`.
- Without `onSelect`, a chosen result follows its link: in a new tab (`noopener`) with Ctrl or Cmd held, otherwise in the page.

**Styles:** `@yoursearch/ui/styles.css` (base and theme) and `@yoursearch/ui/base.css` (layout only), with the `ys-*` class hooks of review section 7.2 and `data-ys-theme` to force a scheme.

**Package:** exports `./controller`, `./react`, `./styles.css`, `./base.css`, and `./package.json`; no root export; `sideEffects` lists only CSS. Dependencies: `@yoursearch/core` (types only), the runtime as a peer (types only), and `react` as an optional peer.

## 3. Step history

All steps are local commits on `milestone/m4-ui`, created from `origin/main` at `c6be87f`. At the maintainer's request (2026-12-12), the branch is pushed once, when all of M4 is complete.

| Step | Commit | Content |
| --- | --- | --- |
| S0 | `4c1dde0` | TD-29, the planning review, status lines |
| S1 | `7b8179d` | Package scaffold, rendering utilities (`splitHighlights`, `safeHref`, `resultHref`), check-deps rule 9, ESLint rules |
| S2 | `8dac8c0` | Controller core: connect, debounce, request records, retry, dispose |
| S3 | `5c19d3b` | Keyboard model, ARIA getters, filters, paging, selection, announcements |
| S4 | `6f5a6ba` | React provider, hooks, `Highlight`; React 18.3 lane; Playwright setup |
| S5 | `cfff9b4` | `SearchBox`, `SearchResults`, `SearchFilters`, `SearchDialog` |
| S6 | `4c88a39` | `base.css`, the default theme, axe checks (`@axe-core/playwright` 4.14.1) |
| S7 | `db9709e` | Stylesheet packaging, built-artifact tests, size measurement |
| (cleanup) | `ad96514` | Typographic characters replaced with plain ASCII across the repository (maintainer request) |
| S8 | `0a930ab` | `examples/documentation` without search: content, index, pages, router, static output |
| S9 | `8af0f15` | Search on the site, custom theme, fault switch, DOC-3 to DOC-8; Tailwind CSS; Mermaid diagrams; two `ui` fixes |
| S11 | `ab493ef` | Diagnostics, manual checklist, documentation, this report |
| (post-S11) | `e120a7f` | F-2 and F-3 fixed from the automated acceptance review; the review report; M-1 recorded |
| (post-S11) | `b80fb68` | Manual findings: M-3 (result rows: the option holds the title, the details describe it) and M-4 (the selection waits for the page, then focus moves once to the heading); M-5's expectation corrected; F-13 (the scrolling listbox out of the Tab order); TD-30 and the release classification |
| (post-S11) | (the F-14 commit) | F-14: keyboard access to Load more and Try again in the inline variant |
| S10 | runs on `1c6fd61` | CI confirmation (moved after S11, see section 4): push run 51127816444 (Linux and Windows, Node 22 and 24, browsers 10.1 min) and full run 51130736619, attempt 3 (macOS too, browsers 9.0 min, cross-platform determinism), all green. The macOS jobs waited for runners on attempts 1 and 2 |

## 4. Decisions and clarifications during implementation

| Date | Decision | By |
| --- | --- | --- |
| 2026-12-12 | Push `milestone/m4-ui` only once, when all of M4 is complete; S10 (CI) therefore follows S11 | Maintainer |
| 2026-12-14 | UI sizes are measured only for M4. The S7 budget proposal (5,600 / 10,000 / 16,500 / 4,000 / 1,300 gzip bytes) was declined | Maintainer |
| 2026-12-15 | No typographic characters (em and en dashes, arrows, ellipsis characters, section signs, middle dots, curly quotes) in project text; plain ASCII. Applied repository-wide in `ad96514`, keeping behaviour-relevant characters (the snippet ellipsis, the analyzer's apostrophe joiner, test data, byte-exact fixtures) | Maintainer |
| 2026-12-15 | Style the documentation example with a CSS framework: Tailwind CSS 4 and its typography plugin were chosen; a component library (shadcn/ui, Radix) was not, because it would duplicate the `ui` components the example exists to show | Maintainer request; choice reported |
| 2026-12-15 | Render the documents' Mermaid diagrams instead of showing their code: real Mermaid at build time (chosen over an in-house layout renderer), shown as images, with zoom and a full-screen view. This changes review section 9.5, which kept diagrams as code | Maintainer |
| 2026-12-22 | Fix F-2 and F-3 of the automated acceptance review as post-S11 fixes; keep F-1 open as an acceptance blocker, with the failing Firefox tests unchanged | Maintainer |
| 2026-12-22 | M-3: name each option by its title and describe it by its details. When that design failed axe `label-content-name-mismatch` (WCAG 2.5.3), restructure the result row (the option holds the title only) rather than drop the change or record an exception | Maintainer |
| 2026-12-22 | M-4: a site-only fix. The dialog stays open while the destination loads, then closes as focus moves to the heading; no preloading while arrowing; no `closeOnSelect` in the `ui` API unless the site-only fix proves insufficient | Maintainer |
| 2026-12-22 | M-5: NVDA's focus-mode Escape is expected behaviour; correct the checklist's expectation, no code change and no change to the application role | Maintainer |
| 2026-12-22 | F-1 is documented separately: if it is confirmed to affect only the documentation site's diagram tests, it does not automatically block product acceptance | Maintainer |

## 5. Deviations by step

All deviations of S1-S9 were reported at their step, and the step was approved and committed with them. S11's are reported here for approval.

| Step | Deviation | Status |
| --- | --- | --- |
| S1 | `.tsbuildinfo` is included in the package tarball | Approved; packaging question carried to M5 |
| S2 | State, options, and tests for filters, facets, paging, active index, announcements, ids, and selection moved to S3 | Approved |
| S2 | `activate()` preloads only an idle client; a key without results is `ready` only when the client is ready; requests send the normalized `q` | Approved |
| S2 | Bug found by C-I4 and fixed: a pending index retry counts as waiting | Approved |
| S4 | The React 18.3 lane is a test-only workspace project (`packages/ui/e2e/react-18`): npm aliases next to React 19 fail `strictPeerDependencies` | Approved |
| S4 | `eslint-plugin-react-hooks` (optional in M4-D16) not added: its dependencies (`@babel/core`, `hermes-parser`, `zod-validation-error`); hook rules covered by review and R-10, R-16 | Approved |
| S5 | Harness bundling moved to the Playwright global setup (per-worker bundling caused Firefox timeouts under load) | Approved |
| S6 | Class hooks renamed to the plan's section 7.2 names; `ys-result-active` dropped for `[aria-selected]` | Approved |
| S6 | Every styled root paints its own background (axe found a dark-scheme contrast failure on a light host page) | Approved |
| S8 | `check-deps` rule 2 accepts React in private packages under `examples/` (M4-D17, as planned) | Approved |
| S8 | `ui` e2e: a `searched(query)` helper in 14 tests (a prefix's results could reset the active option); R-9 uses focus because the S6 overlay covers the second box | Approved |
| S9 | `@yoursearch/runtime-browser` joins the example's dependencies (the `ui` peer it creates its client with) | Approved |
| S9 | **`ui` change:** `SearchDialog` returns focus to the opener only when focus is lost or still in the dialog. The dialog's `close` event came after an application had already focused its new heading (review section 8.3). New R-2 test | Approved |
| S9 | **`ui` change:** `base.css` sets the dialog's inline margin itself; CSS resets (Tailwind's) had moved the dialog to the left edge | Approved |
| S9 | Sidebar groups are a heading and a list, not named sections (landmark noise; duplicate ids on the home page) | Approved |
| S9 | Tailwind CSS and Mermaid at build time (section 4), with their dependencies recorded in TD-29 | Approved |
| S9 | `docs/PRODUCT_VISION.md`: a Mermaid syntax error fixed (`-. after v0.1 .->` became `-.->\|"after v0.1"\|`); the diagram failed to render anywhere, GitHub included | Approved |
| S11 | `ui` harness: optional `manifest` and `pageSize` for the inline scenario, used by the diagnostic only | For approval |
| S11 | Manual checklist adds M-10 to M-12 (diagram controls, diagram source, theme choice) beyond the plan's M-1 to M-9 | For approval |
| post-S11 | **`ui` change (F-2):** `base.css` makes the listbox the scroll container instead of the results panel (axe `scrollable-region-focusable`, WCAG 2.1.1). The `ui` harness's dialog scenario takes `pageSize`. Rationale in TD-29 "After S11" | Approved 2026-12-22 |
| post-S11 | **`ui` change (M-3), API:** each result is a row (`li.ys-result`, presentational) holding the option (`.ys-result-option`, the title only) and its details (`.ys-result-details`, `aria-hidden`, the option's `aria-describedby`). `renderResult` returns `{ title, details? }` instead of the option's content; the active row has `data-ys-active` (the theme's selected-state hook, instead of `.ys-result[aria-selected]`). Rationale in TD-29 "After S11, manual findings" | Approved 2026-12-22 |
| post-S11 | **Site change (M-4):** a selection loads the destination's data with the dialog open, then closes the dialog and shows the page in one step; the trigger is inert while the dialog closes; a failed page is shown with its error heading focused; Escape or Close while loading cancels. New `src/page-loading.ts` | Approved 2026-12-22 |
| post-S11 | **`ui` change (F-13):** the results listbox has `tabIndex={-1}`, so a scrolling list is not a Tab stop in Chromium and Firefox. **Site change (M-4 sequencing):** the selection flag clears itself two microtasks after `onSelect`, so it no longer depends on the dialog's close request arriving | Approved 2026-12-22 |
| post-S11 | **`ui` change (F-14):** inline, the results stay open while focus moves between the input, Clear search, and the panel's buttons, and collapse when focus leaves the search; the provider's internal context holds a `searchBox` ref. No public API change; `SearchDialog` unchanged | Approved 2026-12-22 |
| post-S11 | **Site change (F-3):** below 26rem the header shows the logo alone, and the article wraps long words (WCAG 1.4.10 at 320 CSS px). Rationale in TD-29 "After S11" | Approved 2026-12-22 |

## 6. Test coverage

| Suite | Where | Count |
| --- | --- | --- |
| Controller and rendering utilities (Vitest) | `packages/ui/test/` | 163 tests in 9 files, including SSR (S-1, S-2) and built artifacts (B-1 to B-5) |
| Example build (Vitest) | `examples/documentation/test/` | 27 tests in 5 files: DOC-1, DOC-2, DOC-2N, the server and fault switch, the diagram step |
| `ui` in browsers (Playwright) | `packages/ui/e2e/` | 253 runs (251 run, 2 skipped by design: the diagnostic runs in Chromium only): Chromium, Firefox, WebKit, and the React 18.3 lane; includes A-1 to A-6 |
| Example in browsers (Playwright) | `examples/documentation/e2e/` | 384 runs (252 run, 132 skipped by design: DOC-4's per-document checks and the per-page reflow checks run in Chromium only) |

- **Test IDs:** all 83 automated IDs of review section 11 are covered: C (42), R (17), A (6), B (5), S (3), DOC (10). The manual IDs M-1 to M-9 are in the checklist.
- **Beyond the plan:** the R-2 focus test (S9), `e2e/diagrams.spec.ts` (diagram images per scheme, zoom, full screen, strict CSP), the theme-choice test, the fault-switch unit test, the 550-option diagnostic, and the post-S11 regression tests: A-1 "every result loaded" and a scrolling DOC-8 state (F-2), and the reflow checks at 320 CSS px (F-3); for the manual findings: option names and descriptions (M-3, `ui` in four projects and the site) and the focus sequence after a selection (M-4: no stop on the Search button, a failed page, Escape while loading).
- **Mutation checks:** every step was checked by breaking its behaviour on purpose; each mutation was caught (for example S6 9 of 9, S7 9 of 9, S8 11 of 11, S9 9 of 9 plus the focus fix). One S4 mutation was not caught: removing `setClient(null)` from the `useSearchClient` cleanup changes nothing observable.
- **Repository totals at S11:** `pnpm verify` 1,237 passed, 3 expected failures, 2 skipped; `pnpm test:e2e` green (runtime 324, basic 6, ui 216, documentation 204). At S9 it was green twice in a row.
- **Not reproduced by the automated acceptance review (F-1):** on `ab493ef`, `pnpm test:e2e` failed with 5 Firefox timeouts (2 runtime, 3 diagram tests), all passing alone or with one worker.
- **After the post-S11 fixes (2026-12-22):** `pnpm verify` 1,237 passed, 3 expected failures, 2 skipped. `pnpm test:e2e` **fails**: runtime 324 passed, basic 6, ui 222 passed, documentation 237 passed and **3 failed** (the F-1 Firefox diagram timeouts). Every new test passed in every engine.
- **After the M-3 and M-4 fixes (2026-12-22, not committed):** `pnpm verify` 1,237 passed, 3 expected failures, 2 skipped. `pnpm test:e2e` **green** (exit 0): runtime 324 passed, 12 skipped; basic 6; ui 230 passed, 2 skipped; documentation 252 passed, 132 skipped. A separate documentation run the same day had one Firefox `diagrams.spec.ts` timeout (F-1). One green run does not resolve F-1.

## 7. Browser findings and known limitations

| Finding | Handling |
| --- | --- |
| **Corrected 2026-12-22.** Closing a modal dialog with `close()` returns focus to the element that opened it in Chromium 159, Firefox 159, **and** WebKit 27.2 (Playwright builds), also when the page has moved focus off the dialog first; it does not when that element is inert. The S5 finding "Firefox and WebKit do not" no longer holds for these builds | `SearchDialog` still restores focus itself on the `close` event when focus is lost (other engines and versions). The site makes the trigger inert while it closes the dialog after a selection, so focus goes straight to the destination (M-4) |
| WebKit 27.2: right after a modal dialog closes, `focus()` on newly rendered page content fails without an error until the next style update | The site forces a style update before it renders the destination (M-4) |
| React 19.3 does not replay effects for a StrictMode subtree nested under a plain element at mount | The test harness puts StrictMode at the root |
| WebKit does not focus a checkbox or a button on a mouse click (like Safari) | Tests use the keyboard for those |
| Firefox (Playwright 1.65.2's build) crashed its page process under axe and Playwright role queries on React-rendered `section[aria-labelledby]`; a static copy of the same markup does not crash. Not reduced further | The markup changed (section 5); one `allTextContents()` call through role locators of the open dialog still crashed it, so DOC-5 reads those texts through CSS locators |
| Firefox under three engines and four workers stalls on long multi-navigation tests | Tests split per page and per router step |
| **F-1 (open; section 10.1):** with four workers, three Firefox `diagrams.spec.ts` tests time out (heading not found within 10 s, images not loaded, element not stable); the M3 runtime's Firefox cancellation tests timed out once. All pass alone or with one worker | Not resolved. The tests are not skipped, weakened, or retried; resolve or approve as a known limitation before acceptance, and check on CI at S10 |
| Firefox makes a scrolling element a Tab stop of its own (review F-10) | Superseded by F-13 below |
| **F-13 (product defect, resolved 2026-12-22):** since the F-2 fix the listbox is the scroll container. When it scrolled, Chromium 159 and Firefox 159 made it a Tab stop (Clear filters, the listbox, Close); WebKit 27.2 did not. Focus there left the combobox: the arrow keys scrolled the list, no option was active, and Enter selected nothing. axe does not report it (the combobox popup is exempt from `scrollable-region-focusable`) | Fixed: `tabIndex={-1}` on the listbox. Tests (Chromium, Firefox, WebKit): the dialog with a short list, a scrolling list with every result, and a scrolling list with Load more (Tab goes past the list to Load more or Close; the arrows still move the active option from the input), and inline. Without the fix, the two scrolling dialog cases fail in Chromium and Firefox |
| **F-14 (product defect, found and resolved 2026-12-22):** inline (`SearchBox` and `SearchResults` without `SearchDialog`), Tab from the input goes to "Clear search", and that blur collapses the results; "Load more" and "Try again" are then hidden before Tab reaches them. Results beyond the first page, and the retry, are not available by keyboard in the inline variant (WCAG 2.1.1). The dialog variant (the documentation site) is not affected. Present since S5; no test covered it | Fixed: inline, the results stay open while focus stays in the search (the input, Clear search, and the panel's buttons), and collapse when it leaves. The input keeps them open on Tab when Clear search or a panel button follows; Clear search collapses them on a blur that leaves the search; the panel counts the search box as inside (an internal `searchBox` ref in the provider's context, next to `panel`; no public API change). `SearchDialog` is unchanged. Tests (Chromium, Firefox, WebKit): Tab from the input through Clear search to Load more (which then works with Enter) and Shift+Tab back, with the results open and the arrow keys working; Tab past Load more, Tab past Clear search with no panel button, and Shift+Tab from the input each collapse the results; in the error state, Tab reaches Try again, which retries. Each part of the fix, removed alone, fails its test |
| The Vite dev server's Worker path is not checked (risk R4) | The production build is checked (DOC-6); the dev server is not part of M4's evidence |

## 8. Measurements

**Sizes** (M3 settings: esbuild, minified, ES2022, gzip level 9; measurement only, M4-D20):

| Bundle | gzip bytes |
| --- | --- |
| `ui/controller` | 5,235 |
| `ui/react` (with the controller; React external) | 9,573 (9,409 at S11) |
| First load: `ui/react` plus the runtime client's initial load | 15,541 (15,374 at S11) |
| `styles.css` | 4,015 (3,797 at S11) |
| `base.css` | 1,466 (1,258 at S11) |

The CSS grew with the post-S11 F-2 fix (four rules and their comment; the built CSS keeps its comments) and the M-3 selected-state hook. `ui/react` grew 164 bytes: 122 with the M-3 result rows, 8 with the F-13 fix, 34 with the F-14 fix. `ui/controller` is unchanged since S11. No dependency or lockfile change.

The M3 runtime bundles are byte-for-byte unchanged and within their budgets: Worker 21,592 (budget 22,000), client initial 6,356 (6,750), main-thread fallback 20,734 (21,500), consumer initial 6,359 (6,750).

**550-option diagnostic** (`packages/ui/e2e/diagnostics.spec.ts`; Chromium; development machine; non-gating; three runs):

- 560 matching documents with highlights, page size 50, loaded to 550 options (offset 500 plus limit 50); "load more" then disappears.
- Each "load more" re-renders exactly the 50 new option rows; earlier rows stay memoized.
- Click to painted rows, Worker search included: 19 to 77 ms per page, with no growth across the list.
- ArrowDown at 550 options re-renders 1 row (first press) or 2 rows.
- Conclusion: no list virtualization is needed in M4 (review section 12.5).

**The documentation site's build:** 33 pages, 12 diagrams (24 images, cached), about 8 s on the development machine.

## 9. Acceptance evidence (review section 14)

Automated evidence (tests, axe, measurements) and manual screen-reader results are kept apart: an automated pass is not a screen-reader result, and a screen-reader result does not change an automated one. Section 9.1 lists the criteria; section 9.2 the manual results.

### 9.1 Criteria

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Zero axe violations at WCAG 2.2 AA in every A-1 and DOC-8 state, three browsers | **Met** (necessary, not sufficient) | A-1 (both schemes), DOC-8 (light, dark, forced dark), all three engines. The review's F-2 state (a scrolling list with no button) is fixed and now in A-1 and DOC-8 |
| 2 | Keyboard flows in three browsers | **Met** | R-1 to R-6, DOC-3, the F-13 and F-14 Tab tests (dialog and inline). F-13 and F-14 resolved (section 7) |
| 3 | No `dangerouslySetInnerHTML` or HTML parsing | **Met** | ESLint rules for `packages/ui/src` and `examples/documentation/src`; B-2 scan of the built output |
| 4 | Manual validation (NVDA + Firefox, NVDA + Chrome, VoiceOver + Safari) and the announcement delay | **Deferred** (TD-30); not a release prerequisite | Manual only, section 9.2. A (NVDA + Firefox): 9 of 12 passed, M-3, M-4, M-5 partial (fixed and covered by automated tests; NVDA confirmation deferred). B, C, and the delay questions not done; 500 ms stays provisional |
| 5 | Controller framework-free and DOM-free; bindings never call `client.search()` | **Met** | Lint and B-2; code review (no `search(` or `suggest(` call in `src/react`). The optional lint rule for this was not added |
| 6 | Public APIs only in the example; strict CSP with zero violations; Worker path | **Met** | `check-deps` rule 5; DOC-6 (also the diagrams under the strict CSP) |
| 7 | Server rendering and hydration | **Met** | S-1, S-2 (Vitest); S-3 in three browsers |
| 8 | Anchor parity for every indexed document | **Met** | DOC-4 (Chromium, every document); DOC-2 against the CLI |
| 9 | Sizes measured; M3 runtime budgets unchanged | **Met** | Section 8 |
| 10 | React 19 suites and the React 18.3 lane | **Met** | `chromium-react-18` project (`@react-18` tests) |
| 11 | No change to core, runtime, manifest, CLI, or CI workflows | **Met, with a note** | Only comments and test names changed there, in the maintainer-requested typography cleanup (`ad96514`) |
| 12 | Full CI run (TD-27) green on the head commit | **Met** | push run [51127816444](https://github.com/Mahipkaushal/yoursearch/actions/runs/51127816444) (partial tier) and full run [51130736619](https://github.com/Mahipkaushal/yoursearch/actions/runs/51130736619) (attempt 3), both green on `1c6fd61`. Node 20 deprecation warnings on the v4 actions (non-blocking; M5) |
| 13 | Documentation | **Met** | `ui` README, example README, TD-29, ARCHITECTURE section 3.8 "As implemented", this report |

### 9.2 Manual screen-reader results (deferred, TD-30)

Run by the maintainer; recorded in the [checklist](./M4_MANUAL_ACCESSIBILITY_CHECKLIST.md). Only what a person heard counts here. The automated preconditions of every item pass in Chromium, Firefox, and WebKit ([automated review](./M4_AUTOMATED_ACCEPTANCE_REVIEW.md) section 7), and that is reported separately.

| Environment | Date | Result |
| --- | --- | --- |
| A: NVDA + Firefox on Windows (versions and commit not recorded) | 2026-12-22 | **Pass:** M-1, M-2, M-6 to M-12. **Partial:** M-3, M-4, M-5 (below). The delay questions are not answered yet |
| B: NVDA + Chrome on Windows | | Not run |
| C: VoiceOver + Safari on macOS | | Not run (needs a Mac) |

**Partial results in A** (none is counted as passed; the observations stay until the repeated run replaces them):

| Item | Expected | What was heard |
| --- | --- | --- |
| M-3 | The active option's title and its position ("2 of N"); focus stays in the input | The title is announced and focus stays in the input. **The position is not announced**. Cause: the option's name was its whole text (about 200 characters), so the position came after it. Fixed (not committed): the option holds the title alone |
| M-4 | After the selection, the destination heading "3.1 Dependency Graph" is announced | The navigation and the section are correct, but **NVDA keeps reading the previously selected result** instead of the heading. Cause: focus went to the Search button when the dialog closed, and to the heading only after the page rendered (about 0.7 s in Firefox). Fixed (not committed): focus moves once, straight to the heading |
| M-5 | Escape closes the dialog; focus returns to Search, which is announced | Focus returns to Search, but **Escape must be pressed twice** with NVDA running. Expected NVDA behaviour (its automatic focus mode keeps the first Escape); the checklist's expectation is corrected, no code change |

## 10. Open items at acceptance

**Mandatory (product, TD-30): all met.** F-13 and F-14 are resolved; the post-S11 work (M-3, M-4, F-13, F-14) is committed; the branch was pushed once and both CI tiers are green (S10, criterion 12). The browsers job installs Chromium for the site build and the tests (9.0 and 10.1 min); the Firefox tests, the documentation diagrams included (F-1), passed on CI. Left: the merge to `main` by pull request. Carried to M5: the GitHub Actions Node 20 deprecation (the v4 actions run on Node 24 with a warning).

**Deferred (not M4 or release prerequisites, TD-30):**

- **Manual screen-reader validation** (criterion 4): the NVDA confirmation of M-3, M-4, and M-5; M-10 to M-12; NVDA + Chrome; VoiceOver + Safari; the delay questions (500 ms stays provisional). The recorded results stay in the checklist.
- **F-1** while it stays isolated to the documentation site's diagram tests (section 10.1).
- **Documentation-site presentation:** F-4, F-5, F-12.
- **`ui` polish without an automated failure:** F-6, F-8, F-9 (review section 4).

### 10.1 F-1, documented separately (deferred, TD-30)

- **What:** `pnpm test:e2e` is not reliably green on the development machine. With four workers, Firefox `diagrams.spec.ts` tests of the documentation site time out: three per run in the earlier runs, one in a documentation-only run after the M-3 and M-4 changes, and none in the full run that followed (2026-12-22). They pass with one worker.
- **Isolation evidence (2026-12-22):** the only product-suite timeouts were two Firefox tests of the M3 runtime's cancellation suite, once, on `ab493ef`. Since then: the cancellation spec 30 of 30 (`--repeat-each=5`); the runtime suite green in every full `pnpm test:e2e` run (324 passed each time); and the whole runtime suite in Firefox three times over with four workers, 318 passed, 18 skipped, none failed. No `basic` or `ui` test has timed out.
- **Handling:** the failing tests are not skipped, weakened, or retried; the finding and this evidence stay. F-1 is **deferred** under TD-30 as a documentation-site test reliability issue. It is reopened as a product issue if a runtime, `basic`, or `ui` test times out again, locally or on CI (S10).

### 10.2 Review of the M-3 API change and the M-4 focus handoff (2026-12-22)

- **M-3, result rows (`ui`):** correct and contained.
  - The option's name is its visible text, and the details are its description: checked in Playwright's accessible-name computation (all engines) and in Chromium's own accessibility tree (name "WORKER_FAILED", description "Error code @yoursearch/runtime-browser The Worker crashed...").
  - Ids, `aria-selected`, `aria-posinset`, `aria-setsize`, and `aria-activedescendant` are unchanged; the controller is unchanged; server rendering produces the same markup as the client.
  - **Breaking API change:** `renderResult` returns `{ title, details? }`, and the selected-state hook moved to `.ys-result[data-ys-active]`. Acceptable before the first release (0.0.0); TypeScript catches an old renderer, but a JavaScript renderer returning a node shows empty options. Recorded in the `ui` README; integrators must follow it.
  - **Minor:** `details` of `''` or `0` renders an empty details element and an empty description. Harmless; a later clean-up can treat empty values as absent.
  - **Trade-off:** in NVDA's browse mode the details are not read as list text, only as the description.
- **M-4, focus after a selection (site only):** correct; maintainable as an example, with two couplings.
  - It depends on `SearchDialog` asking to close in the same synchronous call as `onSelect` (the microtask decides after both); the DOC-3 tests fail if that changes. **Revised 2026-12-22:** the contract is documented (in `src/search.tsx` and TD-29: the close request comes in the same synchronous call as `onSelect`, today just before it). The `selecting` flag now clears itself two microtasks after `onSelect`, still within the task, so it cannot stay set after a close request that never came, an Escape, a cancellation, or a failed navigation. The reverse call order is unreachable with the `ui` package and is reasoned about, not tested. A `setTimeout` reset was tried and rejected: Chromium runs input events before timers, and the Escape-while-loading test failed.
  - It makes `.ys-dialog-trigger` (a documented class hook) inert to stop the browser's focus return, and forces a style update for WebKit. Both are commented and covered by tests in three engines.
  - A prepared page whose navigation is cancelled at the last moment can stay in the cache and be used once on a later visit. Harmless (same build).
  - **Product consequence, not a defect:** every single-page application that navigates from `SearchDialog` meets the same intermediate focus on the trigger. The `ui` package has no supported focus handoff; per the maintainer, no `closeOnSelect` is added while the site-only fix suffices. The pattern belongs in the integration documentation (M5), and an integrator such as the portfolio site needs it.

## 11. Deferred to M5 or later

- Deployment of the example, host guides, cache headers, and the base path (M4-D21).
- Reference performance profiles, debounce tuning against the keystroke targets, and budget calibration (including any UI budget).
- iOS and Safari-on-iOS validation.
- The `.tsbuildinfo` packaging question, the GitHub Actions Node 20 deprecation, and the M3 CSP control-port test maintenance.
- The Vite dev-server Worker path (R4).
