# @yoursearch/config

The configuration schema, `defineConfig`, and the configuration loader for YourSearch.

## Install

```sh
npm install --save-dev @yoursearch/config
```

Requires Node.js 22.18 or later. The CLI (`yoursearch`) depends on it; install it directly for `defineConfig` in a code configuration, or to load configurations in your own build scripts.

## Configuration files

Every key and its default is in the [configuration reference](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/configuration.md) of the user guide.

- **`yoursearch.config.json`** is the default. It is data only: it is parsed, validated against a strict schema (unknown keys are errors), and never executed. For editor autocompletion, point `"$schema"` at the JSON Schema: `yoursearch init` writes `./node_modules/yoursearch/schema/yoursearch.config.schema.json` (the copy shipped in the CLI package), and this package exports the same file as `@yoursearch/config/schema.json`.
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

See the [architecture, section 3.3](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/ARCHITECTURE.md) and the [technical decisions, TD-15](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/TECHNICAL_DECISIONS.md).

## License

MIT. Source and issues: [github.com/Mahipkaushal/yoursearch](https://github.com/Mahipkaushal/yoursearch).
