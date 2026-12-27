# @yoursearch/runtime-browser

The browser runtime of YourSearch. It loads the static index artifacts produced by `yoursearch build`, enforces the loading limits, verifies every file against its SHA-256, and searches in a Web Worker, falling back automatically to the main thread. It depends only on `@yoursearch/core` and works without any UI framework.

## Install

```sh
npm install @yoursearch/runtime-browser
```

Build the index with the CLI ([`yoursearch`](https://github.com/Mahipkaushal/yoursearch/tree/main/packages/cli#readme)), serve its output directory from the same origin as your page, and create a client. For a ready-made search box and dialog, add [`@yoursearch/ui`](https://github.com/Mahipkaushal/yoursearch/tree/main/packages/ui#readme).

## Usage

The [browser runtime guide](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/browser-runtime.md) explains the options, states, and use without a bundler. See also [Hosting and caching](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/hosting.md) and [Troubleshooting](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/guide/troubleshooting.md).

```ts
import { createSearchClient, SearchClientError } from '@yoursearch/runtime-browser';

const client = createSearchClient({ manifestUrl: '/yoursearch/manifest.json' });
try {
  const response = await client.search({ q: 'install' });
  console.log(response.results.map((r) => r.document.title));
} catch (error) {
  if (error instanceof SearchClientError && error.retryable) {
    // for example INDEX_FETCH_FAILED: offer a retry
  }
}
```

The public API is `createSearchClient` (with the types `SearchClientOptions`, `SearchClient`, and `ClientState`) and the error type `SearchClientError`. The search runs in a Web Worker by default and falls back to the main thread.

## Package contents

| File                                                                | What it is                                                                                                                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `dist/index.js` and its modules                                     | The client for bundler users. The main-thread fallback (`executor/local-executor.js`) is loaded with a dynamic `import()`, so the client entry carries no search engine.             |
| `dist/worker.js` (export `./worker`)                                | The self-contained Worker bundle (no imports). The client creates it from `new URL('./worker.js', import.meta.url)`.                                                                 |
| `dist/standalone/client.js`, its chunks, and `standalone/worker.js` | The prebuilt client for pages without a bundler. The fallback is a code-split chunk loaded on demand.                                                                                |
| `THIRD_PARTY_NOTICES.md`                                            | The licence of [MiniSearch](https://github.com/lucaong/minisearch) (MIT), which the Worker and the fallback bundles contain; each of those bundles starts with its copyright notice. |

Only `worker.js` (and its standalone copy) has side effects on import, so `sideEffects` lists just those two files.

Bundle budgets, gzip bytes: Worker 22,000; main-thread fallback 21,500; client initial load (entry plus the chunks it imports statically) 6,750. The repository's CI fails when a bundle exceeds its budget, and holds a bundler consumer's initial load of `dist/index.js` to the same client budget.

## Errors

Every rejection from the client is one of two classes:

- `YourSearchError` (from `@yoursearch/core`, also exported alone by `@yoursearch/core/errors`): core raised it, for example an unsupported index format, an analyzer mismatch, or an invalid query.
- `SearchClientError`: the browser client raised it. Its `code` is one of `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED`, `INTERNAL_ERROR`, or `REQUEST_NOT_CLONEABLE`, and `retryable` says whether repeating the operation can help.

Handle errors by `code`. `SearchClientError` is not a subclass of `YourSearchError`.

See the [architecture](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/ARCHITECTURE.md) and the [technical decisions](https://github.com/Mahipkaushal/yoursearch/blob/main/docs/TECHNICAL_DECISIONS.md).

## License

MIT. Source and issues: [github.com/Mahipkaushal/yoursearch](https://github.com/Mahipkaushal/yoursearch). Bundled third-party code: see `THIRD_PARTY_NOTICES.md`.
