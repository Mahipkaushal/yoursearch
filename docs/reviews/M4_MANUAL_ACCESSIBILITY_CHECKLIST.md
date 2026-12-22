# M4 Manual Accessibility Checklist (M-1 to M-9)

> Status: **in progress.** M-1 passed in environment A (NVDA + Firefox on Windows), reported by the maintainer on 2026-12-22. No other item has been run, in any environment. To be run by the maintainer before M4 acceptance, and recorded here and in the M4 pull request. Plan: [M4 planning review](./M4_PLANNING_REVIEW.md) section 8.6 and section 14, criterion 4; decisions: [TECHNICAL_DECISIONS TD-29](../TECHNICAL_DECISIONS.md#td-29-m4-search-ui-decisions-approved-in-planning-2026-12-12).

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
| Operating system and version | Windows | Windows | macOS |
| Screen reader version | NVDA | NVDA | VoiceOver (built in) |
| Browser version | Firefox | Chrome | Safari |
| Date | 2026-12-22 (M-1, reported) | | |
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
  - NVDA+F7 lists elements.
- **VoiceOver:**
  - Cmd+F5 turns it on; VO is Ctrl+Option;
  - VO+U opens the rotor;
  - in Safari, turn on Settings > Advanced > "Press Tab to highlight each item on a webpage".

## 3. Checklist

Each step says what to do and what should happen. Record **Pass**, **Fail**, or **Pass with note** per environment, and write every failure or note into section 5 as a finding.

| ID | Do | Expected | A | B | C |
| --- | --- | --- | --- | --- | --- |
| M-1 | On the home page, Tab to the **Search** button and press Enter. Close it (Escape), then press **Ctrl+K** (Cmd+K on macOS) | Both times the dialog name "Search" and the input's label are announced, and focus is in the input | Pass | | |
| M-2 | Type `worker` and stop typing. Then type `zzzz` | The result count is announced **once**, after typing stops ("N results for "worker""), not after every key and not cut off by the typing echo. For `zzzz`: "No results for "zzzz"" | | | |
| M-3 | Press ArrowDown, ArrowDown, ArrowUp | Each active option's title is announced with its position ("2 of N"). Focus stays in the input; the active option is visible | | | |
| M-4 | Search `dependency graph`, ArrowDown to the Architecture result, Enter | The Architecture page opens (no full reload), the dialog closes, and focus is on the heading "3.1 Dependency Graph", which is announced | | | |
| M-5 | Open the dialog from the Search button, press Escape | The dialog closes and focus returns to the Search button, which is announced | | | |
| M-6 | Search `worker`, then Tab to the **Type** filters and toggle "Design document" with Space | Each checkbox is announced with its label, state, and count ("Design document (6)"). Toggling it searches at once, keeps focus on the checkbox, and the new result count is announced | | | |
| M-7 | With the fault switch (section 2), open the dialog and type `worker`. Then activate **Try again** | "Search is not available right now." is announced. After Try again, the results are announced, and focus moves back to the input (the button is gone) | | | |
| M-8 | Reload the home page (without the fault switch), press Ctrl+K at once, and type a query before the index has loaded | "Loading search" is announced, then the results | | | |
| M-9 | **Windows High Contrast** (Settings > Accessibility > Contrast themes) with NVDA + Firefox and NVDA + Chrome. Open the dialog, search `worker`, move with ArrowDown, open the filters | Focus indicators, the active option, the highlighted words, and the checked filters stay visible and distinguishable | | | n/a |

**Additional checks of the documentation site** (not in the plan's list; recommended because S9 added them):

| ID | Do | Expected | A | B | C |
| --- | --- | --- | --- | --- | --- |
| M-10 | On `/docs/architecture`, reach the first diagram's controls: Zoom in, Zoom out, Fit to width, Full screen. Open Full screen, zoom, press Escape | Each button has a spoken name; the zoom level ("125%") is announced after zooming; the full-screen dialog is announced as "Flowchart"; Escape returns focus to Full screen | | | |
| M-11 | Expand "Diagram source (Mermaid)" under a diagram | The disclosure is announced as collapsed or expanded; the source can be read line by line | | | |
| M-12 | Change the **Theme** select in the header to Dark, then System | The select is announced with its label "Theme" and value; the page switches scheme | | | |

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
| | | | | | |

## 6. Sign-off

- Checklist run completely in environments A, B, and C: ___
- Announcement delay decided: ___ ms
- All findings resolved or approved as known limitations: ___
- Maintainer: ___ Date: ___
