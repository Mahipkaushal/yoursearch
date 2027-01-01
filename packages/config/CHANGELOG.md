# @yoursearch/config

## 0.1.0

### Minor Changes

- First release. The configuration of YourSearch: its schema, `defineConfig`, and the loader.

  - `yoursearch.config.json` is only data. It is checked against a strict schema, where an unknown key is an error, and it is never run.
  - A JSON Schema for completion and checks in an editor, as `@yoursearch/config/schema.json`.
  - A configuration in TypeScript or JavaScript is loaded only when you allow it, because it runs with all permissions of the process.
  - Configured paths cannot leave the project folder, also not through a symbolic link.

  Known limits:

  - Needs Node.js 22.18 or later.
  - Before 1.0, a minor version can change the API or the configuration keys. Keep all YourSearch packages on the same version.

### Patch Changes

- Updated dependencies
  - @yoursearch/core@0.1.0
