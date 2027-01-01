# @yoursearch/core

## 0.1.0

### Minor Changes

- First release. The search core of YourSearch, without a framework: it builds an index from documents, opens it, and answers queries in browsers, Web Workers, and Node.js.

  - Text analysis made for code: `useEffect` is found as a whole and by its parts, and `c++`, `c#`, `f#`, and `.net` stay whole.
  - Ranked results with prefix and fuzzy matching, filters, facet counts, paging, snippets, highlighting, links to the best matching heading, and suggestions while typing.
  - The same documents and settings always give the same index.
  - The types for writing your own content adapter.
  - `@yoursearch/core/errors`: the error class alone, without the search engine.

  Known limits:

  - No phrase search: quotation marks are ignored.
  - No stemming: `handle` does not find `handling`.
  - Chinese, Japanese, and Thai text without spaces is not split into words. It becomes long single terms, so a search finds only a whole run of characters or its beginning.
  - The whole index is loaded into memory before the first search.
  - Before 1.0, a minor version can change the API or the index format. Keep all YourSearch packages on the same version, and build the index again after an update.
