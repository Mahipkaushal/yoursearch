# M4 Implementation Report: Search UI and `examples/documentation`

> Status: **implemented, acceptance pending.** Steps S0-S9 and S11 are committed on branch `milestone/m4-ui` (`4c1dde0` to `ab493ef`), with the post-S11 fixes F-2 and F-3 from the [automated acceptance review](./M4_AUTOMATED_ACCEPTANCE_REVIEW.md) (step history in section 3, deviations in section 5). Before acceptance: **F-1** (Firefox browser tests time out under parallel load; an open blocker), the rest of the manual screen-reader validation with the announcement-delay decision (criterion 4; M-1 passed in NVDA + Firefox), and the CI runs after the single push of the branch (S10, criterion 12).
> Plan: [M4 planning review](./M4_PLANNING_REVIEW.md) (revision 2); decisions: [TECHNICAL_DECISIONS TD-29](../TECHNICAL_DECISIONS.md#td-29-m4-search-ui-decisions-approved-in-planning-2026-12-12); manual checklist: [M4 manual accessibility checklist](./M4_MANUAL_ACCESSIBILITY_CHECKLIST.md).

This report separates what was **planned**, what was **implemented**, the **deviations** and their approval, the **browser findings**, the **acceptance evidence**, and what is **open** or **deferred**.

## 1. Summary

| Item | Planned | Implemented |
| --- | --- | --- |
| `@yoursearch/ui/controller` | Framework-free, DOM-free controller over `SearchClient`: debounce, request records, keyboard model, filters, paging, announcements, ARIA getters (review section 5) | All of it |
| `@yoursearch/ui/react` | Provider, hooks, `SearchBox`, `SearchResults`, `SearchFilters`, `SearchDialog`, `Highlight`; React `^18.3 \|\| ^19` (review section 6) | All of it, with a React 18.3 lane |
| Styles | `base.css` and `styles.css` in `@layer yoursearch.base` and `yoursearch.theme`, `--ys-*` tokens (review section 7) | All of it |
| `examples/documentation` | React and Vite site built from the repository's documents, CLI index, mdast renderer, router, static output, search dialog, custom theme, fault switch (review section 9) | All of it, plus Tailwind CSS styling and Mermaid diagrams rendered at build time (maintainer requests, section 4) |
| Tests | 83 automated test IDs (C, R, A, B, S, DOC) and the manual checklist M-1 to M-9 (review section 11) | All 83 automated IDs covered, plus the post-S11 regression tests; manual checklist: M-1 passed in NVDA + Firefox, everything else not run yet |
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
- `SearchBox`, `SearchResults` (`renderResult`), `SearchFilters` (`fields`), `SearchDialog` (`open`, `defaultOpen`, `onOpenChange`, `shortcut`, `filters`, `children`), and `Highlight`.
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
| (post-S11) | (the fix commit) | F-2 and F-3 fixed from the automated acceptance review; the review report; M-1 recorded |
| S10 | after the push | CI confirmation (moved after S11, see section 4) |

## 4. Decisions and clarifications during implementation

| Date | Decision | By |
| --- | --- | --- |
| 2026-12-12 | Push `milestone/m4-ui` only once, when all of M4 is complete; S10 (CI) therefore follows S11 | Maintainer |
| 2026-12-14 | UI sizes are measured only for M4. The S7 budget proposal (5,600 / 10,000 / 16,500 / 4,000 / 1,300 gzip bytes) was declined | Maintainer |
| 2026-12-15 | No typographic characters (em and en dashes, arrows, ellipsis characters, section signs, middle dots, curly quotes) in project text; plain ASCII. Applied repository-wide in `ad96514`, keeping behaviour-relevant characters (the snippet ellipsis, the analyzer's apostrophe joiner, test data, byte-exact fixtures) | Maintainer |
| 2026-12-15 | Style the documentation example with a CSS framework: Tailwind CSS 4 and its typography plugin were chosen; a component library (shadcn/ui, Radix) was not, because it would duplicate the `ui` components the example exists to show | Maintainer request; choice reported |
| 2026-12-15 | Render the documents' Mermaid diagrams instead of showing their code: real Mermaid at build time (chosen over an in-house layout renderer), shown as images, with zoom and a full-screen view. This changes review section 9.5, which kept diagrams as code | Maintainer |
| 2026-12-22 | Fix F-2 and F-3 of the automated acceptance review as post-S11 fixes; keep F-1 open as an acceptance blocker, with the failing Firefox tests unchanged | Maintainer |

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
| post-S11 | **Site change (F-3):** below 26rem the header shows the logo alone, and the article wraps long words (WCAG 1.4.10 at 320 CSS px). Rationale in TD-29 "After S11" | Approved 2026-12-22 |

## 6. Test coverage

| Suite | Where | Count |
| --- | --- | --- |
| Controller and rendering utilities (Vitest) | `packages/ui/test/` | 163 tests in 9 files, including SSR (S-1, S-2) and built artifacts (B-1 to B-5) |
| Example build (Vitest) | `examples/documentation/test/` | 27 tests in 5 files: DOC-1, DOC-2, DOC-2N, the server and fault switch, the diagram step |
| `ui` in browsers (Playwright) | `packages/ui/e2e/` | 224 runs (222 run, 2 skipped by design: the diagnostic runs in Chromium only): Chromium, Firefox, WebKit, and the React 18.3 lane; includes A-1 to A-6 |
| Example in browsers (Playwright) | `examples/documentation/e2e/` | 372 runs (240 run, 132 skipped by design: DOC-4's per-document checks and the per-page reflow checks run in Chromium only) |

- **Test IDs:** all 83 automated IDs of review section 11 are covered: C (42), R (17), A (6), B (5), S (3), DOC (10). The manual IDs M-1 to M-9 are in the checklist.
- **Beyond the plan:** the R-2 focus test (S9), `e2e/diagrams.spec.ts` (diagram images per scheme, zoom, full screen, strict CSP), the theme-choice test, the fault-switch unit test, the 550-option diagnostic, and the post-S11 regression tests: A-1 "every result loaded" and a scrolling DOC-8 state (F-2), and the reflow checks at 320 CSS px (F-3).
- **Mutation checks:** every step was checked by breaking its behaviour on purpose; each mutation was caught (for example S6 9 of 9, S7 9 of 9, S8 11 of 11, S9 9 of 9 plus the focus fix). One S4 mutation was not caught: removing `setClient(null)` from the `useSearchClient` cleanup changes nothing observable.
- **Repository totals at S11:** `pnpm verify` 1,237 passed, 3 expected failures, 2 skipped; `pnpm test:e2e` green (runtime 324, basic 6, ui 216, documentation 204). At S9 it was green twice in a row.
- **Not reproduced by the automated acceptance review (F-1):** on `ab493ef`, `pnpm test:e2e` failed with 5 Firefox timeouts (2 runtime, 3 diagram tests), all passing alone or with one worker.
- **After the post-S11 fixes (2026-12-22):** `pnpm verify` 1,237 passed, 3 expected failures, 2 skipped. `pnpm test:e2e` **fails**: runtime 324 passed, basic 6, ui 222 passed, documentation 237 passed and **3 failed** (the F-1 Firefox diagram timeouts). Every new test passed in every engine.

## 7. Browser findings and known limitations

| Finding | Handling |
| --- | --- |
| Chromium restores focus natively when a modal dialog closes; Firefox and WebKit do not | `SearchDialog` restores focus itself |
| React 19.3 does not replay effects for a StrictMode subtree nested under a plain element at mount | The test harness puts StrictMode at the root |
| WebKit does not focus a checkbox or a button on a mouse click (like Safari) | Tests use the keyboard for those |
| Firefox (Playwright 1.65.2's build) crashed its page process under axe and Playwright role queries on React-rendered `section[aria-labelledby]`; a static copy of the same markup does not crash. Not reduced further | The markup changed (section 5); one `allTextContents()` call through role locators of the open dialog still crashed it, so DOC-5 reads those texts through CSS locators |
| Firefox under three engines and four workers stalls on long multi-navigation tests | Tests split per page and per router step |
| **F-1 (open blocker):** with four workers, three Firefox `diagrams.spec.ts` tests time out (heading not found within 10 s, images not loaded, element not stable); the M3 runtime's Firefox cancellation tests timed out once. All pass alone or with one worker | Not resolved. The tests are not skipped, weakened, or retried; resolve or approve as a known limitation before acceptance, and check on CI at S10 |
| Firefox makes a scrolling element a Tab stop of its own (review F-10) | Since the F-2 fix the scrolling element is the listbox, not the panel; Firefox's Tab order was not checked again. What is spoken is for the manual run to judge |
| The Vite dev server's Worker path is not checked (risk R4) | The production build is checked (DOC-6); the dev server is not part of M4's evidence |

## 8. Measurements

**Sizes** (M3 settings: esbuild, minified, ES2022, gzip level 9; measurement only, M4-D20):

| Bundle | gzip bytes |
| --- | --- |
| `ui/controller` | 5,235 |
| `ui/react` (with the controller; React external) | 9,409 |
| First load: `ui/react` plus the runtime client's initial load | 15,374 |
| `styles.css` | 3,995 (3,797 at S11) |
| `base.css` | 1,466 (1,258 at S11) |

The CSS grew with the post-S11 F-2 fix: four rules and their comment (the built CSS keeps its comments). The JavaScript sizes are unchanged since S11.

The M3 runtime bundles are byte-for-byte unchanged and within their budgets: Worker 21,592 (budget 22,000), client initial 6,356 (6,750), main-thread fallback 20,734 (21,500), consumer initial 6,359 (6,750).

**550-option diagnostic** (`packages/ui/e2e/diagnostics.spec.ts`; Chromium; development machine; non-gating; three runs):

- 560 matching documents with highlights, page size 50, loaded to 550 options (offset 500 plus limit 50); "load more" then disappears.
- Each "load more" re-renders exactly the 50 new option rows; earlier rows stay memoized.
- Click to painted rows, Worker search included: 19 to 77 ms per page, with no growth across the list.
- ArrowDown at 550 options re-renders 1 row (first press) or 2 rows.
- Conclusion: no list virtualization is needed in M4 (review section 12.5).

**The documentation site's build:** 33 pages, 12 diagrams (24 images, cached), about 8 s on the development machine.

## 9. Acceptance evidence (review section 14)

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Zero axe violations at WCAG 2.2 AA in every A-1 and DOC-8 state, three browsers | **Met** (necessary, not sufficient) | A-1 (both schemes), DOC-8 (light, dark, forced dark), all three engines. The review's F-2 state (a scrolling list with no button) is fixed and now in A-1 and DOC-8 |
| 2 | Keyboard flows in three browsers | **Met** | R-1 to R-6, DOC-3 |
| 3 | No `dangerouslySetInnerHTML` or HTML parsing | **Met** | ESLint rules for `packages/ui/src` and `examples/documentation/src`; B-2 scan of the built output |
| 4 | Manual validation (NVDA + Firefox, NVDA + Chrome, VoiceOver + Safari) and the announcement delay | **Open** | [Checklist](./M4_MANUAL_ACCESSIBILITY_CHECKLIST.md): M-1 passed in A (NVDA + Firefox on Windows; maintainer, 2026-12-22). M-2 to M-12 in A, all of B and C, and the delay questions not run |
| 5 | Controller framework-free and DOM-free; bindings never call `client.search()` | **Met** | Lint and B-2; code review (no `search(` or `suggest(` call in `src/react`). The optional lint rule for this was not added |
| 6 | Public APIs only in the example; strict CSP with zero violations; Worker path | **Met** | `check-deps` rule 5; DOC-6 (also the diagrams under the strict CSP) |
| 7 | Server rendering and hydration | **Met** | S-1, S-2 (Vitest); S-3 in three browsers |
| 8 | Anchor parity for every indexed document | **Met** | DOC-4 (Chromium, every document); DOC-2 against the CLI |
| 9 | Sizes measured; M3 runtime budgets unchanged | **Met** | Section 8 |
| 10 | React 19 suites and the React 18.3 lane | **Met** | `chromium-react-18` project (`@react-18` tests) |
| 11 | No change to core, runtime, manifest, CLI, or CI workflows | **Met, with a note** | Only comments and test names changed there, in the maintainer-requested typography cleanup (`ad96514`) |
| 12 | Full CI run (TD-27) green on the head commit | **Open** | After the single push (S10) |
| 13 | Documentation | **Met** | `ui` README, example README, TD-29, ARCHITECTURE section 3.8 "As implemented", this report |

## 10. Open items before acceptance

1. **F-1, Firefox browser tests under parallel load** (automated acceptance review): `pnpm test:e2e` is not green on the development machine (three Firefox diagram tests time out with four workers). Resolve it, or approve it as a known limitation, before acceptance; the failing tests stay as they are.
2. **Manual screen-reader validation** (criterion 4): M-1 passed in A. Run the rest of the checklist in A, and all of it in B and C (C needs a Mac); fix each finding or approve it as a known limitation.
3. **Announcement delay:** keep 500 ms or change it, from the checklist; record the value in TD-29 and here.
4. **Review findings F-4 to F-12:** fix each, accept it as a known limitation, or confirm it in the manual run (none blocks acceptance on its own).
5. **Push and CI** (S10, criterion 12): push `milestone/m4-ui`, run the partial and full CI tiers, and record the browsers job's duration. The site build now needs Chromium in CI; the browsers job installs it for the tests, which S10 confirms.

## 11. Deferred to M5 or later

- Deployment of the example, host guides, cache headers, and the base path (M4-D21).
- Reference performance profiles, debounce tuning against the keystroke targets, and budget calibration (including any UI budget).
- iOS and Safari-on-iOS validation.
- The `.tsbuildinfo` packaging question, the GitHub Actions Node 20 deprecation, and the M3 CSP control-port test maintenance.
- The Vite dev-server Worker path (R4).
