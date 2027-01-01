# yoursearch

## 0.1.0

### Minor Changes

- First release. The command line tool of YourSearch: it builds a search index from your Markdown, MDX, and JSON files. You publish the index with your site, and the browser searches it. There is no search server, no database, and no external service.

  - `yoursearch init` writes a first configuration.
  - `yoursearch build` builds the index. If it fails, the previous index stays as it was.
  - `yoursearch validate` runs the same checks without writing anything.
  - `yoursearch query` searches the built index in the terminal, and can explain the ranking.
  - `yoursearch inspect` shows the size of the index and everything that it makes public.

  To search in the browser, add `@yoursearch/runtime-browser`, and `@yoursearch/ui` for React components.

  Known limits:

  - Needs Node.js 22.18 or later.
  - The index files are public. Do not index private content.
  - No phrase search. Chinese, Japanese, and Thai text without spaces is not split into words, so a search finds only a whole run of characters or its beginning.
  - A build fails when the index is larger than 25 MiB, or 5 MiB compressed. Very large collections can exceed this. Both limits can be raised.
  - PDF files and web pages are not read.
  - Before 1.0, a minor version can change the commands, the configuration, or the index format. Keep all YourSearch packages on the same version, and build the index again after an update.

### Patch Changes

- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @yoursearch/adapters@0.1.0
  - @yoursearch/config@0.1.0
  - @yoursearch/core@0.1.0
  - @yoursearch/indexing@0.1.0
