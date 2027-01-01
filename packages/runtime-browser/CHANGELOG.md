# @yoursearch/runtime-browser

## 0.1.0

### Minor Changes

- First release. The search client for the browser: it loads an index that `yoursearch build` wrote and searches it. It needs no UI framework and no search server.

  - Searches in a Web Worker, and on the main thread where a Worker cannot start.
  - Loads nothing before the first search, unless you ask for it.
  - Checks every index file against its SHA-256 value on pages served over HTTPS or from localhost, and refuses an index that is too large before downloading it.
  - A prebuilt version for pages without a bundler.

  Known limits:

  - Tested with Vite and without a bundler, in the Chromium, Firefox, and WebKit builds of Playwright. webpack, Next.js, and other tools are not tested.
  - The whole index is loaded before the first search. An index larger than 25 MiB is refused unless you raise the limit.
  - On a page served over plain HTTP, the search works, but the files are not checked.
  - The index files are public. Do not index private content.
  - Before 1.0, a minor version can change the API or the index format. Keep all YourSearch packages on the same version, and build the index again after an update.

### Patch Changes

- Updated dependencies
  - @yoursearch/core@0.1.0
