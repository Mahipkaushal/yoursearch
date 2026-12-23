# @yoursearch/ui

The search UI of YourSearch: a framework-free controller over the browser runtime's `SearchClient`, with React bindings and an optional CSS theme on top of it. The UI never indexes, ranks, or schedules anything itself; search execution stays in `@yoursearch/runtime-browser`.

> **Milestone M4: accepted (2026-12-23).** Not published yet (v0.1, milestone M5). The manual screen-reader validation is deferred (TECHNICAL_DECISIONS TD-30); the automated accessibility checks are required. Decisions: TECHNICAL_DECISIONS TD-29; plan: [docs/reviews/M4_PLANNING_REVIEW.md](../../docs/reviews/M4_PLANNING_REVIEW.md); report: [docs/reviews/M4_IMPLEMENTATION_REPORT.md](../../docs/reviews/M4_IMPLEMENTATION_REPORT.md).

## `@yoursearch/ui/controller`

Framework-free and DOM-free: it runs in browsers, Workers, and on a server, and imports `@yoursearch/core` and `@yoursearch/runtime-browser` for their types only.

### The controller

```ts
import { createSearchClient } from '@yoursearch/runtime-browser';
import { createSearchController } from '@yoursearch/ui/controller';

const client = createSearchClient({ manifestUrl: '/search/manifest.json' });
const controller = createSearchController(); // pure: no timers, no client calls
const disconnect = controller.connect(client);

input.addEventListener('focus', () => controller.activate()); // loads the index if idle
input.addEventListener('input', () => controller.setQuery(input.value)); // debounced, 120 ms
controller.subscribe(() => render(controller.getState()));

// Teardown: the creator of each object ends it.
controller.dispose();
client.destroy();
```

- **State** (`getState()`): the query text, the client's state, a `status` (`idle`, `loading`, `searching`, `ready`, `error`), the `results` with the `resultsKey` they belong to (previous results stay visible while a newer query searches), `total`, `relaxed`, `truncated`, and an `error` in `index` scope (the client is in its error state) or `query` scope (this search failed; the client is still ready). Snapshots are frozen and stay the same object until something changes, so they work with `useSyncExternalStore`.
- **Requests:** typing is debounced (`debounceMs`, default 120, provisional). A query is not sent again while its request is live or its results are complete. An interrupted request (disconnect, failure, or a cancellation by another caller) is sent again the next time it is scheduled. Only the latest request's response is ever applied. An empty query sends nothing and clears the results.
- **Lifecycle:** `connect(client)` returns a disconnect function that can be undone by connecting again (React StrictMode replays effects). Its first search waits for a microtask, so connect, disconnect, connect sends one request. `dispose()` is final. The controller never creates or destroys clients.
- **Errors:** `retry()` reloads the index (index scope) and then searches the current query again, or repeats the failed search (query scope). Nothing is retried automatically. A cancellation the controller did not cause (another caller of the same client, or a destroyed client) is logged once with `console.warn`: use one controller per client for each search session.
- **IME:** `setQuery(text, { composing: true })` stores the text without searching; the next `setQuery(text)` searches.

### Interaction

- **Combobox and keyboard.** `handleKeyDown(event)` applies the WAI-ARIA combobox keys and returns `true` when the caller should `preventDefault()`. A DOM `KeyboardEvent` fits as it is.

  | Key                | Behaviour                                             |
  | ------------------ | ----------------------------------------------------- |
  | ArrowDown, ArrowUp | Open the listbox and move the active option, wrapping |
  | Alt+ArrowDown      | Open without activating                               |
  | Enter              | Selects the active option, or else submits            |
  | Escape             | Closes the listbox, then clears the query             |
  | Tab                | Closes without selecting                              |

  Keys belonging to an IME composition are never handled. Selection is manual: no option is active until the user moves to one.

  `getComboboxAttributes()`, `getListboxAttributes()`, `getOptionAttributes(index)`, and `ids` give the ARIA wiring as plain attribute records. `aria-setsize` is the total, so a screen reader says "3 of 57" with only 10 loaded. Use `idPrefix` (React passes `useId()`) for ids that match between server and client.

- **Filters and facets.** `toggleFilter`, `setFilter`, and `clearFilters` search at once from page 1. Filters are kept in canonical form, and an empty query sends nothing. Facet counts are requested only with `facets: true`; they are core's disjunctive counts, passed through unchanged.
- **Pagination.** `loadMore()` appends the next page while `hasMore` (`total` not reached, and the next offset within `maxOffset`, default 500). A page from another index build is discarded and the search restarts at page 1. A failed page is retried as that page.
- **Selection.** `select(index, modifiers)` calls `onSelect({ result, index, href, modifiers })` and closes the listbox; the query is kept. `href` passes `safeHref`. Only Enter or a primary-button click select; there is no middle-click handling. The controller never navigates; without `onSelect` the binding does.
- **Announcements.** `state.announcement` tells a live region what to say: `results` once they have stayed unchanged for 500 ms (provisional until the manual screen-reader validation), `loading` once per load when a query is waiting, and `error` at once. Each has a new `id`, so the binding announces repeated text again.

### Rendering utilities

Every binding needs these:

- `splitHighlights(text, ranges)`: splits text at core's highlight ranges (`[start, end)` UTF-16 offsets) into `{ text, highlighted }` segments. Render them as text nodes and `<mark>` elements, never as HTML. Ranges are clamped, sorted, and merged, and a boundary never splits a surrogate pair.
- `safeHref(url)`: the URL itself if it is an `http:` or `https:` URL or a relative URL without credentials, otherwise `undefined`. It uses the WHATWG URL parser, so it sees a URL exactly as a browser would (for example `java\nscript:` is a `javascript:` URL).
- `resultHref(result)`: `safeHref` of the result's best-heading URL, or else its document URL.

The components use no inline styles. They work without CSS: the semantics are complete, but the label and the status region show, and the inline results stay in the page flow. The stylesheets are described [below](#styles).

## `@yoursearch/ui/react`

React bindings over the controller. They need React 18.3 or 19 (an optional peer dependency, so controller-only users do not install React) and never import `react-dom`. Every hook works during server rendering.

```tsx
import { createSearchClient } from '@yoursearch/runtime-browser';
import { SearchProvider, useSearchClient, useSearchState } from '@yoursearch/ui/react';

function Site() {
  const client = useSearchClient(() =>
    createSearchClient({ manifestUrl: '/search/manifest.json' }),
  );
  return (
    <SearchProvider
      client={client}
      onSelect={(selection) => {
        if (selection.href !== undefined) location.assign(selection.href);
      }}
    >
      <ResultCount />
    </SearchProvider>
  );
}

function ResultCount() {
  return <p>{useSearchState((s) => s.total ?? 0)}</p>;
}
```

- **`SearchProvider`** creates one controller when it mounts and connects it to the `client` prop in an effect. With `client={null}` (on the server, and until the client exists) it renders an idle UI.
  - **Ids** come from `useId()`, so they match between the server and the browser.
  - **Read once, at mount:** `debounceMs`, `pageSize`, `maxOffset`, `facets`, `initialQuery`, and `initialFilters`. To change them, give the provider a new `key`.
  - **Latest version called:** `onSelect`, `onSubmit`, and `onQueryChange` may change on every render.
  - **`messages`** replaces some or all of the default words. Keep function messages stable (at module scope).
- **`useSearchClient(factory)`** calls `factory` in an effect, after mount, and never on the server. It returns `null` until the client exists, and destroys the client on unmount.
  - **Later factories are ignored:** an inline arrow function never recreates the client. For a different client, change the `key` of the component that calls the hook.
  - **Ownership:** the hook owns the client. Do not call `destroy()` on it yourself; the provider and the controller never do.
  - **StrictMode** (development) creates a first client, destroys it, and creates the effective one. With the default `preload: 'none'`, the first client never loads anything.
- **`useSearchState(selector, isEqual?)`** subscribes to part of the state. The component re-renders only when the selected value changes by `isEqual` (default `Object.is`). The selector may be an inline function. On the server and during hydration it reads the initial state.
- **`useSearchController()`** returns the provider's controller, for imperative calls such as `setQuery` from a URL.
- **`<Highlight text ranges className? />`** renders a `<span>` with each highlighted part in `<mark class="ys-highlight">`, as text nodes and elements, never HTML.

### Components

Use one `SearchBox` and one `SearchResults` per provider (their element ids come from the provider). For a second, independent search box, use a second provider with its own client.

```tsx
<SearchProvider client={client} facets>
  <SearchDialog filters={[{ field: 'type', label: 'Section' }]} />
</SearchProvider>
```

- **`<SearchBox />`**:
  - **Input:** an `<input type="search">` with the combobox attributes, a `<label>` (visually hidden by `base.css`), a clear button, and the live status region.
  - **Keyboard:** the keys of the controller table above. Keys belonging to an IME composition are ignored.
  - **Focus:** focusing the input starts loading the index. The results stay open while focus stays in the search (the input, Clear search, and the results panel's buttons), so Tab reaches "Load more" and "Try again"; they collapse when focus leaves the search.
- **`<SearchResults renderResult? />`**:
  - **Contents:** the listbox, "no results", the error with "Try again", and "Load more results".
  - **Rows:** each result is a row (`li.ys-result`, presentational) of two parts:
    - **the option** (`role="option"`): the title alone, so its accessible name is its visible text (WCAG 2.5.3) and a screen reader says the title and the position ("2 of 12") without reading the whole result first;
    - **the details** beside it (`.ys-result-details`), such as the heading and the snippet: shown in the row, hidden from the accessibility tree there, and read as the option's description (`aria-describedby`).
  - **Selection:** rows contain no links or buttons. A primary-button click anywhere on the row, or Enter, selects; there is no middle-click handling. The active row is scrolled into view.
  - **`renderResult(result, { index, active })`:** returns `{ title, details? }`: the title goes in the option and names it; the details describe it, so keep them short. Keep the function stable (module scope or `useCallback`) and non-interactive.
  - **Focus:** if the focused "load more" or "retry" button disappears, focus returns to the input.
- **`<SearchFilters fields />`**: one `fieldset` of checkboxes per field that has facet values (the provider needs `facets`).
  - **Counts:** core's facet counts, shown unchanged. A selected value with no matches stays visible with a count of 0, so it can be cleared.
  - **Focus:** changes search at once and never move focus. "Clear filters" is always present (`aria-disabled` when nothing is selected).
- **`<SearchDialog filters? shortcut? open? defaultOpen? onOpenChange? />`**: a trigger button and a native modal `<dialog>` (`showModal()`).
  - **Opening:** the trigger, or Ctrl+K or ⌘+K from anywhere in the page (`shortcut={false}` turns this off). The shortcut's label appears after mount.
  - **Closing:** Escape (one press, even with results shown), the close button, a backdrop click, or a selection without Ctrl or ⌘.
  - **Focus:** returns to the element that had it before opening, unless the application has already moved it. A single-page app that navigates on selection can focus the page it shows (examples/documentation focuses the result's heading).
  - **Persistence:** the query and the results are kept between openings. In the dialog the results are always shown.
- **Selection without `onSelect`:** the result's link opens in this page, or in a new page (`noopener`) with Ctrl or ⌘ held.

## Styles

Two optional stylesheets, exported as `@yoursearch/ui/styles.css` and `@yoursearch/ui/base.css` (built from `src/styles/` by `scripts/build-ui.ts`):

```ts
import '@yoursearch/ui/styles.css';
```

- **`base.css`:** structure only, for headless use. No colors and no fonts.
  - **Visually hidden:** the input label and the status region (screen readers still read them).
  - **`hidden`:** the results panel's `hidden` attribute is honoured.
  - **Inline overlay:** the results panel overlays the content under the search box, so opening and closing it moves nothing. It takes the width of the nearest common parent of `SearchBox` and `SearchResults`. That parent becomes the panel's containing block through `:has()`; without `:has()` support, the nearest positioned ancestor is used.
  - **Scrolling:** the listbox scrolls, not the panel around it. The scroll container is then the combobox's own popup, whose options are reached with the arrow keys from the input; the messages and buttons below the list stay in view. A page that restyles the panel should keep it that way: a scrolling panel with no button in it is a region without keyboard access (axe `scrollable-region-focusable`, WCAG 2.1.1).
  - **Dialog:** sized, and filling the viewport below 40rem (reflow at 320 CSS px). Inside it, the list of results scrolls.
  - **Long words:** they wrap, and nothing has a fixed height.
- **`styles.css`:** `base.css` followed by the default theme (`theme.css`).

**Layers.** Every rule is in `@layer yoursearch.base` or `@layer yoursearch.theme`, so any unlayered rule of your page wins regardless of specificity.

**Customizing**, from the lightest touch:

1. **Tokens:** set `--ys-*` custom properties on `:root` or a container (unlayered).
   - **Colors:** `--ys-color-text`, `-muted`, `-background`, `-surface`, `-border`, `-accent`, `-accent-contrast`, `-highlight-background`, `-highlight-text`, `-error`, `-focus`.
   - **Typography:** `--ys-font-family`, `--ys-font-size`, `--ys-line-height`.
   - **Focus and shape:** `--ys-focus-width`, `--ys-focus-offset`, `--ys-radius`, `--ys-space-1` to `--ys-space-3`, `--ys-shadow`.
   - **Layout:** `--ys-dialog-width`, `--ys-dialog-max-height`, `--ys-results-max-height`.
   - **Motion:** `--ys-duration`.
2. **Class hooks:** style the `ys-*` classes (unlayered).
   - **SearchBox:** `ys-combobox` (root), `ys-label`, `ys-input`, `ys-clear`, `ys-status`.
   - **SearchResults:**
     - `ys-results-panel` (root), `ys-results` (the listbox);
     - `ys-result` (a row), `ys-result-option`, `ys-result-title`, `ys-result-details`, `ys-result-heading`, `ys-result-snippet`, `ys-highlight`;
     - `ys-more`, `ys-empty`, `ys-error`, `ys-error-message`, `ys-retry`.
   - **SearchFilters:** `ys-filters` (root), `ys-filter-group`, `ys-filter-legend`, `ys-filter-option`, `ys-filter-checkbox`, `ys-filter-value`, `ys-filter-count`, `ys-filters-clear`.
   - **SearchDialog:** `ys-dialog-trigger`, `ys-dialog-trigger-label`, `ys-shortcut`, `ys-dialog` (root), `ys-dialog-content`, `ys-dialog-title`, `ys-dialog-close`.
   - **States are attributes:**
     - `[data-ys-active]` on a row: the row of the active option (which has `aria-selected="true"`);
     - `[aria-busy="true"]` on the listbox: a search is running;
     - `[aria-expanded]` on the input;
     - `[aria-disabled="true"]`: "Clear filters" with nothing selected.
3. **`className`** on any component, added to its root.
4. **`renderResult`** for a result's title and details.
5. **Headless:** `base.css` only, or no CSS.

**Theme behaviour:**

- **Schemes:**
  - **Dark** under `prefers-color-scheme: dark`. `data-ys-theme="light"` or `"dark"` on any ancestor forces a scheme.
  - **Overrides:** a token you set unlayered on `:root` applies in both schemes; set it inside your own media query or `[data-ys-theme]` rule to change only one.
  - **Surfaces:** every component that sets a text color also paints its own background, so it stays readable on a page in the other scheme.
- **Contrast:** text meets WCAG 1.4.3 (at least 4.5:1). Focus indicators and input borders meet 1.4.11 (at least 3:1). Both hold in the two schemes.
- **Highlights:** they also use bold text, so they don't depend on color alone.
- **Targets:** at least 24 by 24 CSS px.
- **Focus:** every interactive element has a `:focus-visible` outline. The active option has its own style, because focus stays in the input.
- **Reduced motion:** `prefers-reduced-motion: reduce` turns off transitions and the busy indicator's animation.
- **Forced colors** (Windows High Contrast): the active option uses `Highlight` and `HighlightText`, highlights use `Mark`, and focus uses `Highlight`.

## Dependencies

- `@yoursearch/core`: a dependency, for types only.
- `@yoursearch/runtime-browser`: a peer dependency, for types only. The application creates the search client itself (`createSearchClient`) and therefore owns the runtime's version.
- `react` (`^18.3 || ^19`): an optional peer dependency, used by `./react` only.

## Build and size

- **Exports:** `./controller`, `./react`, `./styles.css`, `./base.css`, and `./package.json`. There is no root export, so every import says whether it brings React.
- **Side effects:** the JavaScript has none (`sideEffects` lists only `**/*.css`, so bundlers keep stylesheet imports).
- **Build:** `pnpm build` runs tsc for the JavaScript and declarations, then `scripts/build-ui.ts`, which:
  - writes `dist/base.css` and `dist/styles.css` (base.css followed by theme.css);
  - scans `dist/` and its bundles for `eval`, `new Function`, `dangerouslySetInnerHTML`, HTML-string DOM APIs, and imports outside the allowed graph (the controller imports nothing; the bindings import only `react`, `react/jsx-runtime`, and the controller);
  - writes `dist/bundle-size-report.json`.
- **Sizes** are measured with the M3 settings (esbuild bundle and minify, ESM, ES2022, browser; gzip level 9). No size budget is approved (TD-29 M4-D20): `pnpm bundle-size` reports the sizes and fails only on a scan finding. Measured at the end of M4, in gzip bytes:

  | Bundle                                                                         | gzip   |
  | ------------------------------------------------------------------------------ | ------ |
  | `ui/controller`                                                                | 5,235  |
  | `ui/react` (with the controller; React external)                               | 9,409  |
  | First load: `ui/react` plus the runtime client's initial load (React external) | 15,374 |
  | `styles.css`                                                                   | 3,797  |
  | `base.css`                                                                     | 1,258  |

## Tests

- **`test/`** (Vitest, Node; part of `pnpm test`): the controller; server rendering of the React bindings, with no browser globals read; importing the built entries without DOM globals.
  - **Built package** (`test/built-artifacts.test.ts`, after `pnpm build`): exports and published files, the import graph and content scan, the stylesheets' layers, the size report, and a consumer project (`test/consumer/`) type-checked against the built declarations with `moduleResolution` bundler and nodenext, `exactOptionalPropertyTypes`, and no `skipLibCheck`.
- **`e2e/`** (Playwright): the bindings in Chromium, Firefox, and WebKit with React 19, plus a React 18.3 lane in Chromium for the tests tagged `@react-18`. The pages use the default styles.
  - **Accessibility:** `e2e/styles.spec.ts` runs axe (`@axe-core/playwright`, WCAG 2.0, 2.1, and 2.2 A and AA) in every state in both schemes. It also takes ARIA snapshots and checks target sizes, reduced motion, forced colors, focus indicators, and the base.css layout.
  - **Not conformance:** zero axe violations are not WCAG conformance. The manual screen-reader checklist (NVDA, VoiceOver) remains required.
  - **React 18.3:** comes from the test-only workspace project `e2e/react-18`.
  - **Diagnostics** (`e2e/diagnostics.spec.ts`, Chromium, non-gating): the largest list, 550 options with highlights; it records load-more timings and option renders, and asserts behaviour only.
  - **Run:** `pnpm test:e2e` runs this suite after the runtime and example suites. To run only this one, use `pnpm build`, then `pnpm exec playwright test -c packages/ui/playwright.config.ts`.

See [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) section 3.8.
