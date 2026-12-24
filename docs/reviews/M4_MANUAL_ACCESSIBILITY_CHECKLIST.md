# M4 Manual Accessibility Checklist (M-1 to M-9)

> Status: **in progress; deferred (2026-12-22, TECHNICAL_DECISIONS TD-30): not a release prerequisite.** The recorded results stay until a later run replaces them. Environment A (NVDA + Firefox on Windows) was run by the maintainer on 2026-12-22: M-1, M-2, and M-6 to M-12 passed; **M-3, M-4, and M-5 passed only in part** (findings 1 to 3 in section 5). Fixes for M-3 and M-4 and a corrected M-5 expectation are in the working tree (2026-12-22, not committed); these three items are to be repeated in A, and the results above stay until the repeated run replaces them. The delay questions of section 4 are not answered yet. Environments B and C have not been run. To be run by the maintainer before M4 acceptance, and recorded here and in the M4 pull request. *Update 2026-12-24:* the fixes for M-3 and M-4 and the corrected M-5 expectation were committed in `b80fb68`. M4 was accepted on 2026-12-23 without this run (TD-30) and merged to `main` by PR #6. The repeated run in A and environments B and C stay deferred. Plan: [M4 planning review](./M4_PLANNING_REVIEW.md) section 8.6 and section 14, criterion 4; decisions: [TECHNICAL_DECISIONS TD-29](../TECHNICAL_DECISIONS.md#td-29-m4-search-ui-decisions-approved-in-planning-2026-12-12).

The automated checks (axe at WCAG 2.2 AA, ARIA snapshots, keyboard and focus tests) all pass, but **they do not show WCAG conformance** (review section 8.5). What only a person with a screen reader can judge is checked here:

- whether announcements come at the right time and make sense;
- the dialog's entry and exit;
- reading of highlights and filters;
- Windows High Contrast.

The results also decide the **announcement delay**, which is 500 ms and provisional until this checklist is run.

## 1. Environments

Fill in one column per environment. iOS stays in M5.

| | A: NVDA + Firefox | B: NVDA + Chrome | C: VoiceOver + Safari |
| --- | --- | --- | --- |
| Operating system and version | Windows (version not recorded) | Windows | macOS |
| Screen reader version | NVDA (version not recorded) | NVDA | VoiceOver (built in) |
| Browser version | Firefox (version not recorded) | Chrome | Safari |
| Date | 2026-12-22 | | |
| Tested by | Maintainer | | |
| Commit | Not recorded | | |

## 2. Setup

From the repository root, on the commit under test:

```sh
pnpm install
pnpm exec playwright install chromium   # the site build draws the Mermaid diagrams with it
pnpm example:documentation              # builds everything, then serves http://127.0.0.1:8080/
```

For **M-7** only, stop that server (Ctrl+C) and serve the built site with the development fault switch, then open `http://127.0.0.1:8080/?fault=index-404`:

```sh
node examples/documentation/scripts/serve.ts --faults
```

The switch makes the next request for the search index fail with 404, once. Reload the page with `?fault=index-404` to arm it again.

**Screen reader reminders:**

- **NVDA:**
  - the NVDA key is Insert, or Caps Lock in the laptop layout;
  - NVDA+Space switches browse and focus mode;
  - NVDA+F7 lists elements;
  - NVDA+Tab repeats the focused item, the active option included.
- **Escape with NVDA** (M-5): NVDA enters focus mode by itself when focus reaches the search field. In that automatic focus mode, NVDA keeps the first Escape to switch back to browse mode, and the page never receives it (NVDA says "browse mode" or plays its browse-mode sound). The Escape that reaches the page closes the dialog. If focus mode was turned on with NVDA+Space, the first Escape reaches the page.
- **VoiceOver:**
  - Cmd+F5 turns it on; VO is Ctrl+Option;
  - VO+U opens the rotor;
  - in Safari, turn on Settings > Advanced > "Press Tab to highlight each item on a webpage".

## 3. Checklist

Each step says what to do and what should happen. Record **Pass**, **Fail**, **Partial** (only part of the expected result happened; not a pass), or **Pass with note** per environment, and write every failure, partial result, or note into section 5 as a finding.

| ID | Do | Expected | A | B | C |
| --- | --- | --- | --- | --- | --- |
| M-1 | On the home page, Tab to the **Search** button and press Enter. Close it (Escape), then press **Ctrl+K** (Cmd+K on macOS) | Both times the dialog name "Search" and the input's label are announced, and focus is in the input | Pass | | |
| M-2 | Type `worker` and stop typing. Then type `zzzz` | The result count is announced **once**, after typing stops ("N results for "worker""), not after every key and not cut off by the typing echo. For `zzzz`: "No results for "zzzz"" | Pass | | |
| M-3 | Press ArrowDown, ArrowDown, ArrowUp. After one of them, wait without pressing a key | Each active option's title is announced with its position ("2 of N"); its details (type, heading, snippet) may follow as its description. Focus stays in the input; the active option is visible | Partial (finding 1) | | |
| M-4 | Search `dependency graph`, ArrowDown to the Architecture result, Enter | The Architecture page opens (no full reload), the dialog closes, and focus is on the heading "3.1 Dependency Graph", which is announced. The old result is not read on, and the Search button is not announced on the way | Partial (finding 2) | | |
| M-5 | Open the dialog from the Search button, press Escape | **Without a screen reader:** one Escape closes the dialog. **With NVDA:** the Escape that reaches the page closes it; in NVDA's automatic focus mode, the first Escape only switches NVDA to browse mode (section 2). Focus returns to the Search button, which is announced | Partial (finding 3) | | |
| M-6 | Search `worker`, then Tab to the **Type** filters and toggle "Design document" with Space | Each checkbox is announced with its label, state, and count ("Design document (6)"). Toggling it searches at once, keeps focus on the checkbox, and the new result count is announced | Pass | | |
| M-7 | With the fault switch (section 2), open the dialog and type `worker`. Then activate **Try again** | "Search is not available right now." is announced. After Try again, the results are announced, and focus moves back to the input (the button is gone) | Pass | | |
| M-8 | Reload the home page (without the fault switch), press Ctrl+K at once, and type a query before the index has loaded | "Loading search" is announced, then the results | Pass | | |
| M-9 | **Windows High Contrast** (Settings > Accessibility > Contrast themes) with NVDA + Firefox and NVDA + Chrome. Open the dialog, search `worker`, move with ArrowDown, open the filters | Focus indicators, the active option, the highlighted words, and the checked filters stay visible and distinguishable | Pass | | n/a |

**Additional checks of the documentation site** (not in the plan's list; recommended because S9 added them):

| ID | Do | Expected | A | B | C |
| --- | --- | --- | --- | --- | --- |
| M-10 | On `/docs/architecture`, reach the first diagram's controls: Zoom in, Zoom out, Fit to width, Full screen. Open Full screen, zoom, press Escape | Each button has a spoken name; the zoom level ("125%") is announced after zooming; the full-screen dialog is announced as "Flowchart"; Escape returns focus to Full screen | Pass | | |
| M-11 | Expand "Diagram source (Mermaid)" under a diagram | The disclosure is announced as collapsed or expanded; the source can be read line by line | Pass | | |
| M-12 | Change the **Theme** select in the header to Dark, then System | The select is announced with its label "Theme" and value; the page switches scheme | Pass | | |

## 4. Announcement delay (500 ms, provisional)

The status message waits until the results have been stable for 500 ms (review section 5.11). From M-2 and M-6, record:

| Question | A | B | C |
| --- | --- | --- | --- |
| Announced once per pause in typing? | | | |
| Not too early (cut off by the typing echo)? | | | |
| Not too late (the reader waits)? | | | |

**Decision:** keep 500 ms, or change it to ___ ms. The decision is recorded in TD-29 and in the M4 implementation report before acceptance. A change is a controller constant (`ANNOUNCEMENT_DELAY_MS`) plus its tests.

## 5. Findings

Every failure or note becomes a finding. Each is **fixed** before acceptance, or recorded as a **known limitation** with the maintainer's approval (criterion 4).

| # | Env | Step | What happened | Severity | Resolution |
| --- | --- | --- | --- | --- | --- |
| 1 | A | M-3 | NVDA announces the active result's title on ArrowDown and ArrowUp, and focus stays in the input. The position ("2 of 12") is **not** announced | Provisional: moderate | Cause: the option's name was its whole text (about 200 characters), so the position came last. **Fixed 2026-12-22** (not committed): the option holds the title alone; the type, heading, and snippet beside it are its description. Repeat M-3 |
| 2 | A | M-4 | The Architecture result opens section 3.1 Dependency Graph correctly, but NVDA keeps reading the previously selected search result instead of announcing the destination heading | Provisional: serious | Cause: the dialog closed at once, focus went to the Search button, and the heading took focus only after the page had loaded and rendered (about 0.7 s in Firefox). **Fixed 2026-12-22** (not committed): the dialog stays open until the page is ready, then closes and focus moves once, straight to the heading. Repeat M-4 |
| 3 | A | M-5 | Focus returns to the Search button after closing, but with NVDA running, Escape must be pressed **twice** to close the dialog | Provisional: minor | Expected NVDA behaviour: in automatic focus mode, NVDA keeps the first Escape to return to browse mode. No code change; M-5's expected result is corrected (section 2). Repeat M-5 |

## 6. Sign-off

- Checklist run completely in environments A, B, and C: ___
- Announcement delay decided: ___ ms
- All findings resolved or approved as known limitations: ___
- Maintainer: ___ Date: ___
