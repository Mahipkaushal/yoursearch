# @yoursearch/runtime-browser

The browser runtime of YourSearch. It loads the static index artifacts produced by `yoursearch build`, enforces the loading limits, verifies every file against its SHA-256, and searches in a Web Worker, falling back automatically to the main thread. It depends only on `@yoursearch/core` and works without any UI framework.

> **In development (milestone M3).** Not published yet. The package is being built step by step (see TECHNICAL_DECISIONS TD-28). Its public API is `createSearchClient` (with the types `SearchClientOptions`, `SearchClient`, and `ClientState`) and the error type `SearchClientError`. The search runs in a Web Worker by default and falls back to the main thread. The self-contained `worker.js` bundle and the `./worker` export arrive in the next step; until then the default Worker cannot start and the client falls back.

## Errors

Every rejection from the client is one of two classes:

- `YourSearchError` (from `@yoursearch/core`): core raised it, for example an unsupported index format, an analyzer mismatch, or an invalid query.
- `SearchClientError`: the browser client raised it. Its `code` is one of `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED`, or `INTERNAL_ERROR`, and `retryable` says whether repeating the operation can help.

Handle errors by `code`. `SearchClientError` is not a subclass of `YourSearchError`.

See [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) and [docs/TECHNICAL_DECISIONS.md](../../docs/TECHNICAL_DECISIONS.md).
