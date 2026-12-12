# @yoursearch/ui

The search UI of YourSearch: a framework-free controller over the browser runtime's `SearchClient`, with React bindings and an optional CSS theme on top of it. The UI never indexes, ranks, or schedules anything itself; search execution stays in `@yoursearch/runtime-browser`.

> **Milestone M4, in progress.** Not published yet. Decisions: TECHNICAL_DECISIONS TD-29; plan: [docs/reviews/M4_PLANNING_REVIEW.md](../../docs/reviews/M4_PLANNING_REVIEW.md). Only the parts listed below exist so far.

## `@yoursearch/ui/controller`

Framework-free and DOM-free: it runs in browsers, Workers, and on a server, and imports `@yoursearch/core` and `@yoursearch/runtime-browser` for their types only.

So far it provides the rendering utilities that every binding needs:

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
