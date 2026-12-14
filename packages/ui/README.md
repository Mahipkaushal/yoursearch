# @yoursearch/ui

The search UI of YourSearch: a framework-free controller over the browser runtime's `SearchClient`, with React bindings and an optional CSS theme on top of it. The UI never indexes, ranks, or schedules anything itself; search execution stays in `@yoursearch/runtime-browser`.

> **Milestone M4, in progress.** Not published yet. Decisions: TECHNICAL_DECISIONS TD-29; plan: [docs/reviews/M4_PLANNING_REVIEW.md](../../docs/reviews/M4_PLANNING_REVIEW.md). Only the parts listed below exist so far.

## `@yoursearch/ui/controller`

Framework-free and DOM-free: it runs in browsers, Workers, and on a server, and imports `@yoursearch/core` and `@yoursearch/runtime-browser` for their types only.

### The controller (core, M4 step S2)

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

Filters, pagination, the combobox and keyboard model, selection, and announcements follow in step S3.

### Rendering utilities

Every binding needs these:

- `splitHighlights(text, ranges)`: splits text at core's highlight ranges (`[start, end)` UTF-16 offsets) into `{ text, highlighted }` segments. Render them as text nodes and `<mark>` elements, never as HTML. Ranges are clamped, sorted, and merged, and a boundary never splits a surrogate pair.
- `safeHref(url)`: the URL itself if it is an `http:` or `https:` URL or a relative URL without credentials, otherwise `undefined`. It uses the WHATWG URL parser, so it sees a URL exactly as a browser would (for example `java\nscript:` is a `javascript:` URL).
- `resultHref(result)`: `safeHref` of the result's best-heading URL, or else its document URL.

The controller itself (`createSearchController`), the React bindings (`./react`), and the CSS (`./styles.css`, `./base.css`) follow in later M4 steps.

## Dependencies

- `@yoursearch/core`: a dependency, for types only.
- `@yoursearch/runtime-browser`: a peer dependency, for types only. The application creates the search client itself (`createSearchClient`) and therefore owns the runtime's version.

## Tests

`test/` (Vitest, Node; part of `pnpm test`).

See [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) section 3.8.
