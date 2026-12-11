# @yoursearch/runtime-browser

The browser runtime of YourSearch. It loads the static index artifacts produced by `yoursearch build`, enforces the loading limits, verifies every file against its SHA-256, and searches in a Web Worker, falling back automatically to the main thread. It depends only on `@yoursearch/core` and works without any UI framework.

> **In development (milestone M3).** Not published yet. The package is being built step by step (see TECHNICAL_DECISIONS TD-28). Its public API is `createSearchClient` (with the types `SearchClientOptions`, `SearchClient`, and `ClientState`) and the error type `SearchClientError`. The search runs in a Web Worker by default and falls back to the main thread.

## Package contents

`pnpm build` writes, in `dist/`:

| File                                                           | What it is                                                                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.js` and the other tsc output                            | The client for bundler users. The main-thread fallback (`executor/local-executor.js`) is loaded with a dynamic `import()`, so the client entry carries no search engine. |
| `worker.js` (export `./worker`)                                | The self-contained Worker bundle (esbuild, no imports). The client creates it from `new URL('./worker.js', import.meta.url)`.                                            |
| `standalone/client.js`, its chunks, and `standalone/worker.js` | The prebuilt client for pages without a bundler. The fallback is a code-split chunk loaded on demand.                                                                    |
| `bundle-size-report.json`                                      | Raw and gzip sizes of every bundle, measured against the M3 budgets.                                                                                                     |

Only `worker.js` (and its standalone copy) has side effects on import, so `sideEffects` lists just those two files.

M3 bundle budgets, gzip bytes (TD-28, M3-D11): Worker 22,000; main-thread fallback 21,500; client initial load (entry plus the chunks it imports statically) 6,750. `pnpm bundle-size` fails on an overrun; the Ubuntu CI run with Node 24 is authoritative.

## Tests

- `test/` (Vitest, Node; part of `pnpm test`): unit and integration tests, the Worker protocol over `MessageChannel`, and the built package.
- `e2e/` (Playwright; `pnpm test:e2e` from the repository root): the built standalone client and Worker in Chromium, Firefox, and WebKit. A global setup builds `fixtures/project-mixed` with the CLI, and every test gets its own fault-injecting server (`e2e/server.ts`: per-path status, headers, body, delay, held or stalled responses, connection resets, deploy swaps, and a request log). Install the browsers once with `pnpm exec playwright install chromium firefox webkit`.

## Errors

Every rejection from the client is one of two classes:

- `YourSearchError` (from `@yoursearch/core`, also exported alone by `@yoursearch/core/errors`): core raised it, for example an unsupported index format, an analyzer mismatch, or an invalid query.
- `SearchClientError`: the browser client raised it. Its `code` is one of `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED`, `INTERNAL_ERROR`, or `REQUEST_NOT_CLONEABLE`, and `retryable` says whether repeating the operation can help.

Handle errors by `code`. `SearchClientError` is not a subclass of `YourSearchError`.

See [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) and [docs/TECHNICAL_DECISIONS.md](../../docs/TECHNICAL_DECISIONS.md).
