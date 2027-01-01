# @yoursearch/ui

## 0.1.0

### Minor Changes

- First release. The search interface of YourSearch, for use with `@yoursearch/runtime-browser`.

  - React components for React 18.3 and 19: a search dialog that opens with Ctrl+K or Cmd+K, a search box, results, and filters.
  - A controller without React, for your own interface.
  - Use with the keyboard, and labels and messages for screen readers.
  - An optional theme with light and dark colors that you can change with CSS custom properties, or only the basic styles.

  Known limits:

  - Accessibility is checked with automated tests (axe) only. A manual test with a screen reader has not been done yet.
  - Tested with Vite. webpack, Next.js, and other tools are not tested.
  - Use one search box and one result list for each `SearchProvider`.
  - Before 1.0, a minor version can change the API, the class names, or the styles. Keep all YourSearch packages on the same version.

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @yoursearch/core@0.1.0
  - @yoursearch/runtime-browser@0.1.0
