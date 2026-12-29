# @yoursearch/indexing

The programmatic YourSearch build pipeline: it runs injected adapters, applies the document lifecycle, calls `@yoursearch/core` to build the index, and publishes the artifacts atomically.

## Install

```sh
npm install --save-dev @yoursearch/indexing @yoursearch/adapters @yoursearch/config
```

Requires Node.js 22.18 or later. The CLI (`yoursearch`) runs this pipeline; install it directly for programmatic builds. To build an index for a site, start with the [user guide](https://github.com/Mahipkaushal/yoursearch/tree/main/docs/guide#readme).

## Usage

```ts
import { builtinAdapters } from '@yoursearch/adapters';
import { loadConfig } from '@yoursearch/config';
import { build, createAdapterRegistry, validate } from '@yoursearch/indexing';

const config = await loadConfig({ cwd: process.cwd() });
const result = await build({
  config,
  adapters: createAdapterRegistry([...builtinAdapters, myAdapter]),
});
if (!result.ok) console.error(result.report.diagnostics);
```

- **Never throws for build problems.** Errors are returned as diagnostics with `ok: false`, and the previous output stays intact.
- **Atomic publication:** content-addressed artifact files, then a single `manifest.json` replacement as the commit point. A build lock, a staging directory, and a self-check of the staged artifacts come before anything in `outDir` changes. One previous generation is kept; foreign files are never deleted.
- **Deterministic:** identical inputs give byte-identical artifacts and the same `buildId` on Linux, macOS, and Windows. `buildId` is derived from the output; `inputFingerprint` (build report only) records the inputs.
- **Build report** (`.yoursearch/build-report.json`, never published): diagnostics, build identity, and the publication report of everything the artifacts expose.
- `openIndexFromDirectory(dir)` opens published artifacts with SHA-256 verification; `inspectArtifacts(dir)` reports sizes and statistics.

`indexing` never imports `@yoursearch/adapters`: adapters are injected, so built-in and custom adapters are treated the same. See the [architecture, sections 3.4 and 6](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/ARCHITECTURE.md).

## License

MIT. Source and issues: [github.com/Mahipkaushal/yoursearch](https://github.com/Mahipkaushal/yoursearch).
