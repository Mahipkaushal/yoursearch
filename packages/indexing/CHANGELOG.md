# @yoursearch/indexing

## 0.1.0

### Minor Changes

- First release. The build pipeline of YourSearch for your own build scripts: it runs the adapters, builds the index, and writes the files. The `yoursearch` command uses it too.

  - A failed build leaves the previous index as it was. Problems are returned as a list, with their file.
  - The new index is checked before it replaces the old one.
  - The same content and settings give the same files, byte for byte, on Linux, macOS, and Windows.
  - A report of everything that the index makes public.
  - Functions to open a built index in Node.js and to inspect its size.

  Known limits:

  - Needs Node.js 22.18 or later.
  - A build fails when the index is larger than 25 MiB, or 5 MiB compressed. Very large collections can exceed this. Both limits can be raised, but the browser then has more to load before the first search.
  - Each document has limits, but there is none for the work or the memory of a whole build.
  - Before 1.0, a minor version can change the API or the index format. Keep all YourSearch packages on the same version, and build the index again after an update.

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @yoursearch/config@0.1.0
  - @yoursearch/core@0.1.0
