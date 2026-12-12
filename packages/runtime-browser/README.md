# @yoursearch/runtime-browser

The browser runtime of YourSearch. It loads the static index artifacts produced by `yoursearch build`, enforces the loading limits, verifies every file against its SHA-256, and searches in a Web Worker, falling back automatically to the main thread. It depends only on `@yoursearch/core` and works without any UI framework.

> **Milestone M3, accepted 2026-12-12.** Not published yet. Decisions: TECHNICAL_DECISIONS TD-28; implementation and test coverage: [docs/reviews/M3_IMPLEMENTATION_REPORT.md](../../docs/reviews/M3_IMPLEMENTATION_REPORT.md). Its public API is `createSearchClient` (with the types `SearchClientOptions`, `SearchClient`, and `ClientState`) and the error type `SearchClientError`. The search runs in a Web Worker by default and falls back to the main thread.

## Package contents

`pnpm build` writes, in `dist/`:

| File                                                           | What it is                                                                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.js` and the other tsc output                            | The client for bundler users. The main-thread fallback (`executor/local-executor.js`) is loaded with a dynamic `import()`, so the client entry carries no search engine. |
| `worker.js` (export `./worker`)                                | The self-contained Worker bundle (esbuild, no imports). The client creates it from `new URL('./worker.js', import.meta.url)`.                                            |
| `standalone/client.js`, its chunks, and `standalone/worker.js` | The prebuilt client for pages without a bundler. The fallback is a code-split chunk loaded on demand.                                                                    |
| `bundle-size-report.json`                                      | Raw and gzip sizes of every bundle, measured against the M3 budgets.                                                                                                     |

Only `worker.js` (and its standalone copy) has side effects on import, so `sideEffects` lists just those two files.

M3 bundle budgets, gzip bytes (TD-28, M3-D11): Worker 22,000; main-thread fallback 21,500; client initial load (entry plus the chunks it imports statically) 6,750. `pnpm bundle-size` fails on an overrun; the Ubuntu CI run with Node 24 is authoritative, and it is the only CI job that gates on size (the others record their numbers). The client budget also applies to what a bundler consumer ships: the size script bundles `dist/index.js` in memory with the same settings and holds its initial load to 6,750 as well. Each budgeted group also reports how many minified bytes come from the engine (core and MiniSearch) and from the runtime, as diagnostics only.

## Tests

- `test/` (Vitest, Node; part of `pnpm test`): unit and integration tests, the Worker protocol over `MessageChannel`, and the built package.
- `e2e/` (Playwright; `pnpm test:e2e` from the repository root): the built standalone client and Worker in Chromium, Firefox, and WebKit. A global setup builds `fixtures/project-mixed` twice with the CLI: build N, and build N+1 with another chunk size, which stands in for the next deploy. Every test gets its own fault-injecting server (`e2e/server.ts`: per-path status, headers, body, delay, held or stalled responses, connection resets, `Content-Length` overrides, deploy swaps, and a request log). Tests that need a second origin also get a CORS-enabled server on another port. `e2e/page/test-worker.ts` is the real Worker with one injected fault (a crash, a stale `hello`, or a failing `crypto.subtle`). Install the browsers once with `pnpm exec playwright install chromium firefox webkit`.

Browser behaviour the suites account for:

- **Connection resets.** Browsers retry a GET on their own when a reused keep-alive connection is reset (Chromium and WebKit once, Firefox several times), so a reset can reach the server more than once. Tests never count requests for a reset path.
- **WebKit's HTTP cache.** Playwright's WebKit on Windows did not reuse cached responses (observed with WebKit 27.2). There T-I4 cannot show that a retry bypasses an `immutable` cached copy, and T-R4 cannot show that the manifest is revalidated rather than refetched. Both tests record that as an annotation; Chromium and Firefox must pass the full check.
- **Worker shutdown in Firefox.** Firefox appears to close a dedicated Worker that nothing references any more, so a Worker leaving `page.workers()` does not by itself prove that `terminate()` ran. The destroy and crash tests check other evidence too (aborted connections, factory calls).
- **CORS.** When a redirect leads to another origin without CORS headers, the browser blocks it before the runtime sees a response: a retryable network failure. The runtime's own non-retryable origin check is tested with a CORS-enabled second origin.
- **Insecure contexts.** The path without `crypto.subtle` (T-I3) runs in Chromium only, through a host name mapped to 127.0.0.1.

## Errors

Every rejection from the client is one of two classes:

- `YourSearchError` (from `@yoursearch/core`, also exported alone by `@yoursearch/core/errors`): core raised it, for example an unsupported index format, an analyzer mismatch, or an invalid query.
- `SearchClientError`: the browser client raised it. Its `code` is one of `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED`, `INTERNAL_ERROR`, or `REQUEST_NOT_CLONEABLE`, and `retryable` says whether repeating the operation can help.

Handle errors by `code`. `SearchClientError` is not a subclass of `YourSearchError`.

See [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) and [docs/TECHNICAL_DECISIONS.md](../../docs/TECHNICAL_DECISIONS.md).
