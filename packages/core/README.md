# @yoursearch/core

The framework-independent search core of YourSearch: a deterministic, code-aware analyzer, index building, index opening, and the query pipeline (ranking, structured filters, facets, pagination, snippets, highlighting, heading deep links, suggestions).

It runs unchanged in browsers, Web Workers, and Node.js. Its only dependency is [MiniSearch](https://github.com/lucaong/minisearch), and it uses no Node.js built-ins, DOM APIs, or network APIs.

## Install

```sh
npm install @yoursearch/core
```

To add search to a site, start with the [user guide](https://github.com/Mahipkaushal/yoursearch/tree/main/docs/guide#readme). Most projects do not install this package directly: the CLI (`yoursearch`) and the browser runtime (`@yoursearch/runtime-browser`) depend on it. Install it to write a custom adapter (its adapter contract is exported as types) or to build and open indexes in your own code.

## Usage sketch

```ts
import { buildIndex, openIndex, parseManifest, parseSerializedPartition } from '@yoursearch/core';

// Build time (pure, deterministic, no I/O). Hashing, file naming, and publication
// are done by the build pipeline.
const built = buildIndex(documents, { filters: ['type', 'tags'] });

// Query time: a runtime loads the published files and opens them.
const index = openIndex({
  manifest: parseManifest(JSON.parse(manifestText)),
  partitions: new Map([['default', parseSerializedPartition(indexText)]]),
  docStore: { getChunk: (partition, chunk) => loadChunk(partition, chunk) },
});

const response = await index.search({ q: 'useEffect cleanup', filters: { type: ['doc'] } });
```

## Entry points

| Import                    | Contents                                                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `@yoursearch/core`        | The whole public API above.                                                                                                       |
| `@yoursearch/core/errors` | `YourSearchError` and the `ErrorCode` type only. The module has no imports, so it never pulls in MiniSearch or the search engine. |

Both entry points export the same `YourSearchError` class, so `instanceof` works whichever one an error came from. The `./errors` subpath is for code that must recognize or create core errors without loading the engine, such as the browser runtime's client entry, which loads before any search code.

## Known limitations (v0.1)

- **No exact-phrase search.** Quotes are separators, so `"react hooks"` searches for the terms `react` and `hooks`.
- **Prefix matching starts at 3 characters.** One- and two-character terms match whole tokens only, so `ku` finds nothing until the user types `kub`.
- **Single-term suggestions are ranked by field-weighted document frequency** from a build-time completion dictionary. With earlier terms or filters they are ranked by the relevance of matching documents. Within one document, every completion gets the same credit. Equal scores prefer the completion needing fewer additional characters, so `react que` suggests `react query` before `react queries`, but a longer completion with a higher score still comes first.
- **No stemming.** `handle` does not match `handling`. Prefix matching on the last term and fuzzy matching cover many cases.
- **Query compounds are not expanded.** `use-effect` doesn't match `useEffect`, but `use effect` and `useEffect` both do.
- **Text without spaces in Chinese, Japanese, or Korean** becomes long single terms.
- **The whole index is loaded into memory before the first query.** Lazy loading applies only to the document store.
- **Analyzer configuration is declarative only.** Custom tokenizer functions are not supported, so every runtime can reproduce index-time analysis exactly.

The engine, [MiniSearch](https://github.com/lucaong/minisearch), is pinned to an exact version, which every index manifest records.

See the [architecture](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/ARCHITECTURE.md) and the [technical decisions](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/TECHNICAL_DECISIONS.md).

## License

MIT. Source and issues: [github.com/Mahipkaushal/yoursearch](https://github.com/Mahipkaushal/yoursearch).
