# @yoursearch/config

The configuration schema, `defineConfig`, and the configuration loader for YourSearch.

> Not published yet.

## Configuration files

- **`yoursearch.config.json`** is the default. It is data only: it is parsed, validated against a strict schema (unknown keys are errors), and never executed. Point `"$schema"` at `schema/yoursearch.config.schema.json` for editor autocompletion.
- **`yoursearch.config.ts` / `.mts` / `.mjs` / `.js`** are code. They are loaded only when you opt in explicitly (`loadConfig({ allowCodeConfig: true })`, CLI `--allow-code-config`). Loading one executes it with the full permissions of the current process. It is not sandboxed, so only load configurations you trust. A code configuration is never loaded because it exists, and an invalid JSON configuration never falls back to one.

Custom adapters are registered in a code configuration (`adapters: [...]`), or passed directly to `build()` from `@yoursearch/indexing` without any configuration file being executed.

## API

```ts
import {
  defineConfig,
  loadConfig,
  resolveConfig,
  configJsonSchema,
  ConfigError,
} from '@yoursearch/config';

const config = await loadConfig({ cwd: process.cwd() }); // JSON only
const trusted = await loadConfig({ cwd, allowCodeConfig: true }); // may execute yoursearch.config.ts
const resolved = resolveConfig(rawObject, { projectRoot: '/abs/project' }); // no I/O
```

All configured paths are confined to the project root: absolute paths, `..` escapes, and symbolic links leading outside it are rejected. The output directory must not be the root, `.git`, `.yoursearch`, or inside `node_modules`.

After changing the schema, regenerate the committed JSON Schema with `pnpm config-schema`. A test fails if it drifts.

See [ARCHITECTURE.md section 3.3](../../docs/ARCHITECTURE.md) and [TECHNICAL_DECISIONS.md TD-15](../../docs/TECHNICAL_DECISIONS.md).
