# M4 Automated Accessibility and Browser Acceptance Review

> Status: **review complete. F-2 and F-3 are resolved as post-S11 fixes (2026-12-22, section 9). F-1 is an open acceptance blocker; F-4 to F-12 are open.** Manual results (maintainer, NVDA + Firefox only): M-1, M-2, M-6 to M-12 passed; M-3, M-4, M-5 partial, under investigation ([checklist](./M4_MANUAL_ACCESSIBILITY_CHECKLIST.md) section 5). Read-only review of commit `ab493ef` on `milestone/m4-ui` (2026-12-18): the review itself changed no application code, test, configuration, or dependency. The fixes of section 9 were made afterwards, at the maintainer's request, and committed with this report on `milestone/m4-ui`, not pushed. *Update 2026-12-24:* TD-30 (2026-12-22) deferred F-1 (isolated to the documentation site's diagram tests), F-4, F-5, and F-12 (site presentation), and F-6, F-8, and F-9 (`ui` polish). The M-3 fix changed what F-7 describes (the option is now named by its title), and F-10 was superseded by F-13 (implementation report section 7). M4 was accepted on 2026-12-23 and merged to `main` by PR #6. The sections below are kept as recorded.
>
> This review is **automated evidence only**. No screen reader was operated, and nothing here shows that announcements work for a screen-reader user. The [manual checklist](./M4_MANUAL_ACCESSIBILITY_CHECKLIST.md) is still required (criterion 4 of the [implementation report](./M4_IMPLEMENTATION_REPORT.md#9-acceptance-evidence-review-section-14)).

## Summary

- **Repository checks pass:** `pnpm verify` and `pnpm bundle-size`; the M3 runtime budgets are unchanged.
- **`pnpm test:e2e` did not pass on this machine.** Five Firefox tests timed out:
  - 2 in the M3 runtime suite;
  - 3 diagram tests in the documentation suite.

  All five pass when run alone or with one worker, so they are load-sensitive, not functional failures. But the suite is not reliably green here, unlike what the implementation report states for S9 and S11 (finding F-1).
- **One new axe violation at WCAG level** in all three engines and both schemes: `scrollable-region-focusable` (serious) on the results panel (F-2). It needs a state that DOC-8 and A-1 do not cover: a filtered result list that scrolls with no "Load more" button.
- **WCAG 1.4.10 (reflow):** the documentation site scrolls horizontally at 320 CSS px; the search dialog does not (F-3).
- **The ARIA wiring matches in Chromium, Firefox, and WebKit:**
  - dialog, combobox, listbox, active descendant, filters, live region;
  - focus restoration;
  - loading, empty, error, and retry states;
  - Worker and fallback.
- **Recommendation: do not accept M4 yet** (section 7).

## 1. Commands executed and results

All from the repository root on `ab493ef` with a clean working tree. Logs and probe output are in the reviewer's scratch folder, not in the repository.

| # | Command | Result | Time |
| --- | --- | --- | --- |
| 1 | `pnpm verify` (format, lint, typecheck, check-deps, Vitest) | **Pass** (exit 0): 59 files, 1,237 passed, 3 expected failures, 2 skipped. Prettier clean, ESLint clean, 12 workspace typechecks clean, dependency-boundary check passed (11 packages) | 3 min 16 s |
| 2 | `pnpm bundle-size` (build with `--check`) | **Pass** (exit 0). Worker 21,592 of 22,000; client initial 6,356 of 6,750; fallback 20,734 of 21,500; consumer initial 6,359 of 6,750 (gzip bytes). UI measured only (TD-29 M4-D20): controller 5,235; react 9,409; first load 15,374; `styles.css` 3,797; `base.css` 1,258 | about 1 min |
| 3 | `pnpm test:e2e` | **Fail** (exit 1). The first config (`packages/runtime-browser`) ended 322 passed, **2 failed**, 12 skipped. The script chains the configs with `&&`, so the other three did not run; they were run one by one below | 5 min 46 s |
| 3a | `playwright test -c examples/basic/playwright.config.ts` | **Pass:** 6 passed | 40 s |
| 3b | `playwright test -c packages/ui/playwright.config.ts` | **Pass:** 216 passed, 2 skipped (by design: diagnostic in Chromium only). Includes the **React 18.3 lane** (`chromium-react-18`): 20 of 20 passed. Chromium 66, Firefox 65 + 1 skipped, WebKit 65 + 1 skipped | 4 min 37 s |
| 3c | `playwright test -c examples/documentation/playwright.config.ts` | **Fail:** 201 passed, **3 failed** (Firefox, `diagrams.spec.ts`), 66 skipped (by design: DOC-4 per document in Chromium only). Includes the production site build (global setup: CLI index, Mermaid diagrams drawn in Chromium, Vite build; 24 diagram files) | 4 min 49 s |
| 4 | Rerun: runtime `cancellation.spec.ts`, Firefox, `--repeat-each=5` | **Pass:** 30 of 30 | 2 min 30 s |
| 5 | Rerun: documentation `diagrams.spec.ts`, Firefox, `--repeat-each=3` (4 workers) | **Fail:** 7 passed, 8 failed | 2 min 54 s |
| 6 | Same as 5 with `--workers=1` | **Pass:** 15 of 15, 1.5 to 6.6 s per test | 1 min |
| 7 | Review probe (Playwright 1.65.2 + `@axe-core/playwright` 4.14.1, scratch script) against the built site in three engines | 14 groups per engine. No crash, no page error, no unexpected console error (WebKit logs the 404s the fault switch causes on purpose) | about 2 min per engine |

**Existing axe suites:** A-1 (`packages/ui`, both schemes, three engines) and DOC-8 (documentation, light and dark, three engines) passed in runs 3b and 3c.

## 2. Browsers and operating system

| Item | Version |
| --- | --- |
| Operating system | Windows 11 Home Single Language 10.0.26300 (build 26300) |
| Hardware | Intel Core i7-10510U (4 cores, 8 threads), about 3.5 GB RAM free during the runs; the maintainer's Chrome was open (19 processes, about 1.4 GB) |
| Node and pnpm | Node 24.23.0, pnpm 11.29.0 |
| Playwright Chromium | 159.0.8154.6 (`chromium-1255`) |
| Playwright Firefox | 159.0 (`firefox-1572`, Playwright's patched build) |
| Playwright WebKit | 27.2 (`webkit-2388`, Windows build; **not Safari**) |
| Installed, not driven by any test | Google Chrome 158.0.8127.110, Mozilla Firefox 162.0.1, Microsoft Edge 158.0.4370.61, NVDA 2026.3.2, Windows Narrator |
| Not available | macOS, Safari, VoiceOver, iOS |

Every browser result below comes from Playwright's engine builds, which differ from the browsers people use. In particular, WebKit on Windows is not Safari on macOS.

## 3. Automated accessibility results

### 3.1 What the probe checked

Each check ran in Chromium, Firefox, and WebKit against the production build served by `scripts/serve.ts`, at a 1280 by 800 viewport unless stated. "Same" means the result was identical in all three engines.

| Area | Result | Engines |
| --- | --- | --- |
| Dialog semantics | Native `<dialog>` opened with `showModal()`: `open`, `:modal` true, `aria-labelledby` resolves to the "Search" heading. Chromium's accessibility tree: role `dialog`, name "Search", modal true | Same |
| Trigger | `<button aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">`. **Accessible name "Search Ctrl K"**: the `<kbd>` is part of the name (F-6) | Same |
| Input label and combobox | `type="search"`, `role="combobox"`, `<label>` "Search", `aria-autocomplete="list"`, `autocomplete="off"`, `aria-controls` names the listbox, `aria-expanded` false then true. Chromium: role `combobox`, name "Search", `hasPopup` listbox | Same |
| Listbox and options | Listbox "Search results" with `aria-busy`. Options have unique ids, `aria-selected`, `aria-posinset`, and `aria-setsize` (12 of 12 for "worker" while 10 are loaded). No focusable or interactive descendant in any option. Highlights are `<mark>`. **Option name = all of its text** (title, badges, heading, snippet) (F-7) | Same |
| Active descendant | ArrowDown, ArrowDown, ArrowUp move `aria-activedescendant` to positions 1, 2, 1; exactly one option `aria-selected="true"`; focus stays in the input. ArrowUp on the first option wraps to the last. Home and End do not move the active option (caret keys of an editable combobox) | Same |
| Live region | `role="status"` (Chromium: live polite, atomic). Typing "worker" at 60 ms per key: **one** announcement, "12 results for "worker"", 614 to 665 ms after the last key. Filter toggle: one, "6 results for "worker"", 521 to 549 ms. "zzzz": one, "No results for "zzzz"", 841 to 916 ms | Same |
| Loading | With the index delayed 2.5 s per request: "Loading search" 20 to 38 ms after the first key, listbox `aria-busy="true"`, footer `data-search-status="loading"`; results announced once when ready; `aria-busy` back to false | Same |
| Error and retry | Fault switch `?fault=index-404`: "Loading search", then "Search is not available right now." 43 to 98 ms after the first key, **while the user is still typing** (F-9). "Try again" is a native button, reached with 2 Tab presses. Enter: "Loading search", then the results (670 to 739 ms); the button is gone and focus is back in the input | Same |
| Empty | Open with no query: empty listbox exposed. "zzzz": `.ys-empty` text and the status agree; `aria-expanded` stays true with 0 options | Same |
| Filters | Two `<fieldset>`s with `<legend>` "Type" and "Package"; each checkbox labelled with value and count ("Design document (6)"). Space toggles, focus stays on the checkbox, results update without debounce. "Clear filters" uses `aria-disabled` (stays focusable) | Same |
| Escape | Escape in the input (with text) closes the dialog and does not clear the field natively; focus returns to the trigger. Reopening with Ctrl+K keeps the query | Same |
| Focus restoration | Trigger: back to the trigger. Close button: back to the trigger. Ctrl+K from the page body, then Escape: to the trigger. Selection (M-4 path, "dependency graph"): same-document navigation to `/docs/architecture#31-dependency-graph`, dialog closed, focus on `h3` "3.1 Dependency Graph" with a visible indicator | Same |
| Tab order in the dialog | Clear search, the filter checkboxes, Clear filters, Load more, Close, then out to the browser (top layer), then back to the input. **Firefox adds a stop on the scrollable results panel** (F-10) | Differs |
| Keyboard-only page | Chromium and Firefox: Skip to content, site title, Search, Theme, sidebar links, all with `:focus-visible` and a 2 px outline. **WebKit's default Tab skips links** (Safari behaviour), so the skip link and the sidebar are not reached without Option+Tab (F-11) | Differs |
| Reduced motion | `reduce`: every transition and animation in the dialog is 0 s (the trigger's 0.12 s goes to 0 s). The site's sidebar links keep a 0.15 s color transition (color only, no movement) | Same |
| Forced colors (emulated) | Chromium and Firefox: `forced-colors: active` matches; the active option uses Highlight and HighlightText, highlights use system Mark colors, the input focus outline and the checked checkbox stay visible (screenshots checked). WebKit: the media query matches but nothing is forced (not supported; Safari has no forced-colors mode). **Emulation is not Windows High Contrast** | Differs as expected |
| Light and dark | Dialog and active option colors switch with the scheme; the Theme select (label "Theme", options System, Light, Dark) sets `data-ys-theme` | Same |
| Worker and fallback | Normal: one Worker (`/assets/worker-*.js`), footer `data-search-execution="worker"`. With `window.Worker` replaced by a constructor that throws: 10 results, execution `main-thread`, no page error. Same under the strict CSP | Same |
| Diagrams (M-10, M-11 preconditions) | Toolbar `role="group"` "Flowchart view"; buttons Zoom out, Zoom in, Fit to width, Full screen; zoom level in `aria-live="polite"` ("125%" after Zoom in). Full screen: modal, named "Flowchart", focus on Zoom out; Escape returns focus to Full screen. `<details>` opens with Enter | Same |
| Reflow at 320 px | Search dialog: no horizontal overflow. **Site pages: 21 to 119 px of horizontal overflow** (F-3) | Same, 21 to 29 px base |
| Page load (informative) | Time to the first heading of `/docs/architecture`, 3 loads: Chromium 253 to 390 ms, Firefox 531 to 750 ms, WebKit 420 to 514 ms; about 2,800 elements | Differs |

### 3.2 axe-core results

The probe ran axe with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa`, and separately with `best-practice`. The repository suites also include `wcag22a`. 13 states per engine and scheme, 78 runs in total.

| State | WCAG violations | best-practice | incomplete (needs review) |
| --- | --- | --- | --- |
| Home | 0 | 0 | 0 |
| `/docs/architecture` (diagrams, tables) | 0 | `landmark-unique` (moderate, 3 groups), `empty-table-header` (minor, 1) | 0 |
| Diagram full screen | 0 | 0 | 0 |
| `/reference/errors/core-query-invalid` | 0 | 0 | `color-contrast` (2: sidebar heading and link under the sticky header) |
| Dialog open, empty | 0 | 0 | `aria-required-children` (empty listbox), `label-content-name-mismatch` (close button: visible multiplication sign, named "Close") |
| Dialog: results, active option, **filter "Design document" checked** | **1: `scrollable-region-focusable`, serious, `.ys-results-panel`** | 0 | `label-content-name-mismatch` (clear button: visible multiplication sign, named "Clear search"; close button) |
| Dialog: no results | 0 | 0 | `aria-required-children`, `label-content-name-mismatch` |
| Dialog: error with retry | 0 | 0 | `aria-required-children`, `label-content-name-mismatch` |
| Dialog: loading (index delayed) | 0 | 0 | `label-content-name-mismatch` |

Identical in Chromium, Firefox, and WebKit, in light and dark. The Firefox page crash under axe recorded in the implementation report (section 7) did not occur in this probe.

**Why the existing suites miss F-2:** DOC-8's filtered state checks "Error code" (2 results; the panel does not scroll), and the unfiltered states have a "Load more" button, which is focusable content inside the scroll container. Measured in Chromium:

| State | Panel scrolls | Focusable content | axe |
| --- | --- | --- | --- |
| "worker", no filter | yes (928 of 404 px) | Load more | pass |
| "worker" + Design document | yes (559 of 465 px) | none | **violation** |
| "dependency graph" | no | none | pass |
| "zzzz" | no | none | pass |

## 4. Failures and reproducible steps

### F-1: Browser suites time out in Firefox under parallel load (test reliability; severity: blocks a green `pnpm test:e2e`)

- **What:**
  - Runtime suite (M3, not changed in M4 except comments): `cancellation.spec.ts` T-L5 and T-L1, worker mode, Firefox, timed out at 32.8 s and 35.0 s. In the same run, Firefox took 14 to 25 s for the sibling tests, against 1 to 7 s in Chromium and WebKit.
  - Documentation suite (M4 S9): `diagrams.spec.ts`, Firefox, timed out in 3 of 5 tests. The page's `main h1` was not found within 10 s, images did not finish loading, or an element was not stable.
- **Reproduce:**
  - `pnpm test:e2e`, then `pnpm exec playwright test -c examples/documentation/playwright.config.ts` (4 workers) on the machine of section 2;
  - narrower: `pnpm exec playwright test -c examples/documentation/playwright.config.ts --project=firefox diagrams.spec.ts --repeat-each=3` (8 of 15 failed).
- **Not reproduced:**
  - `--workers=1` (15 of 15 passed);
  - the runtime spec alone with `--repeat-each=5` (30 of 30 passed);
  - single page loads in the probe (Firefox renders `/docs/architecture` in 0.5 to 0.75 s).
- **Assessment:**
  - resource contention between parallel Playwright Firefox instances, not a defect in the site or the runtime;
  - the repository's own policy is "a flaky browser test is a finding, not something to absorb" (the Playwright configs), and the implementation report records `pnpm test:e2e` as green at S9 and S11;
  - a risk for S10 on CI runners (4 vCPUs).

### F-2: axe `scrollable-region-focusable` on the results panel (WCAG 2.1.1, serious)

- **Reproduce:**
  1. Serve the built site.
  2. Press Ctrl+K and type `worker`.
  3. Check "Design document (6)".
  4. Run axe (WCAG tags).
- **Seen:** `.ys-results-panel` scrolls (559 of 465 px at 1280 by 800) and contains no focusable element. All engines, both schemes.
- **Assessment:**
  - With the combobox pattern, every option can be reached from the input by the arrow keys, and the active option is scrolled into view, so the content is operable by keyboard.
  - axe cannot know that, and reports it at WCAG level. It may be a false positive in context, but that is a decision for the maintainer: fix it (for example a focusable panel, which adds a Tab stop) or record it as a justified exception.
  - Criterion 1 ("zero axe violations in every A-1 and DOC-8 state") is met as written, but its states do not cover this case.

### F-3: Horizontal scrolling at 320 CSS px on the documentation site (WCAG 1.4.10)

- **Reproduce:** set the viewport to 320 by 640, open any page, and compare `document.documentElement.scrollWidth` with `clientWidth`.
- **Seen:**
  - **Header, every page:** the theme select ends at 341 to 349 px (overflow 21 to 29 px depending on the engine).
  - **Long inline code paths** that do not wrap add more: `/docs/technical-decisions` 119 px (`docs/reviews/M4_MANUAL_ACCESSIBILITY_CHECKLIST.md`); `/guides/configuration` 73 px and `/reference/errors/core-query-invalid` 53 px (the source-file line).
- **Not affected:** the search dialog has no overflow, which confirms R-14.
- **Scope:** the example site, not `@yoursearch/ui`.

### Other findings (no automated failure; risk or polish)

| # | Finding | Where |
| --- | --- | --- |
| F-4 | `landmark-unique`: about 33 `role="region"` elements on `/docs/architecture`, most named "Table", "Flowchart", "State diagram", or "Sequence diagram" (some sit in closed full-screen dialogs). Screen-reader landmark lists will show many identical entries | Site |
| F-5 | `empty-table-header`: a table on `/docs/architecture` has an empty first header cell | Site content |
| F-6 | The trigger's accessible name is "Search Ctrl K" (the shortcut `<kbd>` is inside the button) and `aria-keyshortcuts` repeats it. M-1 expects "Search"; the spoken result is for the manual run to judge | `ui` |
| F-7 | An option's accessible name is its whole text: title, type badge, package badge, heading, and snippet (up to about 200 characters). M-3 expects the title and the position; the length of what is spoken is not checked by automation | `ui` and site `renderResult` |
| F-8 | An empty listbox is exposed while empty, no-results, or error is shown (axe `aria-required-children` incomplete) | `ui` |
| F-9 | The index error is announced 43 to 98 ms after the first keystroke, while typing continues; with typing echo, a screen reader may cut it off (M-7) | `ui` |
| F-10 | Firefox makes the scrollable results panel a Tab stop of its own (no accessible name of its own, so a reader may speak the whole panel) | Firefox behaviour |
| F-11 | WebKit's default Tab order skips links, so the skip link and the sidebar need Option+Tab; the checklist's Safari setting covers it for C | WebKit/Safari behaviour |
| F-12 | `color-contrast` incomplete on `/reference/errors/core-query-invalid` for 2 sidebar items under the sticky header: contrast not computed | Site |

## 5. Tests that could not be executed

| Test | Why |
| --- | --- |
| Any screen-reader test (M-1 to M-8, M-10 to M-12) | Needs a person listening to real speech output and judging timing and wording. NVDA 2026.3.2 is installed here, but this review did not run it: an automated agent cannot judge speech, and the task forbids claiming screen-reader results from automation |
| VoiceOver + Safari (environment C) | No macOS hardware or Safari in this environment. Playwright WebKit on Windows is not a substitute |
| Windows High Contrast (M-9) | Needs the operating system's contrast themes; only Playwright's `forced-colors` emulation was run (Chromium, Firefox) |
| Real Chrome 158, Firefox 162, Edge 158 | The suites drive Playwright's engine builds only |
| Full CI tiers (criterion 12, S10) | Needs the push, which is not authorized |
| iOS and Safari on iOS | Deferred to M5 |
| Vite dev-server Worker path | Out of M4's evidence (risk R4, implementation report section 7) |

## 6. Screen-reader risks that automation cannot validate

- **Announcement timing:**
  - The status text settles 520 to 920 ms after the last key or toggle.
  - Whether NVDA and VoiceOver speak it once, without being cut off by the typing echo, and soon enough, decides the provisional 500 ms delay.
- **The live region inside a modal dialog:**
  - The region enters the accessibility tree only when the dialog opens.
  - Readers differ in whether they speak changes to a region that has just appeared (risk for the first announcement after Ctrl+K, M-1, M-8).
- **Active-descendant speech:**
  - NVDA and VoiceOver must speak the option and "N of 12" from `aria-posinset` and `aria-setsize`.
  - The set size counts results not yet loaded (12 while 10 are shown); readers may report it differently (M-3).
- **Verbosity:**
  - The trigger name (F-6) and the long option names (F-7).
  - The duplicate text from badges and highlights, because each `<mark>` can make a reader pause or say "highlighted".
- **Error timing** (F-9) and the retry flow (M-7): automation sees the text change and focus return; not whether it is heard.
- **Focus mode and browse mode (NVDA):**
  - whether NVDA switches to focus mode in the combobox;
  - whether arrows reach the listbox instead of browse-mode navigation;
  - whether Escape closes the dialog instead of leaving focus mode.
- **Dialog entry and exit:** whether "Search, dialog" and the input label are spoken on opening, and what is spoken when focus returns to the trigger or to the heading after a selection (M-1, M-4, M-5).
- **Filters:** whether the group name ("Type") and the checkbox state and count are spoken, and the new count after a toggle (M-6).
- **Engine differences:**
  - Firefox's extra Tab stop on the scrollable panel (F-10);
  - WebKit's link Tab behaviour (F-11);
  - the native focus restoration that only Chromium performs on dialog close (the code compensates; implementation report section 7).
- **Windows High Contrast:** real themes, including dark ones, and the backdrop blur (M-9).
- **Landmark noise** from the repeated region names (F-4).

## 7. Screen-reader checklist classification

Classification of every item in the [manual checklist](./M4_MANUAL_ACCESSIBILITY_CHECKLIST.md). "Automated precondition" is the DOM and behaviour part this review verified. The item itself is classified by what is still needed.

| ID | Automated precondition | Result | Classification |
| --- | --- | --- | --- |
| M-1 | Dialog named "Search", focus in the input labelled "Search", from the trigger and Ctrl+K | Passed, 3 engines | Requires actual screen-reader validation. **Update 2026-12-22:** passed in A (NVDA + Firefox, run by the maintainer); B and C remain |
| M-2 | One status message per pause; "No results for "zzzz"" | Passed, 3 engines | Requires actual screen-reader validation (also decides the delay) |
| M-3 | Active descendant, `aria-selected`, position and set size, focus in the input | Passed, 3 engines | Requires actual screen-reader validation |
| M-4 | Same-document navigation, dialog closed, focus on "3.1 Dependency Graph" | Passed, 3 engines | Requires actual screen-reader validation |
| M-5 | Escape closes; focus returns to the trigger | Passed, 3 engines | Requires actual screen-reader validation |
| M-6 | Fieldset and legend, labelled checkboxes with counts, focus kept, one new count | Passed, 3 engines | Requires actual screen-reader validation |
| M-7 | Error text in the status region, Try again, results, focus back to the input | Passed, 3 engines | Requires actual screen-reader validation |
| M-8 | "Loading search", `aria-busy`, then the results | Passed, 3 engines | Requires actual screen-reader validation |
| M-9 | Forced-colors emulation: active option, highlights, focus, checked filters visible | Passed (Chromium, Firefox); n/a (WebKit) | Requires Windows High Contrast (A, B); n/a for C |
| M-10 | Named buttons, "125%" live text, full screen named "Flowchart", focus returns | Passed, 3 engines | Requires actual screen-reader validation |
| M-11 | Disclosure opens by keyboard; source in a focusable `<pre>` | Passed, 3 engines | Requires actual screen-reader validation |
| M-12 | Select labelled "Theme", value changes the scheme | Passed, 3 engines | Requires actual screen-reader validation |
| Delay questions (section 4) | One announcement per pause, at 520 to 920 ms | Measured | Requires actual screen-reader validation |

No checklist item is "automated and failed". The automated failures of this review (F-1 to F-3) are outside the checklist.

**Remaining tests, by environment:**

| Environment | Remaining | Availability |
| --- | --- | --- |
| A: NVDA + Firefox on Windows | M-3, M-4, M-5 again after their investigation; the delay questions (M-1, M-2, M-6 to M-12 passed, 2026-12-22) | Runnable on this machine: NVDA 2026.3.2 and Firefox 162.0.1 are installed |
| B: NVDA + Chrome on Windows | M-1 to M-12, the delay questions, M-9 with a Windows contrast theme | Runnable on this machine: NVDA 2026.3.2 and Chrome 158.0.8127.110 are installed |
| C: VoiceOver + Safari on macOS | M-1 to M-8, M-10 to M-12, the delay questions (M-9 is n/a) | **Blocked here:** needs a Mac with Safari and VoiceOver |

## 8. Final acceptance recommendation

**Not ready for acceptance.** The automated evidence is strong: the ARIA wiring, keyboard behaviour, focus management, states, Worker fallback, CSP, and themes match in all three engines. But passing automation is not acceptance, and this review found open items.

Before M4 can be accepted:

1. **Criterion 4:** run the manual checklist in A, B, and C, and decide the announcement delay (section 7). C needs macOS hardware.
2. **F-2:** decide on the `scrollable-region-focusable` violation, fix or justified exception, and add the scrolling filtered state to DOC-8 or A-1 either way.
3. **F-1:** make `pnpm test:e2e` reliably green, or record the Firefox timeouts as a known limitation with the maintainer's approval, before S10. CI runners may show the same contention.
4. **F-3:** fix the 320 px reflow on the documentation site, or record it as a known limitation of the example.

F-4 to F-12 can be fixed, accepted as known limitations, or confirmed by the manual run; none blocks acceptance on its own. Criterion 12 (full CI on the head commit) stays open until the authorized push.

## 9. Update 2026-12-22: F-2 and F-3 resolved (post-S11 fixes)

Fixed on top of `ab493ef` at the maintainer's request, and committed on `milestone/m4-ui` as a post-S11 fix (not pushed). Sections 1 to 8 above describe `ab493ef` as reviewed. The rationale is recorded in [TD-29](../TECHNICAL_DECISIONS.md#td-29-m4-search-ui-decisions-approved-in-planning-2026-12-12) ("As implemented (M4, after S11)").

**Status after this update:**

| Item | Status |
| --- | --- |
| F-1 | **Open, acceptance blocker.** The failing Firefox diagram tests are unchanged (not skipped, weakened, or retried) |
| F-2 | **Resolved** |
| F-3 | **Resolved** |
| F-4 to F-12 | Open |
| Recommendation items (section 8) | 1 open (A: 9 of 12 passed, 3 partial; B and C not run), 2 resolved, 3 open, 4 resolved |

**F-2 (axe `scrollable-region-focusable`):**

- **Fix:** in `packages/ui/src/styles/base.css`, the listbox scrolls, not the panel around it. The panel is a flex column; the listbox shrinks and scrolls; the messages and buttons below it stay in view.
- **Why this resolves it:** the scroll container is now the popup the combobox controls (`aria-controls`), which axe exempts because its options are reached with the arrow keys from the input. This is also the layout of the WAI-ARIA Authoring Practices combobox examples. No Tab stop was added in the panel. **Correction (2026-12-22):** when the listbox scrolls, Chromium 159 and Firefox 159 make the listbox itself a Tab stop; this was product defect F-13 (implementation report section 7, TD-30), resolved on 2026-12-22 (`tabIndex={-1}` on the listbox, with Tab-order tests).
- **Tests:**
  - A-1 "every result loaded: the listbox scrolls, the panel does not" (dialog and inline, 50 results on one page, axe in both schemes, three engines);
  - DOC-8 "filtered, the list scrolls" (the Design document filter);
  - the test harness's dialog scenario takes the `pageSize` option.
- **Mutation:** the old `base.css` fails the new A-1 test.

**F-3 (reflow at 320 CSS px):**

- **Fix:**
  - the header's "YourSearch" wordmark is visually hidden below 26rem (416 px); the logo link keeps "YourSearch" as its accessible name;
  - the article sets `overflow-wrap: break-word`, so package names in headings and paths in inline code and links wrap. Table columns and code blocks are unchanged.
  - Two more causes turned up while fixing: long headings on the package pages (up to 81 px) and paths in quoted text.
- **Tests:** a new reflow describe in `site.spec.ts`: the header, a long heading, and long inline code at 320 px in three engines, and every page in Chromium. The failure message names the text and elements that stick out.
- **Mutation:** the old `App.tsx` and `site.css` fail 34 of 34 per-page tests and the header test.

**Reruns:**

| Command | Result |
| --- | --- |
| `pnpm verify` | **Pass:** 1,237 passed, 3 expected failures, 2 skipped |
| `pnpm bundle-size` | **Pass:** M3 runtime bundles unchanged. UI (measured only): `base.css` 1,466 gzip bytes (1,258 before), `styles.css` 3,995 (3,797); `ui/controller` and `ui/react` unchanged |
| `pnpm test:e2e` | **Fail** (exit 1, 12 min 22 s). runtime 324 passed, 12 skipped (the F-1 runtime timeouts did not recur); basic 6 passed; ui 222 passed, 2 skipped; documentation 237 passed, **3 failed**, 132 skipped |

- **The 3 failures** are the Firefox `diagrams.spec.ts` timeouts of F-1 (page heading not found, Fit to width not reached, Escape timed out), unchanged by these fixes. F-1 remains open.
- **The new tests** passed in all their runs: A-1 in 6 of 6, DOC-8 in 6 of 6, the every-engine reflow test in 3 of 3, and the per-page reflow tests in 33 of 33.
