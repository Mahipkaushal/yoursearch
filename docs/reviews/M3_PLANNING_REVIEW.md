# M3 Planning Review: Browser Runtime and `examples/basic`

> **Approved planning record.** Revision 2 was approved by the maintainer on 2026-12-10, including M3-D2, D8, and D11 as revised and trade-offs T1-T6 (section 14). **Revision 3** (same day) resolves the one specification inconsistency found during that approval (the `result` message `buildId`, see below). Nothing here is implemented yet. Prepared against `origin/main` at `c09d7b5`.

## Revision 3: `buildId` in the Worker Protocol

**Inconsistency.** section 6.5 required a `result` message to "carry a string `buildId`", but the `FromWorker` type in section 6.3 defined no such field, and T-M1 expects the correct `buildId` in responses.

**Resolution (maintainer direction, 2026-12-10):**

- The Worker `result` envelope gets `buildId: string`. Core's `SearchResponse` and `SuggestResponse` are **unchanged**; they already carry `buildId` **[E]**.
- To validate it, the main side must know the current generation's `buildId`. So the `ready` message also carries `buildId: string`: the manifest `buildId` of the generation that just opened. This is the only way main can know it without parsing the manifest itself.
- Validation rules V1-V4 are added to section 6.3. Contract rows L15 and L16 are added to section 6.5. Tests T-WL10 to T-WL13 are added, and T-M1 and T-P2 are updated.
- Public API, core, manifest format, and the implementation sequence are unchanged.

**How to read the tags.** Every recommendation is labelled:

- **[E]** existing implementation or contract (verified in code)
- **[D]** existing documented design (docs only, not implemented)
- **[N]** new recommendation from this review
- **[A]** decision that needed maintainer approval (all such decisions are now approved; see section 4 and section 14)

Decisions are numbered **M3-D1 to M3-D16**. Section 4 lists them with their approval status. Section 14 lists trade-offs T1-T6 and their approved outcomes.

## Clarifications and Amendments Approved During Implementation

Recorded as they are approved; TD-28 carries the same notes. Clarifications refine the plan without changing an approved decision. An amendment changes an approved decision with the maintainer's explicit approval and is marked as such.

- **T-G1 (2026-12-10, S5 review).** Strict latest-wins (M3-D7) takes precedence over the T-G1 scenario as first written. If S2 supersedes S, S settles immediately with `ABORTED`. When generation loss is reported afterwards, A and S2 receive `E`. The intended cases are tested separately: an in-flight suggestion and a queued request both receive `E` (section 9.12).
- **Reload path in the Worker `error` message (2026-12-10, S5 review, for S6).** `error` gets an optional `reloadPath: string` (M3-D16). The Worker sets it only to an artifact path of its loaded manifest. The main thread checks the path format and accepts it only for the current generation. The format is a bare artifact file name: no scheme or absolute URL, no slash or backslash, no `.` or `..` segment, no query, fragment, or percent-encoding. A path that fails either check is a protocol violation. A received path is only ever compared against manifest paths and never used to build a URL. `ready` does not carry the artifact list.
- **Requests that cannot be cloned (2026-12-10, S5 review, for S6).** A request is structured-cloned when it is dispatched. On the Worker path, `postMessage` clones it. On the main-thread path, the local executor clones it too, so both modes behave the same. A request that cannot be cloned rejects only itself, with the new client code `REQUEST_NOT_CLONEABLE` (not retryable). It does not reach the Worker, does not invalidate the generation, and frees the engine slot. Requests are never stringified or transformed to make them cloneable.
- **Core `./errors` subpath export (2026-12-11, S7 review, decision 1).** `@yoursearch/core` gains the public subpath `@yoursearch/core/errors` (`dist/errors.js` and `dist/errors.d.ts`; `YourSearchError` and `ErrorCode`). Only core's `package.json` changes; no core source changes. The module has no imports, and both entry points export the same class. The runtime's `errors.ts` imports from it, so the client's initial load carries core's error class only, never the search implementation or MiniSearch (M3-D9). Tests cover the export, the class identity, the error behaviour, the dependency boundary, and the built client's initial load. This amends the revision-2 note "no core change in M3 except one test". A build-script-only alias was rejected. The budgets stay unchanged (decision 2).
- **Amendment of M3-D11: M3 bundle budgets (2026-12-11, S7 budget review).** The first working build, after a focused optimization pass, measured (locally: esbuild 0.28.2, gzip 9, Node 24.23.0) Worker 21,592, fallback 20,734, and client initial 6,356 (entry 5,040 plus shared chunk 1,316). Core plus MiniSearch, as the host uses them, is 16,583 on its own, not the 15,970 assumed in section 2. The approved M3 budgets are **Worker 22,000, fallback 21,500, client initial 6,750** gzip bytes. The split client stays: no bundler switch and no separate fallback build, because a single-file initial load (5,948 in an experiment) would need either duplicated error classes in the fallback, breaking error identity, or a bundler other than esbuild. The overrun rule stays: any future overrun needs a separate review and approval. These are M3 budgets, reviewed again at M5. Section 10.1 shows the amended values.
- **S11 size gate (2026-12-11, S7 budget review).** S11 runs the authoritative size check in Ubuntu CI with Node 24 on the actual generated files at gzip level 9, and reports whole-bundle sizes, never sums of per-module estimates. It records any difference between local and CI results (T5). It adds the `dist/index.js` bundler-consumer measurement from section 10.1, or documents why it is excluded. Engine and runtime contributions are reported separately, as diagnostics only.

## Revision 2: Changes from Revision 1

| Maintainer change | Where it lands |
| --- | --- |
| **D2:** core `ErrorCode` stays unchanged. Runtime-specific codes and an error type live in `runtime-browser`. `YourSearchError` stays reserved for errors that core raises. | M3-D2 rewritten (section 4, section 7.0). New `SearchClientError` and `ClientErrorCode`. **No core change** in M3 except one test (M3-D1b). The instanceof question is answered in section 7.0. |
| **D8:** an explicit `ready` message | Protocol message set fixed in section 4 and section 6.3. Readiness is never inferred from `progress`. |
| **D11:** budgets 20,000 / 20,000 / 6,000 bytes gzip; identical settings locally and in CI; compressed and uncompressed sizes reported separately; measure before finalizing; no silent increase | Section 4, section 10, step S7 |
| **Worker lifecycle contract** | New section 6.5, tests T-WL1 to T-WL9. Startup-timeout decision stays evidence-driven. |
| **D5:** settlement of outstanding requests when a generation is invalidated | New section 7.5, tests T-G1 to T-G7 |

---

## 1. Current Repository State and M2 Verification

| Check | Result |
| --- | --- |
| Remote `main` | `c09d7b5`, the merge of PR #3 (`chore/m2-acceptance-cleanup`). Its tree is identical to `a190103`. |
| M2 merge | `7ff890a` (PR #2). Its tree is identical to `0ea77bd` (`git diff` is empty). |
| Working tree | Branch `chore/m2-acceptance-cleanup` at `a190103`, clean apart from this untracked review. Content is identical to `origin/main`. |
| Local `main` ref | **Stale:** still at `e95fff6` (initial commit). Before M3 starts, run `git switch main && git pull --ff-only`, then create `milestone/m3-browser-runtime` from it. |
| Packages | `core`, `config`, `adapters`, `indexing`, `cli`. No `runtime-browser` and no `examples/basic`, as expected. |
| Tooling present | Vitest 5.1.2 (Vite 8, so `rolldown` 1.3.4 is in the lockfile transitively), TypeScript 6.0.3, ESLint 10, Prettier. |
| Tooling absent | **esbuild** (TD-03) and **Playwright** (TD-13). Both are needed in M3 (M3-D12). |
| CI | `ci.yml` calls `ci-matrix.yml`. Partial tier (Linux and Windows x Node 22 and 24) runs on push and PR; the full tier is manual (TD-27). No browser jobs yet. |
| Tests | `pnpm build && pnpm test` on Windows, Node 24.23 (2026-12-10): 22 files, **551 passed, 3 expected fail, 2 skipped (556)**, identical to the M2 acceptance baseline. |

**Probe of the current manifest contract** (read-only script against `packages/core/dist`):

| Input to `parseManifest` | Result |
| --- | --- |
| `FileRef` with an extra `gzipBytes` key | **Accepted, and the key is kept** in the returned copy |
| Extra top-level key | **Accepted, and kept** |
| Extra key inside `ranking`, `store`, `query` | Rejected (`exact()` canonical-form check, tested in `manifest.test.ts`) |
| `formatVersion: 2` | Rejected, `INDEX_FORMAT_UNSUPPORTED` |
| Artifact path with `/`, `:`, or an absolute URL | Rejected (`FILE_NAME` regex: `^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$`, no `..`) |

The tolerance for unknown keys in `FileRef` and at the top level is **[E] real but neither documented nor tested**. It is relevant to M3-D1.

**[E] Core already wraps open-time failures.** `parseSerializedPartition`, partition validation, completion-dictionary validation, and the MiniSearch load (`engine/minisearch.ts`) all catch their own failures and throw `YourSearchError('INDEX_FORMAT_UNSUPPORTED')`. The runtime therefore never has to construct a core code for malformed index data (section 7.0).

**Bundle-size evidence** (rolldown 1.3.4 from the lockfile, `minify: true`, gzip level 9; measured 2026-12-10, nothing added to the repo):

| Entry | min | gzip | brotli |
| --- | --- | --- | --- |
| All of `@yoursearch/core` | 55.8 KiB | 18.2 KiB | 16.4 KiB |
| Runtime subset (`parseManifest`, `parseSerializedPartition`, `openIndex`, `YourSearchError`), MiniSearch included | 47.4 KiB | **15.6 KiB (about 15,970 bytes)** | 14.1 KiB |
| MiniSearch alone | 17.5 KiB | 5.5 KiB | 5.0 KiB |

Against the approved 20,000-byte limits (M3-D11), that leaves **about 4,000 bytes gzip** for host code in the Worker bundle and in the fallback bundle. esbuild's minifier may come out slightly differently; S7 measures first.

---

## 2. M3 Architecture and Component Boundaries

### 2.1 What exists that M3 builds on

- **[E]** `parseManifest` validates structure, `formatVersion` (exactly 1), engine serialization version, analyzer version and fingerprint, and safe bare file names.
- **[E]** `parseSerializedPartition(text)` does `JSON.parse` plus a format check. `openIndex({ manifest, partitions, docStore })` deserializes and rejects more than one partition.
- **[E]** `SearchIndex.search` checks `signal.aborted` at exactly three points: on entry, after page selection (before hydration), and after hydration. The engine query, signals, filter and facet pass, and top-k selection run **synchronously between the first two checkpoints**. `suggest` is synchronous throughout.
- **[E]** `DocStoreReader.getChunk(partitionId, chunk)` is the only I/O seam in core. Hydration requests every needed chunk at once (`Promise.all`) and keeps references to the returned arrays.
- **[E]** `indexing`'s `openIndexFromDirectory` is the Node reference loader: manifest size cap of 16 MiB, `parseManifest`, exact byte length and SHA-256 per file, chunks verified on demand. It throws its own `ArtifactError` codes. That precedent (a package owning its I/O error codes outside core) is what M3-D2 now follows.
- **[E]** `scripts/check-deps.ts` already forbids `node:*` in `@yoursearch/runtime-browser` (rule 6). It has no `ALLOWED_WORKSPACE_DEPS` entry for it yet.
- **[E]** `tsconfig.base.json` uses `lib: ["ES2022"]` and `types: []`. The runtime needs DOM and WebWorker library types, which conflict if they are combined in one program.

### 2.2 Proposed module structure [N]

```text
packages/runtime-browser/
|- src/
|  |- index.ts               public API: createSearchClient, SearchClientError, types
|  |- errors.ts              SearchClientError, ClientErrorCode, error (de)serialization (section 7.0)
|  |- client.ts              SearchClient: state machine, preload strategies, subscribe, destroy
|  |- scheduler.ts           engine slot, per-lane latest-wins, caller abort, generation tagging (section 7.5)
|  |- protocol.ts            message types, PROTOCOL_VERSION, message validation (section 6.3, section 6.5)
|  |- executor/
|  |  |- worker-executor.ts  Worker creation, handshake, lifecycle contract, fallback classification
|  |  `- local-executor.ts   main-thread host, loaded by dynamic import (M3-D9)
|  |- host/                  runs inside the Worker OR on the main thread (same code)
|  |  |- host.ts             load pipeline + SearchIndex + request handling + generation state
|  |  |- urls.ts             manifest/artifact URL resolution and origin rule
|  |  |- fetch-artifact.ts   streaming read with exact declared-size enforcement
|  |  |- integrity.ts        SHA-256 via crypto.subtle
|  |  `- docstore.ts         byte-budget LRU, in-flight dedupe, pinning
|  `- worker.ts              Worker entry: binds host to self.postMessage
|- tsconfig.json / tsconfig.worker.json   DOM lib for the client, WebWorker lib for worker.ts
`- test/                     Vitest (Node) unit and integration tests
scripts/build-runtime-browser.ts          esbuild bundles + size report; the same script locally and in CI (section 10)
packages/runtime-browser/e2e/             Playwright suites + in-house fault-injecting static server
examples/basic/                           vanilla TS page (step S10)
```

**Boundary rules [N]:**

1. **One host, two places.** The load pipeline, the index, and the document store live in `host/` and run either in the Worker or on the main thread. Only the transport differs (`postMessage` or direct calls). That makes parity a property of the structure, not something maintained in two code paths.
2. **The scheduler, state machine, and generation tracking live on the main thread** and are the same in both execution modes. Latest-wins, abort, invalidation, and `ClientState` behave identically in both.
3. **Errors are re-created at the executor boundary** on the main thread, in **both** modes (section 7.0). Core errors become the caller's `YourSearchError`; runtime errors become `SearchClientError`.
4. `runtime-browser` depends only on `@yoursearch/core` **[D]** (ARCHITECTURE section 3.1). No `node:*` imports **[E]** (check-deps). No `eval` or `new Function` **[D]** (section 8.1); an added lint rule enforces it **[N]**.

### 2.3 Data flow

```text
main thread                               executor host (Worker or main thread)
-----------                               -------------------------------------
createSearchClient
  ` preload()/first search  <--hello--    (Worker only: module evaluated)
                            --init-->     fetch manifest (no-cache) -> parseManifest
                                          -> declared-size checks -> fetch index (stream, exact size)
                                          -> SHA-256 -> TextDecoder -> parseSerializedPartition -> openIndex
        <--progress ... / ready / error--
search(q) -> scheduler --search-->         index.search()  [sync engine phase]
        <--released--                     (slot free: next request may start)
                                          hydration: docstore.getChunk -> fetch/verify/LRU
        <--result / error--
```

---

## 3. Proposed Public API

**[D]** baseline: ARCHITECTURE section 3.6. Reductions approved with M3-D10. The error type follows the revised M3-D2.

```ts
export function createSearchClient(options: SearchClientOptions): SearchClient;

export interface SearchClientOptions {
  /** Absolute, or relative to document.baseURI. http(s) only; anything else throws TypeError. */
  manifestUrl: string | URL;
  /** Default: the bundled standalone Worker. false = main thread only. A factory allows custom construction. */
  worker?: false | (() => Worker);
  /** Default 'none': load on preload() or on the first search/suggest. */
  preload?: 'none' | 'eager' | 'idle';
  /** Default 25 MiB, uncompressed, total of the index files (SECURITY section 3.4). */
  maxIndexRawBytes?: number;
  /** Default 8 MiB, raw chunk bytes (SECURITY section 3.4). 0 keeps only pinned chunks. */
  docStoreCacheBytes?: number;
}

export interface SearchClient {
  search(request: SearchRequest, options?: { signal?: AbortSignal }): Promise<SearchResponse>;
  suggest(request: SuggestRequest, options?: { signal?: AbortSignal }): Promise<SuggestResponse>;
  /** Starts loading; in a retryable 'error' state it is the retry. Never rejects: read `state`. */
  preload(): Promise<void>;
  readonly state: ClientState;
  /** Called on every change after subscribing (not immediately). Returns the unsubscribe function. */
  subscribe(listener: (state: ClientState) => void): () => void;
  /** Idempotent. Aborts work, terminates the Worker, clears caches; later calls reject with ABORTED. */
  destroy(): void;
}

/** Errors raised by the client itself, not by core (section 7.0). Not a subclass of YourSearchError. */
export class SearchClientError extends Error {
  readonly name: 'SearchClientError';
  readonly code: ClientErrorCode;
  readonly retryable: boolean;
}

export type ClientErrorCode =
  | 'INDEX_FETCH_FAILED'      // network, HTTP status, non-JSON manifest, origin violation (not retryable)
  | 'INDEX_TOO_LARGE'         // declared index bytes over maxIndexRawBytes; manifest over 1 MiB
  | 'INDEX_INTEGRITY_FAILED'  // size mismatch, SHA-256 mismatch, invalid UTF-8, malformed chunk
  | 'WORKER_FAILED'           // Worker crash or protocol violation after ready (section 6.5)
  | 'ABORTED'                 // superseded, caller-aborted, or destroyed (section 14 T1)
  | 'INTERNAL_ERROR'          // an unexpected exception reached the client boundary (section 7.0)
  | 'REQUEST_NOT_CLONEABLE';  // added in S6: the request cannot be structured-cloned (see the clarifications)

export type ClientState =
  | { status: 'idle' }
  | { status: 'loading'; loadedBytes: number; totalBytes: number | null }   // null until the manifest is read
  | { status: 'ready'; execution: 'worker' | 'main-thread';
      integrity: 'verified' | 'unavailable';
      fallback?: 'unsupported' | 'blocked' | 'failed' | 'mismatch' }       // M3-D6
  | { status: 'error'; error: { code: ErrorCode | ClientErrorCode; message: string; retryable: boolean } };
```

**Removed from the section 3.6 sketch (approved, M3-D10):** `integrity: 'verify' | 'skip'`, `maxIndexTransferBytes`, `fetch`, `preload: 'intent'`, `worker: true`. The reasons are in revision 1, section 3: no use case for skipping verification; no compressed estimate (M3-D1); functions can't be sent to a Worker; the runtime can't detect intent, so the UI calls `preload()`; the Worker is the default anyway.

**Semantics [N]:**

- **Every rejection** from `search`, `suggest`, or a failed load is either a `YourSearchError` (raised by core) or a `SearchClientError` (raised by the client). Never a plain `Error` (section 7.0).
- `search`/`suggest` in `idle` start loading and wait. In `loading` they wait. In `error` they reject with the stored error and **do not** start a retry. After `destroy()` they reject with `SearchClientError('ABORTED')`.
- `preload()` in `ready` resolves immediately. In `loading` it returns the in-flight promise. In a non-retryable `error` it resolves without doing anything **[D]** (section 3.6 diagram).
- Listeners run synchronously in subscription order. An exception in one listener is re-thrown asynchronously (`queueMicrotask`), so it cannot break the others. `loading` updates are throttled by byte delta (at least 256 KiB or 5 %), which is deterministic and needs no timers.
- `'idle'` uses `requestIdleCallback` with a `setTimeout` fallback, because WebKit has no `requestIdleCallback`. `destroy()` cancels it.
- No debug or timing hook in M3 (M3-D14).

---

## 4. Decisions

**All decisions are approved** (revision 2, 2026-12-10). The status column records how each one got there: **Approved** (approved as proposed in revision 1), **Approved with clarification** (the maintainer's revision-1 notes, resolved in revision 2), **Approved as revised** (rewritten in revision 2, then approved).

| ID | Decision | Status |
| --- | --- | --- |
| **M3-D1** | No `FileRef.gzipBytes` in v0.1. `formatVersion` stays 1, unchanged. Remove client `maxIndexTransferBytes`. The compressed budget stays a build-time gate. (section 5) | Approved |
| **M3-D1b** | Document that readers ignore unknown keys in `FileRef` and at the manifest top level, while settings sections stay exact. Add a core **test** (no core code change). | Approved |
| **M3-D2** | **Runtime-owned errors.** Core `ErrorCode` and `YourSearchError` are unchanged. `runtime-browser` defines `SearchClientError` with `ClientErrorCode` (section 3) for fetch, size, integrity, Worker, cancellation, and unexpected failures. Core-raised errors stay `YourSearchError` and are re-created as the caller's `YourSearchError` at the executor boundary. `SearchClientError` does **not** extend `YourSearchError` (section 7.0 explains why that isn't possible without changing core, and why it isn't needed). | Approved as revised (with section 14 T1) |
| **M3-D3** | Artifacts resolve against the manifest's final response URL. Every response must have the origin of the configured manifest URL, otherwise `INDEX_FETCH_FAILED` (not retryable). A cross-origin manifest is allowed with CORS. | Approved |
| **M3-D4** | `crypto.subtle` SHA-256; `integrity: 'unavailable'` in insecure contexts; exact byte length always enforced; no JS SHA-256; no `'skip'`. | Approved |
| **M3-D5** | Transient chunk network failure: only that request rejects, the client stays `ready`. Chunk 404/410, size or hash mismatch, or a malformed chunk **invalidates the generation**: `ready -> error` (retryable), with every outstanding request settled as specified in **section 7.5**. No automatic reload. | Approved with clarification (section 7.5; section 14 T6) |
| **M3-D6** | Fallback only for Worker-specific failures; coded loading errors go to `error`; a crash after `ready` gives `error`/`WORKER_FAILED`; optional `fallback` field in the ready state. The full lifecycle contract is in **section 6.5**. No startup timeout unless T-W6/T-W7 show a browser that fires no `error` event. | Approved with clarification (section 6.5; section 14 T2, T3) |
| **M3-D7** | Per-lane (`search`, `suggest`) strict latest-wins, one engine slot, no cancel message; a caller's signal rejects immediately. | Approved |
| **M3-D8** | **Protocol v1.** Main->Worker: `init`, `search`, `suggest`. Worker->main: `hello`, `progress`, `ready`, `released`, `result`, `error`. `ready` is explicit and the only readiness signal. No `preload`, `dispose`, or `cancel` messages. `ready` and `result` carry `buildId`, validated against the current generation (revision 3, section 6.3). | Approved as revised (`ready` restored; `buildId` added in revision 3) |
| **M3-D9** | Standalone self-contained `worker.js` (esbuild), created by default from `new URL('./worker.js', import.meta.url)`. The main-thread fallback is loaded by dynamic `import()` of a code-split chunk. Standalone client build for no-bundler pages. | Approved |
| **M3-D10** | Public API reductions (section 3); `preload()` never rejects; `fallback` field. | Approved |
| **M3-D11** | Budgets, gzip bytes: **standalone Worker <= 20,000**; **main-thread fallback including the engine code <= 20,000**; **main client entry <= 6,000 (provisional)**. One script and identical minification and gzip settings locally and in CI. Raw and gzip sizes reported separately. The first working build is measured before the client budget is finalized; an overrun is reported, never absorbed by raising a budget. (section 10) | Approved as revised (with section 14 T4, T5). **Amended 2026-12-11:** Worker 22,000, fallback 21,500, client initial 6,750 (see "Clarifications and Amendments") |
| **M3-D12** | Add `esbuild` and `@playwright/test` (exact pins, at least 7 days old), an in-house fault-injecting server, and a Playwright job on `ubuntu-latest` (3 browsers) plus a bundle-size step in the partial CI tier. | Approved (applied only in S7, S8, S11) |
| **M3-D13** | Parity: full `SearchResponse` equality across Node, main thread, and Worker. | Approved |
| **M3-D14** | Load-phase User Timing marks only; no public debug hook until M5. | Approved |
| **M3-D15** | `examples/basic`: no bundler; `tsc`; standalone runtime files; CLI-built index; plain static server. | Approved |
| **M3-D16** | Manifest always `cache: 'no-cache'`; artifacts that failed checks are refetched with `cache: 'reload'` on retry; browser manifest cap 1 MiB. | Approved |

---

## 5. Manifest Compatibility (M3-D1, Approved)

Unchanged from revision 1, summarized here. Full reasoning is in revision 1's section 5.

- **[E]** `FileRef` is `{ path, bytes, sha256 }`. Current readers tolerate (and keep) extra keys there.
- **[E]** The compressed budget is enforced at build time (gzip level 6, failure above 5 MiB) and reported in the publication report.
- **[N]** A build-time gzip number is a hypothesis about the host. The host may use brotli, another gzip level, or no compression. It cannot bound the actual transfer; the raw limit is the real safety bound.
- **[N]** Gzip output length has not been shown to be identical across x64 and arm64 or across Node 22 and 24. Putting it in the manifest would make `buildId` depend on it.
- **Approved outcome:** no format change, `formatVersion` 1. Client enforces `maxIndexRawBytes` from the declared sizes before download and the exact sizes during download. Observed transfer size is an M5 benchmark metric only. The unknown-key forward-compatibility rule is documented and tested (M3-D1b).

---

## 6. Worker and Cancellation Design

### 6.1 What cancellation can and cannot do

**[E]** Inside `search()`, everything CPU-heavy runs **synchronously** between the entry check and the pre-hydration check. An `AbortSignal` can only be observed after the current task yields. Inside the Worker, a message is not even delivered until the running task finishes or awaits something that yields to the event loop. Cached chunks resolve through microtasks, which do not let message events run.

| Guarantee | Holds? |
| --- | --- |
| A superseded request that has **not started** never reaches the engine | **Yes**: dropped by the main-thread scheduler |
| The caller's promise settles promptly (`ABORTED`) when its signal aborts | **Yes**: rejected on the main thread immediately; a late result is discarded |
| A **started** engine query stops early | **No.** It runs to completion (bounded by the query caps, SECURITY section 3.3) |
| A slow chunk fetch for a stale request delays the next query | **No**: the engine slot is released after the synchronous phase (section 6.2) |
| Chunk fetches of cancelled requests are aborted | **No, deliberately.** They may be shared and they warm the cache. Only `destroy()` or invalidation aborts fetches. |

**[N] Caller signals are not forwarded into core.** The scheduler owns cancellation entirely, so core's own `ABORTED` never reaches a client caller. Every cancellation the caller sees is a `SearchClientError('ABORTED')` (section 14 T1).

### 6.2 Scheduler (M3-D7, Approved)

- **One engine slot per client.** One thread runs the engine.
- **Two lanes:** `search` and `suggest`, so `search(q)` and `suggest(q)` from one keystroke don't supersede each other.
- Each lane holds **at most one pending request**. A new request replaces the pending one in its lane (`ABORTED`). When the slot is free, the oldest pending request across lanes is dispatched (FIFO).
- **Strict latest-wins:** a dispatched request superseded in its lane settles as `ABORTED`, and its result is discarded. No out-of-order results within a lane. Two independent search surfaces should use two clients.
- **Releasing the slot:** calling `index.search()` runs synchronously up to the first pending `await` (hydration), so when the call returns its promise, the engine phase is over. The host then posts `released`, or frees the slot directly on the main thread. `suggest` finishes synchronously. T-L9 pins this structural assumption; if core changes, scheduling gets less efficient but stays correct.
- **[N] A `result` or `error` for a request implies its release.** If `released` hasn't been seen for that id, the slot is freed anyway (robust against reordering bugs; section 6.5).
- **[N] Every dispatched request is tagged with the generation** (load attempt) it was dispatched to (section 7.5).

### 6.3 Protocol v1 (M3-D8, Approved with `ready` restored)

```ts
const PROTOCOL_VERSION = 1;

// main -> worker (sent only after a compatible hello)
type ToWorker =
  | { v: 1; type: 'init'; manifestUrl: string /* absolute */;
      limits: { maxIndexRawBytes: number; docStoreCacheBytes: number }; reloadPaths: string[] /* M3-D16 */ }
  | { v: 1; type: 'search'; id: number; request: SearchRequest }
  | { v: 1; type: 'suggest'; id: number; request: SuggestRequest };

// worker -> main
type FromWorker =
  | { v: 1; type: 'hello'; protocol: number; runtime: string /* build constant */ }
  | { v: 1; type: 'progress'; loadedBytes: number; totalBytes: number | null }
  | { v: 1; type: 'ready'; integrity: 'verified' | 'unavailable';
      buildId: string /* manifest buildId of this generation (rev 3) */ }  // the ONLY readiness signal
  | { v: 1; type: 'released'; id: number }
  | { v: 1; type: 'result'; id: number;
      buildId: string /* envelope, rev 3 */; result: SearchResponse | SuggestResponse /* core types, unchanged */ }
  | { v: 1; type: 'error'; id: number | null /* null = init */; error: SerializedError; generationLost: boolean };

type SerializedError =
  | { origin: 'core'; code: ErrorCode; message: string }                         // re-created as YourSearchError
  | { origin: 'client'; code: ClientErrorCode; message: string; retryable: boolean } // re-created as SearchClientError
  | { origin: 'unexpected'; name: string; message: string };                      // see section 7.0 and section 6.5
```

- **Correlation:** monotonically increasing integer `id`s per client. The main side tracks each id's *executor* state (`dispatched -> released -> completed`) separately from the *caller's* settlement, which is what lets it tell an expected late message from a protocol violation (section 6.5).
- **Readiness:** the client enters `ready` only on a valid `ready` message answering the current `init`. `progress` never implies readiness, even at `loadedBytes === totalBytes`.
- **Build identity (revision 3).** Each generation records `generationBuildId`, taken from its `ready` message (Worker path) or directly from the host's parsed manifest (main-thread path). The host sets both `ready.buildId` and `result.buildId` from `manifest.buildId`, the value `parseManifest` returned and validated. Main validates as follows:
  - **V1:** `ready.buildId` must be a 64-character lowercase hex string (the format `parseManifest` enforces).
  - **V2:** `result.buildId` (the envelope) must equal the `generationBuildId` of the generation the request was dispatched to.
  - **V3:** `result.result.buildId` (core's response field) must equal the envelope `buildId`.
  - **V4:** these checks run at the single delivery point (section 7.5), after the generation-validity check and before the caller's promise resolves.

  A failure is a protocol violation (section 6.5 L15, L16). On the main-thread path there is no envelope: V2 and V3 collapse into "the response's `buildId` equals `generationBuildId`", and a mismatch there can only be a defect, reported as `INTERNAL_ERROR` for that request. Responses reaching callers therefore always carry the `buildId` of the generation that produced them, which T-M1 and T-P2 assert.
- **Version handshake:** the Worker posts `hello` when its module evaluates. `init` is sent only after a compatible `hello`, so an incompatible Worker never starts fetching. A different `protocol` or `runtime` falls back with `'mismatch'`.
- **Why no `cancel`:** by section 6.1 it could only be observed after hydration has yielded. **Why no `dispose`:** `terminate()` frees everything and can't be ignored.
- **Relative URLs** are resolved against `document.baseURI` before `init` (a Worker resolves against its own script URL).
- **Fresh Worker per load attempt:** a retry terminates the old Worker and starts a new one.

### 6.4 Bundling and creation (M3-D9, Approved)

| Output | Built by | Contents | Use |
| --- | --- | --- | --- |
| `dist/index.js` (+ `.d.ts`) | `tsc -b` | client, scheduler, protocol, errors, state; dynamic `import('./local-executor.js')` | Bundler users |
| `dist/local-executor.js` | `tsc -b` | main-thread host (imports `@yoursearch/core`) | Code-split fallback chunk |
| `dist/worker.js` | esbuild | worker entry + host + core + MiniSearch, **no bare imports** | Default Worker via `new URL('./worker.js', import.meta.url)`; exported as `./worker` |
| `dist/standalone/client.js` + fallback chunk | esbuild (splitting) | client with core inlined only in the lazy chunk | No-bundler pages (`examples/basic`) |

- **Correction needed (ARCHITECTURE section 3.6):** `new URL('@yoursearch/runtime-browser/worker', import.meta.url)` uses a bare specifier that browsers and Vite don't resolve. The library creates the Worker itself from a relative URL; custom construction goes through the `worker` factory.
- **Bundler caveat to verify (R2):** Vite *dev* pre-bundling breaks `new URL(..., import.meta.url)` inside dependencies unless the package is excluded from `optimizeDeps`. Documented in M3, relevant to M4.

### 6.5 Worker Lifecycle Contract [N] (clarifies M3-D6)

**Guards that apply to every Worker message:**

1. **Ownership.** Each Worker belongs to exactly one load attempt. On `destroy()`, on fallback, or when an attempt ends (error, invalidation, retry), the executor removes its `message`, `messageerror`, and `error` listeners **before** calling `terminate()`. Every handler also checks `!disposed && worker === currentWorker` first, so an event that was already queued is still ignored.
2. **Validation.** A message must be an object with `v === 1`, a known `type`, and fields of the expected types. A `result` must match its request's kind (`results` array for search, `suggestions` array for suggest), and its envelope `buildId` must pass V2 and V3 (section 6.3). A `ready` must pass V1. Deep validation of every result field is not done; the Worker runs our own code under the version handshake.
3. **Fail closed** (section 14 T2). Anything that fails validation, or arrives in a state where it cannot legitimately arrive, is a **protocol violation**. Before `ready` it is treated as a Worker startup failure (fallback `'failed'`, load restarted on the main thread). After `ready` it is fatal (`WORKER_FAILED`, section 7.5 settlement).

**Contract:**

| # | Situation | Behaviour |
| --- | --- | --- |
| L1 | `hello`, compatible | Send `init`. State stays `loading`. |
| L2 | `hello`, incompatible `protocol`/`runtime` | Terminate. Fallback `'mismatch'`. |
| L3 | **`hello` sent, `ready` never arrives** (the load is still running or has stalled, with or without `progress`) | **No timeout.** The state stays `loading` with the last reported progress. The same stall can happen on the main thread (a hung fetch), so it is not Worker-specific. `destroy()` always cleans up (listeners removed, Worker terminated, connection closed). A no-progress timeout is left as an open trade-off (section 14 T3) and is not added without evidence. |
| L4 | Uncaught `error` event, `messageerror`, or `error` with `origin: 'unexpected'` **after `hello`, before `ready`** | Terminate. Fallback `'failed'`. Restart the load on the main thread. |
| L5 | Coded `error` (`origin: 'core'` or `'client'`) for `init` | Terminate. `error` state with that code. **No** main-thread attempt. |
| L6 | Valid `ready` answering the current `init` (passes V1) | `ready` state with `execution: 'worker'` and the reported `integrity`. Its `buildId` becomes this generation's `generationBuildId`. |
| L7 | **Unexpected or duplicate `ready`:** before `hello`, without a pending `init`, or a second `ready` | Protocol violation: fallback `'failed'` if the client isn't `ready` yet; `WORKER_FAILED` if it is. A duplicate `ready` never changes `integrity` or re-notifies listeners. |
| L8 | **Crash after `ready`:** uncaught `error` event or `messageerror` | Fatal. Listeners removed, Worker terminated, every outstanding and queued request rejects with `WORKER_FAILED` (retryable), state `error`/`WORKER_FAILED`. A retry starts a fresh Worker (the Worker path is tried again). |
| L9 | **`ready` (or any message) after `destroy()`** | Ignored: listeners are already removed and the ownership guard drops queued events. No state change, no listener call, no exception. |
| L10 | **Late `result`/`error` for a superseded or caller-aborted request** (executor state `dispatched` or `released`) | Expected. Dropped silently; the caller was settled with `ABORTED` earlier. If `released` hadn't arrived yet, the message frees the slot (section 6.2). |
| L11 | `released` for a superseded request | Processed: frees the slot. |
| L12 | `result`/`error` for an id that is already `completed`, or for an id never issued; `released` twice; `progress` after `ready`; decreasing `progress` | Protocol violation (rule 3). |
| L13 | Unknown `type`, `v !== 1`, non-object data, missing or wrongly typed fields, a `result` whose kind doesn't match its request | Protocol violation (rule 3). |
| L14 | Malformed message from main to Worker (only possible through a bug) | The Worker throws, so main sees L4 or L8. |
| L15 *(rev 3)* | `ready` with a missing or malformed `buildId` (fails V1) | Protocol violation before `ready`: fallback `'failed'`, load restarted on the main thread. |
| L16 *(rev 3)* | `result` whose envelope `buildId` differs from the generation's `generationBuildId` (V2), or from `result.result.buildId` (V3) | Protocol violation after `ready`: `WORKER_FAILED`, with every outstanding request settled as in section 7.5. The mismatched result never reaches a caller. |

**Startup timeout (evidence-driven, unchanged):** no timeout between creation and `hello`. T-W6 and T-W7 check in all three engines that a failed Worker script fires an `error` event. If one doesn't, a fixed internal `hello` timeout is proposed with that evidence. L3 (`hello` without `ready`) is deliberately **not** timed: loading 25 MiB on a slow connection legitimately takes minutes.

---

## 7. Error and Retry Model

### 7.0 Error ownership (M3-D2, revised) [N][A]

**Rule.** `YourSearchError` means *core raised it*. `SearchClientError` means *the browser client raised it*. A rejection from the client is always one of the two:

| Raised by | Class | Codes | Examples |
| --- | --- | --- | --- |
| Core: `parseManifest`, `parseSerializedPartition`, `openIndex`, query validation, hydration checks | `YourSearchError` (the caller's copy) | `INDEX_FORMAT_UNSUPPORTED`, `ANALYZER_MISMATCH`, `QUERY_INVALID`, `DOCSTORE_INVALID` | Unsupported `formatVersion`; bad `limit` |
| The client: fetch, origin rule, size limits, integrity, Worker lifecycle, scheduling | `SearchClientError` | `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED` | 404, hash mismatch, superseded search |
| An exception that is neither (a defect) | `SearchClientError('INTERNAL_ERROR')`, retryable, original `name` and `message` in the message, `cause` kept on the main-thread path | `INTERNAL_ERROR` | `TypeError` from a bug |

**The runtime never constructs a core code.** Core already maps malformed index data to `INDEX_FORMAT_UNSUPPORTED` itself (section 1). Runtime-detected conditions get runtime codes: invalid UTF-8 in a verified-length artifact and malformed chunk JSON are `INDEX_INTEGRITY_FAILED` (the content isn't what a build writes). A multi-partition manifest is left to core's `openIndex`, with no runtime pre-check that would duplicate core's rule. The cost is downloading an index that will be rejected, which only happens if a future multi-partition index meets this runtime.

**Re-creation at the boundary**, in both execution modes:

- `origin: 'core'` becomes `new YourSearchError(code, message)` using the **caller's** `@yoursearch/core` import, so `instanceof YourSearchError` holds even when the fallback chunk carries its own copy of core. The code is checked against a runtime list of core codes, declared in `runtime-browser` with `satisfies readonly ErrorCode[]`, so it is type-checked against core without changing core. The message is serialized without the `CODE: ` prefix that the constructor adds, so it isn't doubled (T-ER5).
- `origin: 'client'` becomes `SearchClientError` with the same `code`, `message`, and `retryable`.
- `origin: 'unexpected'` becomes `INTERNAL_ERROR` for requests. During `init` in a Worker it triggers fallback instead (L4).

**Why `SearchClientError` does not extend `YourSearchError`.** `YourSearchError.code` is declared `readonly code: ErrorCode`, and its constructor accepts only `ErrorCode`. A TypeScript subclass cannot widen an inherited property's type, so a subclass with codes outside `ErrorCode` would need either a core change (for example, making `YourSearchError` generic over its code type) or unsafe casts that leave `instanceof YourSearchError` true for codes that `ErrorCode` says can't exist. Both would make core responsible for browser semantics, which the maintainer has ruled out. Nothing requires a single hierarchy anyway:

- Callers handle errors by `code`. Both classes have `name`, `code`, and `message`, and every code name is unique across the two sets except `ABORTED` (section 14 T1).
- A UI that wants "any YourSearch error" checks `err instanceof YourSearchError || err instanceof SearchClientError`.
- No helper is added (no speculative API). M4 can propose one if the controller needs it.

**Core stays unchanged in M3.** The only core edit is the M3-D1b **test**. The comment in `core/src/errors.ts` ("Runtime codes ... belong to the browser runtime and are added with it (M3)") is already consistent with this decision and stays as it is.

### 7.1 Load lifecycle, per stage [N], building on [D] section 3.6, section 6.5, SECURITY section 2.7

Every attempt owns one `AbortController`. Every failure path aborts in-flight fetches, drops buffers, clears the document store, terminates the Worker (Worker path), settles waiting calls (section 7.5), and only then publishes the `error` state.

| # | Stage | Failure | Error | Retryable |
| --- | --- | --- | --- | --- |
| 0 | `createSearchClient` | `manifestUrl` not parseable, or scheme not `http(s)` | `TypeError` thrown synchronously (programming error, not a state) | - |
| 1 | Fetch manifest (`cache: 'no-cache'`, `credentials: 'same-origin'`) | Network error, CORS failure, non-2xx | client `INDEX_FETCH_FAILED` | yes |
| 1 | | Final URL on another origin (redirect) | client `INDEX_FETCH_FAILED` | **no** |
| 1 | | Body > 1 MiB (streamed count) | client `INDEX_TOO_LARGE` | no |
| 2 | `JSON.parse` of the manifest | Syntax error (truncated mid-deploy, or an HTML fallback page served with 200) | client `INDEX_FETCH_FAILED`, message names the likely causes | yes |
| 2 | `parseManifest` | Structure, `format`, `formatVersion`, engine version | core `INDEX_FORMAT_UNSUPPORTED` | no |
| 2 | | Analyzer id, version, or fingerprint | core `ANALYZER_MISMATCH` | no |
| 3 | Resolve artifact URLs | Origin or directory differs (unreachable after `parseManifest`'s name rule; kept as an assertion) | client `INDEX_FETCH_FAILED` | no |
| 4 | Declared sizes | Sum of index `bytes` > `maxIndexRawBytes` | client `INDEX_TOO_LARGE`, **before any artifact request** | no |
| 5 | Stream the index into a buffer pre-allocated at the declared size | Network error mid-stream | client `INDEX_FETCH_FAILED` | yes |
| 5 | | **More bytes than declared**: abort at the first excess chunk | client `INDEX_INTEGRITY_FAILED` | yes |
| 5 | | Fewer bytes than declared at the end of the stream | client `INDEX_INTEGRITY_FAILED` | yes |
| 5 | | Final URL on another origin | client `INDEX_FETCH_FAILED` | no |
| 6 | SHA-256 | Mismatch | client `INDEX_INTEGRITY_FAILED`; the path joins `reloadPaths` for the next attempt | yes |
| 6 | | `crypto.subtle` missing (insecure context) | Not an error: `integrity: 'unavailable'` (length is still exact) | - |
| 7 | `TextDecoder` (fatal) | Invalid UTF-8 | client `INDEX_INTEGRITY_FAILED` | yes |
| 7 | `parseSerializedPartition` | Bad JSON, wrong partition format or version | core `INDEX_FORMAT_UNSUPPORTED` | no |
| 8 | `openIndex` | Malformed engine data, dictionary, partition data; more than one partition | core `INDEX_FORMAT_UNSUPPORTED` / `ANALYZER_MISMATCH` (already wrapped by core, section 1) | no |
| - | Any stage | Exception that is neither error class | Worker: fallback (L4). Main thread: client `INTERNAL_ERROR` | yes |
| 9 | Ready | - | `ready` | - |

Notes:

- **Streamed versus declared limit.** The declared size is checked against the limit first (stage 4) and the stream is cut at the declared size (stage 5), so the streamed count can never exceed the limit. The roadmap's "streamed over-budget" test means "the server sends more than declared", which aborts early as an integrity failure.
- **Memory.** The buffer reference is dropped right after decoding, so it is released before `openIndex`.

### 7.2 Request-time errors

| Situation | Caller sees | Client state |
| --- | --- | --- |
| Invalid request | core `QUERY_INVALID` | unchanged |
| Superseded, caller-aborted, or destroyed | client `ABORTED` | unchanged (destroy: frozen) |
| Chunk network error | client `INDEX_FETCH_FAILED`, retryable | stays `ready` (M3-D5) |
| Chunk 404/410, size or hash mismatch, invalid UTF-8, malformed chunk JSON | client `INDEX_FETCH_FAILED` (404/410) or `INDEX_INTEGRITY_FAILED`, retryable | **generation invalidated**: `ready -> error`, section 7.5 |
| Chunk lacks a document the index points to | core `DOCSTORE_INVALID` | stays `ready` (cannot happen with verified hashes; possible with `'unavailable'`) |
| Worker crash or protocol violation after `ready` | client `WORKER_FAILED`, retryable | `error`, section 7.5 |
| Unexpected exception during a query | client `INTERNAL_ERROR` | unchanged |

### 7.3 Retry semantics

- **[D]** No automatic retries, backoff, or circuit breakers. A retry is `preload()` in a retryable `error`. It always starts from a fresh manifest fetch, a new generation, and (Worker path) a fresh Worker.
- **[N]** The manifest is always fetched with `cache: 'no-cache'`. Artifacts that previously failed size or hash checks are fetched with `cache: 'reload'`. Hosts with fixed CDN TTLs on the manifest (GitHub Pages) may return the old manifest for up to that TTL; this is documented per host (Q17).

### 7.4 Main-thread fallback triggers (M3-D6, Approved with clarification)

| Failure | Outcome |
| --- | --- |
| `worker: false` | Main thread by choice (no `fallback` field) |
| `typeof Worker === 'undefined'` | Fallback `'unsupported'` |
| `new Worker()` throws (CSP in engines that throw synchronously, cross-origin script URL) | Fallback `'blocked'` |
| `error` event before `hello` (script 404, wrong MIME type, syntax error, CSP reported asynchronously) | Fallback `'failed'` |
| Incompatible `hello` | Fallback `'mismatch'` (L2) |
| Crash, `messageerror`, unexpected-origin error, or protocol violation **after `hello`, before `ready`** | Fallback `'failed'`, load restarted on the main thread (L4, L7, L12, L13) |
| Coded loading error from the Worker | **No fallback.** `error` state (L5) |
| Crash or protocol violation after `ready` | `error`/`WORKER_FAILED`, retryable (L7, L8, L12, L13) |

### 7.5 Generation invalidation and settlement (M3-D5 clarification) [N]

**Generation** means one load attempt: one manifest, one opened index, one document-store cache, and on the Worker path one Worker. The main side numbers attempts `g = 1, 2, ...`. Every dispatched request is tagged with the `g` it was dispatched to. A retry always creates generation `g + 1`; artifacts or cache entries from `g` are never reused, even when the `buildId` is the same.

**Invalidating events:** a chunk 404/410, a chunk size or SHA-256 mismatch, invalid UTF-8 or malformed JSON in a chunk (the M3-D5 generation-loss signals), and `WORKER_FAILED` (L8 and post-ready protocol violations). Transient network errors don't invalidate anything.

**Host side (Worker or main thread), at the moment it detects an invalidating chunk failure:**

1. It records `invalid = E` **synchronously, before** settling the request that hit the failure.
2. From then on it produces **no results**. Any request that completes afterwards is reported as error `E` with `generationLost: true`. New requests are rejected with `E` without running. Further `getChunk` calls reject with `E`. In-flight chunk fetches are aborted.
3. The triggering request is reported as error `E` with `generationLost: true`.

**Main side, when it processes the first `generationLost: true` or a `WORKER_FAILED` condition for the current generation `g`:**

1. Mark `g` invalid and store `E`.
2. Settle **every** outstanding caller promise tagged `g` (searches and suggestions, dispatched or released, regardless of lane) by rejecting with `E`. That includes **suggestions**, although they don't read chunks: they come from the same, now-invalid generation.
3. Reject every **queued** (not yet dispatched) request with `E`. They would otherwise have run on `g`.
4. Worker path: remove the listeners and terminate the Worker. Main thread: drop the host reference, abort its controller, clear its document store.
5. Publish `ready -> error` with `{ code: E.code, message: E.message, retryable: true }`. From now on, new calls reject with the stored error until `preload()` starts generation `g + 1` (existing rule).

**The guarantee, and where it is enforced.** A caller's promise can only resolve at **one place on the main thread**, and that place checks three things: the caller hasn't been settled yet, the request's generation is the **current, valid** one, and the response's `buildId` matches that generation (V2-V4, section 6.3; revision 3). Once the main side has processed an invalidation, no result from that generation can reach any caller.

**Ordering.** Messages from one Worker arrive in the order they were posted. A result the Worker posted **before** it detected the failure was computed entirely from verified data of a generation that was still valid at the time. It is delivered before the invalidation is processed, and that is correct. Anything the Worker completes **after** detection is converted to `E` by host rule 2, and anything that still slips through is dropped by the main-side check. On the main-thread path, the host flag and the delivery check give the same order.

**Error choice (section 14 T6):** the other outstanding requests reject with the **same error `E`** (same code and message, which names the failing chunk). That matches the existing rule that calls in the `error` state reject with the stored error. `ABORTED` would let a UI swallow the failure silently.

---

## 8. Document-Store Caching Design (M3-D5-related, Approved)

Unchanged from revision 1 except for the generation rules.

| Aspect | Design |
| --- | --- |
| Location | Inside the host, next to core's `DocStoreReader` calls; one cache per generation |
| Key | Chunk index (one partition in v0.1) |
| Accounting | `FileRef.bytes` (raw JSON bytes): deterministic and known before fetching; a proxy for memory |
| Budget | `docStoreCacheBytes`, default 8 MiB; `0` keeps only pinned chunks and in-flight dedupe |
| Eviction | After each insert or unpin, evict **unpinned** entries in least-recently-used order until within budget or only pinned entries remain |
| Pinning | Chunks of the most recent search completed by the host. Pinned chunks may push the total over budget (worst case 50 x 1 MiB); the budget binds unpinned entries only, and the docs say so. |
| Chunk larger than budget | Served for the request (core holds the array by reference); retained only while pinned |
| Concurrent requests | One shared fetch promise per chunk |
| Transient failure | Removed from the in-flight map, never cached, every waiter gets the same error, the next request refetches |
| Generation-loss failure | The host is invalidated (section 7.5); the whole cache is discarded with the generation |
| Verification | Exact size while streaming, SHA-256, fatal UTF-8 decode, `JSON.parse`, "array of objects with a string `id`" |
| Disposal | Aborts chunk fetches, rejects waiters with `ABORTED`, clears both maps |
| Determinism | Eviction never affects results; T-K8 checks budgets 0, 8 MiB, and unbounded, cold and warm |

---

## 9. Detailed Testing Matrix

**Tools.** **V** = Vitest in Node (every CI OS and Node version), using Node's `fetch`, `Response`, `ReadableStream`, `crypto.subtle`, `TextDecoder`, `MessageChannel`, and `AbortController`. No jsdom (TD-13). The Worker side is connected through a `MessageChannel`, and a **scriptable fake Worker** drives the lifecycle cases. **P** = Playwright in Chromium, Firefox, and WebKit against the in-house fault-injecting static server (scenario paths; per-file status, headers, body variants, delays, mid-test deploy swap; request log).

New in revision 2: **section 9.11 Worker lifecycle**, **section 9.12 Generation invalidation**, **section 9.13 Error ownership**. Changed rows are marked *(rev 2)*.

### 9.1 Manifest and versions

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-M1 *(rev 3)* | Valid manifest from the fixture build | `ready`. Every search and suggest response carries the manifest's `buildId`, in both execution modes. On the Worker path, the `ready` and `result` envelopes carry the same value. | V, P |
| T-M2 | `formatVersion: 2` | core `INDEX_FORMAT_UNSUPPORTED`, not retryable, **zero artifact requests** | V, P |
| T-M3 | Engine `serializationVersion` mismatch | core `INDEX_FORMAT_UNSUPPORTED` | V |
| T-M4 | Analyzer version or fingerprint mismatch | core `ANALYZER_MISMATCH` | V |
| T-M5 | Manifest body is invalid JSON or an HTML page with 200 | client `INDEX_FETCH_FAILED`, retryable | V, P |
| T-M6 | Manifest over 1 MiB (streamed) | client `INDEX_TOO_LARGE` | V |
| T-M7 | Unknown keys in `FileRef` and at the top level | Accepted (M3-D1b) | V (core test) |
| T-M8 | Manifest 404, 500, connection reset | client `INDEX_FETCH_FAILED`, retryable | V, P |
| T-M9 *(rev 2)* | Two partitions | core `INDEX_FORMAT_UNSUPPORTED` from `openIndex` (no runtime pre-check) | V |

### 9.2 URLs and origin

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-O1 | Relative `manifestUrl` | Resolved against `document.baseURI`, also on the Worker path | P |
| T-O2 | Artifact path with `/`, `:`, or `..` | core `INDEX_FORMAT_UNSUPPORTED` | V |
| T-O3 | Manifest redirected within its origin to another directory | Artifacts resolved against the final URL, `ready` | P |
| T-O4 | Manifest redirected cross-origin | client `INDEX_FETCH_FAILED`, not retryable | P |
| T-O5 | Artifact redirected cross-origin | client `INDEX_FETCH_FAILED`, not retryable | P |
| T-O6 | Cross-origin manifest (second port) with CORS | `ready`; every request goes to that origin | P |
| T-O7 | `manifestUrl` with `data:`, `javascript:`, `file:`, or unparseable | `TypeError` from `createSearchClient` | V |

### 9.3 Size limits

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-S1 | Declared index bytes > `maxIndexRawBytes` | client `INDEX_TOO_LARGE`, **no index request** in the log | V, P |
| T-S2 | Server sends more bytes than declared | Aborted at the first excess chunk, client `INDEX_INTEGRITY_FAILED` | V, P |
| T-S3 | Server sends fewer bytes, or closes early | client `INDEX_INTEGRITY_FAILED` or `INDEX_FETCH_FAILED` | V, P |
| T-S4 | `Content-Encoding: gzip` | Limits count decoded bytes; `ready` | P |
| T-S5 | `Content-Length` too large, too small, or absent | Ignored; the decoded count decides | P |
| T-S6 | Option raised or lowered | A larger index loads only with a raised limit | V |
| T-S7 | Chunk larger than declared | Generation invalidated (section 9.12) | V |

### 9.4 Integrity

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-I1 | Index with the same length, corrupted | client `INDEX_INTEGRITY_FAILED`, retryable | V, P |
| T-I2 | Corrupted chunk | Generation invalidated (section 9.12) | V, P |
| T-I3 | No `crypto.subtle` | `integrity: 'unavailable'`, exact length still enforced | V; P Chromium on an insecure origin |
| T-I4 | Corrupt index served once with `immutable`, then correct | The retry uses `cache: 'reload'` and reaches `ready` | P |
| T-I5 *(rev 2)* | Verified-length artifact with invalid UTF-8 | client `INDEX_INTEGRITY_FAILED` | V |

### 9.5 Network errors, retry, state

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-R1 | Network failure, then `preload()` | `loading -> error -> loading -> ready` | V, P |
| T-R2 | `preload()` in a non-retryable error | No request, state unchanged | V |
| T-R3 | `search()` in `error` | Rejects with the stored error, no loading starts | V |
| T-R4 | Retry | The manifest request revalidates (`no-cache`) | P |
| T-R5 | Concurrent `preload()` calls | One attempt | V |
| T-R6 | Searches issued during `loading` | Resolve after `ready`, or reject with the load error | V |
| T-R7 | After a failure | No further requests within a fixed observation window | P |
| T-C1 | Every `ClientState` transition, including `ready -> error` (generation loss, Worker failure) | Exact sequence observed by `subscribe` | V, plus one P per mode |
| T-C2 | `subscribe`: unsubscribe; a throwing listener; after `destroy()` | Others still notified; nothing after destroy | V |
| T-C3 | `preload: 'none' \| 'eager' \| 'idle'` | Request timing per strategy; idle fallback in WebKit | V, P |

### 9.6 Mid-deployment changes

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-D1 | New manifest live, its index not uploaded yet | 404; after upload, retry gives `ready` with the new `buildId` | P |
| T-D2 | Old manifest cached, old artifacts deleted | 404; the retry fetches the new manifest | P |
| T-D3 *(rev 2)* | `ready` on build N; deploy N+1 deletes N's chunks | Uncached chunk 404 invalidates N (section 9.12); retry gives N+1; **no response with N's `buildId` after the invalidation** | P |
| T-D4 | `ready` on N; N+1 deployed, N's files kept | Keeps serving N; every response carries N's `buildId` | P |
| T-D5 | Manifest truncated by a partial upload | client `INDEX_FETCH_FAILED`, retryable | V |

### 9.7 Worker, CSP, fallback

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-W1 | Default | `execution: 'worker'` | P |
| T-W2 | `worker: false` | `'main-thread'`, no `fallback` | V, P |
| T-W3 | `Worker` deleted by an init script | Fallback `'unsupported'` | P |
| T-W4 | Page CSP `worker-src 'none'` | Fallback; identical results | P |
| T-W5 | Strict CSP `script-src 'self'; worker-src 'self'; connect-src 'self'` | Worker path; zero `securitypolicyviolation` events | P |
| T-W6 | Worker script 404 | Fallback in all three engines. **Evidence for the startup-timeout decision.** | P |
| T-W7 | Worker script throws during evaluation | Fallback. **Same evidence.** | P |
| T-W8 | Stale Worker (`hello` with another version) | Fallback `'mismatch'`; `init` never sent | V, P |
| T-W9 | Coded loading error in the Worker | `error`; one index request (no main-thread repeat) | P |
| T-W10 | Unexpected exception in the Worker during init | Fallback; load restarted on the main thread | V, P |
| T-W11 | Crash after `ready` | See T-WL2 | P |
| T-W12 *(rev 2)* | Malformed or unknown messages | Protocol violation per section 6.5 (was: ignored) | V (see T-WL6) |
| T-W13 | Core error round trip | Same `code` and `message`; `instanceof YourSearchError` holds for the caller in both modes | V, P |

### 9.8 Latest-wins, cancellation, disposal

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-L1 | 20 searches while the slot is busy | Only the in-flight and the last execute; 18 client `ABORTED` | V, P |
| T-L2 | In-flight search superseded | client `ABORTED`, result discarded | V |
| T-L3 | `search(q)` + `suggest(q)` | Both resolve | V |
| T-L4 | Signal aborted before dispatch | client `ABORTED`, never dispatched | V |
| T-L5 | Signal aborted in flight | Rejects at once; late result discarded | V, P |
| T-L6 | Signal already aborted | Rejects without dispatching | V |
| T-L7 | Slow chunk for request A, then request B | B's engine phase is not delayed by A's hydration | V, P |
| T-L8 | Per-lane ordering | Never out of order | V |
| T-L9 | Core structure assumption | `index.search()` returns only after the engine phase | V |
| T-X1 | `destroy()` while loading | Fetches aborted, Worker terminated, waiters `ABORTED`, no notifications | V, P |
| T-X2 | `destroy()` while ready with work in flight | `ABORTED`; later calls `ABORTED`; idempotent | V |
| T-X3 | `destroy()` with an `'idle'` preload pending | Timer cancelled, no requests | V |
| T-X4 | After `destroy()` | `page.workers()` is empty | P |

### 9.9 Document store

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-K1 | Concurrent requests for one chunk | One fetch | V, P |
| T-K2 | LRU order under pressure | Least-recent unpinned evicted first | V |
| T-K3 | Accounting | Sum of `FileRef.bytes`; within budget except pinned entries | V |
| T-K4 | Pinned current page | Survives pressure; unpinned after the next search | V |
| T-K5 | Chunk > budget | Served, not retained unless pinned | V |
| T-K6 | Budget 0 | Correct results; refetch except pinned | V |
| T-K7 | Transient failure | Not cached; all waiters get the error; next request refetches; generation stays valid | V |
| T-K8 | Budgets 0, default, unbounded; cold and warm | Identical responses | V, P (Chromium) |
| T-K9 | Dispose | Waiters `ABORTED`, fetches aborted, maps cleared | V |
| T-K10 | Missing document in a chunk (integrity `'unavailable'`) | core `DOCSTORE_INVALID` | V |

### 9.10 Parity, example, bundles

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-P1 | Node `openIndexFromDirectory` vs local host vs in-process Worker host | Full-response equality | V |
| T-P2 *(rev 3)* | Node vs main thread vs Worker: golden, facet-oracle, suggestion, truncated queries | Full-response equality (M3-D13), which includes `buildId` equal to the Node manifest's | P x 3 x 2 modes |
| T-P3 | Invalid requests | Same error class and code in every mode | V, P |
| T-P4 | Characters newer than the oldest engine's Unicode tables | Informative boundary record, not a gate | P |
| T-E1 | `examples/basic` from a plain static server | Search works in 3 browsers on the Worker path; same-origin requests only; no console errors; text-node highlights | P |
| T-E2 | `examples/basic` under the strict CSP | Same, zero violations | P |
| T-B1 *(rev 2)* | Bundle sizes | Worker <= 22,000, fallback <= 21,500, client initial load <= 6,750 bytes gzip (amended 2026-12-11; first 20,000 / 20,000 / 6,000). Raw and gzip reported separately. Same script and settings locally and in CI (section 10). | Script, CI |
| T-B2 | Built bundles | No `eval`, `new Function`, or `Function(`; no `node:` | V |
| T-B3 | Standalone Worker and client | No bare import specifiers | V |
| T-B4 *(rev 2)* | Size script determinism | Two runs of the script on one machine give identical numbers; the report records the esbuild, Node, and zlib versions | V |

### 9.11 Worker lifecycle (section 6.5) *(new)*

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-WL1 | `hello`, then a stalled index response (the server never finishes), no `ready` | State stays `loading` with the last progress; no timeout fires in the observation window; `destroy()` removes listeners, terminates the Worker, and the server sees the connection closed | V (fake Worker), P |
| T-WL2 | Crash after `ready` with one search in flight and one suggest queued | Both reject with client `WORKER_FAILED` (retryable); state `error`; retry starts a new Worker and reaches `ready` | V, P (test Worker that throws on a command) |
| T-WL3 | `ready` posted after `destroy()` (fake Worker), and any other late message | No state change, no listener call, no exception | V |
| T-WL4 | Late `result` for a superseded request, with and without a preceding `released` | Dropped; the slot is freed either way; the next queued request dispatches | V |
| T-WL5 | Duplicate `ready`; `ready` before `hello`; `ready` without a pending `init` | Before `ready`: fallback `'failed'` and a main-thread load. After `ready`: client `WORKER_FAILED`. `integrity` never changes, listeners never re-notified. | V |
| T-WL6 | Table-driven violations: unknown `type`, `v: 2`, non-object, missing or mistyped `id`, wrong `result` kind, `result` for a completed id, id never issued, `released` twice, `progress` after `ready`, decreasing `progress` | Protocol violation: fallback `'failed'` before `ready`, `WORKER_FAILED` after | V |
| T-WL7 | `messageerror` before and after `ready` | Fallback `'failed'` / `WORKER_FAILED` | V |
| T-WL8 | Malformed main-to-Worker message (bug injection) | The Worker throws; main follows L4 or L8 | V |
| T-WL9 | `progress` reaching `loadedBytes === totalBytes` without `ready` | State stays `loading` (readiness is never inferred) | V |
| T-WL10 *(rev 3)* | `ready` without `buildId`, with a non-string, or with a value that isn't 64 lowercase hex characters | L15: fallback `'failed'`; the main-thread load reaches `ready` | V |
| T-WL11 *(rev 3)* | `result` whose envelope `buildId` differs from the generation's (V2) | L16: `WORKER_FAILED`; the caller never receives that result; the other outstanding requests reject per section 7.5 | V |
| T-WL12 *(rev 3)* | `result` whose envelope matches the generation but whose `result.buildId` differs (V3) | L16, as T-WL11 | V |
| T-WL13 *(rev 3)* | Main-thread path: the host returns a response whose `buildId` differs from `generationBuildId` (defect injection) | That request rejects with client `INTERNAL_ERROR`; the result never reaches the caller | V |

### 9.12 Generation invalidation (section 7.5) *(new)*

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-G1 *(clarified 2026-12-10)* | Search A hydrating a chunk that returns 404, suggest S in flight, suggest S2 queued | Strict latest-wins takes precedence: issuing S2 supersedes S, which settles at once with client `ABORTED`. When the loss is then reported, A and S2 reject with the same error `E` (code `INDEX_FETCH_FAILED`, message naming the chunk); state `ready -> error`, retryable. Tested separately: a hydrating search with an in-flight suggestion (both get `E`), and a request queued behind the slot (gets `E`, never dispatched). | V, P |
| T-G2 | Result for request R posted by the Worker **before** it detects the failure of request A | R's result is delivered; A and everything after it reject with `E` | V (scripted fake Worker) |
| T-G3 | Worker host: a request completes **after** invalidation | It posts error `E` with `generationLost: true`, never a result | V (host in-process) |
| T-G4 | Main-thread host: a completion that resolves after invalidation | Discarded at the delivery point; the caller gets `E` | V |
| T-G5 | After invalidation: new `search()`; then `preload()` | `search()` rejects with `E` without dispatching; `preload()` starts generation g+1; no response with the old generation's `buildId` afterwards | V, P (deploy swap) |
| T-G6 | Transient network error on a chunk with other requests in flight | Only that request rejects; the others resolve; state stays `ready` | V, P |
| T-G7 | Size mismatch, hash mismatch, invalid UTF-8, malformed chunk JSON | Each invalidates the generation like T-G1, with code `INDEX_INTEGRITY_FAILED` | V |

### 9.13 Error ownership (section 7.0) *(new)*

| ID | Scenario | Expected | Tool |
| --- | --- | --- | --- |
| T-ER1 | Every failure type in section 7.1 and section 7.2, in both execution modes | Each rejection is `instanceof YourSearchError` or `instanceof SearchClientError`, never a plain `Error`, with the class given in the tables | V, P (subset) |
| T-ER2 | Core-raised errors through the Worker and through the fallback chunk | `instanceof` the caller's `YourSearchError` | V, P |
| T-ER3 | Client codes | `SearchClientError` with the `retryable` value from the tables | V |
| T-ER4 | Injected unexpected exception during a query and during a main-thread load | client `INTERNAL_ERROR`, original `name` in the message; `cause` kept on the main-thread path | V |
| T-ER5 | Re-created messages | No doubled `CODE: ` prefix | V |
| T-ER6 | Caller signals | Never passed to core (spy): core's `ABORTED` never reaches a caller | V |
| T-ER7 | `ClientState.error.code` | Uses core codes only for core-raised load errors, client codes otherwise | V |

**Honest coverage limits.** Playwright's WebKit is not Safari, and iOS is not covered (real Safari is a manual M5 check). The insecure-context path is covered in Chromium only. Transient peak memory in a Worker is not measurable in M3.

---

## 10. Performance and Bundle Validation Plan

**Principle [D]:** no browser performance claims from Node data. M3 builds the measurement harness and records **labelled, non-reference** numbers. Reference profiles and calibration stay in M5. In M3 only bundle size gates CI.

### 10.1 Bundle budgets (M3-D11, amended 2026-12-11)

| Entry | Limit (gzip bytes) | First approved | Measured at S7 (local) | Measured as |
| --- | --- | --- | --- | --- |
| Standalone Worker (`dist/worker.js`) | **22,000** | 20,000 | 21,592 | The single file |
| Main-thread fallback, including the engine code | **21,500** | 20,000 | 20,734 | Every chunk the main thread loads **only** on fallback (host + core + MiniSearch), summed per file (section 14 T4) |
| Client initial load (`dist/index.js` as bundled, and `dist/standalone/client.js`) | **6,750** | 6,000, provisional | 6,356 (entry 5,040 + shared chunk 1,316) | The entry plus every chunk it imports statically; not the fallback chunk |

These are **M3 budgets**, reviewed again at M5. The client stays code-split (no bundler switch, no separate fallback build).

- **One script, identical settings.** `scripts/build-runtime-browser.ts` produces the bundles and the size report, and is the only measurement locally and in CI. Settings, fixed in the script: esbuild (exact pinned version), `minify: true`, `format: 'esm'`, `target: 'es2022'`; gzip through `node:zlib` at **level 9**. The report lists **raw (minified) bytes and gzip bytes separately** for every entry and records the esbuild, Node, and zlib versions (T-B4).
- **Authoritative run.** zlib's output length can differ slightly across Node versions and CPUs (the same concern as in section 5). The CI gate runs on `ubuntu-latest` with Node 24, and that number decides. A local run with the same script that differs is recorded, not argued away (section 14 T5).
- **Measure first.** S7 builds the first working runtime and measures before anything is finalized. The provisional 6,000-byte client budget is then proposed as final, or tighter, for approval. *Outcome (2026-12-11):* all three entries were over their first limits; after an optimization pass the budgets were amended as above.
- **Overrun rule.** If any entry exceeds its limit, implementation stops at that point and reports the measured sizes, the largest contributors (from the esbuild metafile), and options (move code into the lazy chunk, trim host code, or change the design). **A budget is never raised to absorb an overrun** without an explicit maintainer decision.
- **Evidence today:** core + MiniSearch = about 15,970 bytes gzip, so about 4,000 bytes remain for host code in each 20,000-byte bundle. *Measured at S7:* 16,583 for the part the host uses, and about 5,000 of runtime code in the Worker (whole bundle minus engine; approximate, because modules compress together).
- **S11 gate (2026-12-11).** Ubuntu CI, Node 24, the actual generated files, gzip level 9; whole-bundle sizes only, never sums of per-module estimates; local and CI differences recorded; the `dist/index.js` bundler-consumer measurement added or its exclusion documented; engine and runtime contributions reported as diagnostics only.

### 10.2 Load and query measurements

| Metric | Method [N] | M3 status |
| --- | --- | --- |
| Manifest loading | User Timing `yoursearch:manifest` | Recorded |
| Index download | `yoursearch:index-fetch` plus Resource Timing (`transferSize`, `encodedBodySize`, `decodedBodySize`; Worker requests appear in the Worker's timeline) | Recorded |
| Hashing | `yoursearch:verify` | Recorded |
| JSON parsing | `yoursearch:parse` = `TextDecoder` + `parseSerializedPartition` | Recorded |
| Deserialization | `yoursearch:open` = `openIndex` | Recorded |
| Time to first result | From `preload()` or the first `search()` to the first resolved search | Recorded |
| Query latency | Round trip of `client.search` in the page, p50/p95/p99 per query category, Worker and main thread | Recorded |
| Steady memory | Chromium `performance.measureUserAgentSpecificMemory()` under cross-origin isolation (includes the Worker) | Recorded (Chromium only) |
| Transient peak | Main thread: CDP heap sampling. Worker: deferred to M5 | Partial |
| Document-store cache | Server request log plus Vitest accounting assertions | Tested, not benchmarked |

Corpora within budget only (the M1 1k synthetic corpus and the fixture projects). Output: `benchmarks/results/<date>-<sha>-<env>-browser-smoke.json`, marked "development machine, not a reference profile". The 25 MiB raw and 5 MiB gzip index hypotheses are unchanged.

---

## 11. Documentation Updates Required

**Stale status statements** (exact replacements; applied in S0 after approval):

| File | Current | Proposed |
| --- | --- | --- |
| `docs/ARCHITECTURE.md`, `TECHNICAL_DECISIONS.md`, `CONTENT_MODEL.md`, `SECURITY_AND_PERFORMANCE.md`, `PRODUCT_VISION.md` (line 3) | "Status: Proposed (Task 0, revision 2). Pending approval before implementation." | "Status: Accepted (Task 0, revision 2), maintained with the implementation. M0-M2 are implemented and accepted (M2: 2026-12-10). Sections marked *As implemented* record deviations." |
| `docs/IMPLEMENTATION_ROADMAP.md` (line 3) | "Status: Proposed (Task 0, revision 2). **Implementation starts only after this plan is approved.**" | "Status: Accepted (Task 0, revision 2). M0-M2 accepted (M2: 2026-12-10, PR #2); M3 in planning." |
| `README.md` | "Status: early development (milestone M2, under review)" | "Status: early development. Milestone M2 is accepted; M3 (browser runtime) is in planning." |
| `TECHNICAL_DECISIONS.md` intro | "Exact dependency versions are pinned when the repository is scaffolded (M0)..." and "**This revision adds no new dependencies.**" | Past tense; remove the revision-2 sentence |
| TD-02 | "Environment note: this machine has Node 24 and Corepack 0.36 but no pnpm..." | Remove the machine-specific Task 0 note |
| TD summary row "File discovery" | "`node:fs` `glob`, with `tinyglobby` as fallback" | "In-house matcher and walker (TD-26 #6)" |

**Defect:** in `SECURITY_AND_PERFORMANCE.md` section 3.4 the paragraph "*Format addition deferred to M3...*" sits inside the limits table, so every row after it renders as broken text. Move it below the table and reword it per M3-D1.

**Inconsistencies to resolve with the approved decisions** (as "As implemented (M3)" notes where possible):

| Location | Issue | Resolution |
| --- | --- | --- |
| ARCHITECTURE section 3.6 options | `integrity`, `maxIndexTransferBytes`, `fetch`, `'intent'`, `worker: true` | M3-D10 |
| ARCHITECTURE section 3.6 `ClientState` | `error.code: ErrorCode` | `ErrorCode \| ClientErrorCode` (M3-D2) |
| ARCHITECTURE section 3.6 state diagram | No `ready -> error`; destroy not shown | M3-D5 (section 7.5), section 6.5 |
| ARCHITECTURE section 3.6 error table | "Worker start-up or `init` failure: not an error" conflicts with section 8.1 | Section 7.4 and section 6.5 |
| ARCHITECTURE section 3.6 last paragraph | Bare specifier in `new URL()` | Section 6.4 |
| ARCHITECTURE section 3.6 vs section 5.2 | Manifest `no-cache` only on retry vs always | M3-D16 (always) |
| ARCHITECTURE section 3.2.1 | "The network loading codes are added with the browser runtime (M3)" (ambiguous about where) | "...are defined by `@yoursearch/runtime-browser` (`SearchClientError`); core's `ErrorCode` is unchanged" |
| ARCHITECTURE section 6.5, SECURITY section 3.4, roadmap M3 | "once the manifest carries it, the compressed estimate..." | M3-D1 |
| ARCHITECTURE section 7.1 | "`tookMs` ... only through the client's debug hook" | M3-D14 (deferred to M5) |
| ARCHITECTURE section 8.1 | Ops `preload`, `dispose`; only "older queued searches"; "throws during init" | M3-D8 (with `ready`), M3-D7, section 6.5 |
| ARCHITECTURE section 9 | `runtime-browser` row lists Playwright only | Vitest + Playwright split (section 9) |
| SECURITY section 2.7 "Oversized or truncated download" | "INDEX_INTEGRITY_FAILED or INDEX_TOO_LARGE" while streaming | Streaming can only produce `INDEX_INTEGRITY_FAILED` (section 7.1 note) |
| SECURITY section 2.7 "Manifest served from a hostile origin" | Origin rule wording | M3-D3 |
| SECURITY section 4.4 bundle budgets | One budget, "KB" undefined | M3-D11 values in bytes |
| TD-20 | Verification can be skipped | M3-D4 (no `'skip'`) |
| TD-26 #3 | "reopened in M3 planning" | Point to TD-28 |

`core/src/errors.ts`'s comment already matches M3-D2 and **is not changed**.

**New record: TD-28 "M3 Browser Runtime Decisions"** in the TD-26 format, with one row per approved decision (M3-D1 to M3-D16) and the section 14 outcomes. Plus the new dev dependencies under the dependency policy, and the Playwright job under TD-27's tier description.

---

## 12. Risks, Dependencies, and Unresolved Questions

| # | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| R1 | About 4,000 bytes of headroom in each 20,000-byte bundle | Overrun at S7 | Measure first; overrun rule (section 10.1); dynamic fallback chunk. *Occurred:* budgets amended 2026-12-11 (section 10.1) |
| R2 | Bundler handling of `new URL('./worker.js', import.meta.url)` in dependencies (Vite dev) | M4 friction | Document `optimizeDeps.exclude`; `worker` factory; smoke check |
| R3 | Fresh CI builds publish one generation, so long-lived tabs lose chunks on every deploy | Common | Section 7.5 recovery path; deploy guidance; automatic reload stays open |
| R4 | Engines use different Unicode versions for `\p{...}` and NFKC | Parity boundary | T-P4 records it; stable fixture characters |
| R5 | `crypto.subtle` digests the whole buffer | Load peak | Buffer released before `openIndex`; measured in M5 |
| R6 | A load can stall without a timeout (L3), on both paths | `loading` indefinitely | `destroy()` always cleans up; section 14 T3 |
| R7 | SPA hosts return 200 HTML for missing files; fixed CDN TTLs | Confusing errors; slow recovery | Exact-size checks; messages name the cause; per-host docs |
| R8 | Native binaries under Windows Smart App Control | esbuild may not run locally | Verify before pinning; `rolldown` fallback (its binding runs here via Vitest) |
| R9 | Playwright browsers bypass `minimumReleaseAge` | Supply chain, CI time | Exact pin; cache per version; Linux only in the partial tier |
| R10 | DOM and WebWorker TS libraries conflict | Build setup | Separate tsconfig for `worker.ts` |
| R11 | Scheduler relies on core's `search` structure | Less efficient scheduling if core changes | T-L9; correctness unaffected |
| R12 *(rev 2)* | Fail-closed protocol handling turns a Worker bug into a fallback or a `WORKER_FAILED` that users notice | Visible failures instead of silent oddities | Intended (section 14 T2); covered by T-WL5 and T-WL6 |

**Dependencies:** **no core change** besides the M3-D1b test. Otherwise new code in new packages, plus `scripts/check-deps.ts` (allowed edges for `runtime-browser` and `examples/basic`), `eslint.config.js` (runtime-browser block; `no-new-func`; no `innerHTML` in examples), `tsconfig.build.json` references, and CI (M3-D12). No M2 package changes.

**Unresolved but not blocking:** automatic one-time reload when a chunk 404 reveals a new `buildId` (recommend not in v0.1); re-verifying `buildId` in the browser (recommend no: the manifest is unauthenticated); aligning `indexing`'s `ArtifactError` with the runtime codes (out of M3 scope).

---

## 13. Recommended Implementation Sequence

Each step ends green on `pnpm verify` (plus Playwright from S8) and can be reviewed alone. Nothing starts before the revised review is approved.

| Step | Content | Proven by |
| --- | --- | --- |
| **S0** | Branch `milestone/m3-browser-runtime` from an updated `main`. Docs-only commit: stale status lines, the SECURITY section 3.4 table fix, TD-28 with the approved decisions and section 14 outcomes. *As done:* the commit also adds this review as the record TD-28 links to, and points TD-26 #3 and the two roadmap mentions of `FileRef.gzipBytes` to the M3-D1 resolution. | Prettier, review |
| **S1** *(rev 2)* | `packages/runtime-browser` scaffold (`exports`: `.`, `./worker`, `./package.json`; split tsconfigs); `errors.ts` (`SearchClientError`, `ClientErrorCode`, the core-code list with `satisfies`, serialization); check-deps and ESLint rules; the M3-D1b **core test**. **No core source change.** | check-deps; T-ER3, T-ER5; core export test unchanged |
| **S2** | `host/urls.ts` and the manifest stage | T-M*, T-O2, T-O7, T-S1 |
| **S3** | `fetch-artifact.ts` + `integrity.ts` | T-S2, T-S3, T-S6, T-I1, T-I3, T-I5 |
| **S4** *(rev 2)* | `host.ts` + `docstore.ts`, including host-side invalidation (section 7.5 host rules); Node parity with the local host | T-K*, T-G3, T-G7, T-P1 |
| **S5** *(rev 2)* | `scheduler.ts` + `client.ts` over the local executor, including generation tagging and main-side settlement (section 7.5) | T-L1-L9, T-R*, T-C*, T-X1-X3, T-G1, T-G4-G7 (V), T-ER1, T-ER4, T-ER6, T-ER7, T-WL13 |
| **S6** *(rev 2)* | `protocol.ts`, `worker.ts`, `worker-executor.ts` with the full lifecycle contract (section 6.5), tested over `MessageChannel` and with a scriptable fake Worker | T-WL1-WL12 (V), T-W8, T-W10 (V), T-W13, T-G2, T-ER2 (V) |
| **S7** *(rev 2)* | `scripts/build-runtime-browser.ts`: bundles, size report (raw and gzip separately), bundle scans. **Measure; stop and report on any overrun; propose the final client budget** | T-B1-B4 |
| **S8** | Playwright setup (new dev dependency), fault-injecting server, fixture artifacts built by the CLI at setup; one smoke test per browser | T-W1, T-M1 in 3 browsers |
| **S9** | Playwright suites: loading, errors, retry, mid-deploy; Worker, CSP, fallback, lifecycle; generation invalidation; latest-wins and disposal; document store; parity | All P rows |
| **S10** | `examples/basic` + its tests | T-E1, T-E2 |
| **S11** | CI: Playwright job (Linux, 3 browsers) + bundle-size gate | Partial-tier run green |
| **S12** | Browser smoke-performance harness (non-gating); "As implemented (M3)" doc notes; TD-28 completed; M3 report; **full CI run** on the head commit (TD-27) | Roadmap M3 exit criteria |

**Out of scope, unchanged:** M4 UI and controller, debounce, React; M5 reference benchmarks and calibration; any manifest format change; any change to M2 packages or core source.

---

## 14. Trade-offs (All Approved as Recommended, 2026-12-10)

| # | Trade-off | Approved outcome | Rejected alternative |
| --- | --- | --- | --- |
| **T1** | Cancellation code and the instanceof question (M3-D2) | Runtime cancellations are `SearchClientError('ABORTED')`; caller signals are never forwarded to core, so core's `ABORTED` never reaches a caller. Unexpected exceptions become `SearchClientError('INTERNAL_ERROR')`, so every rejection is one of the two classes. `SearchClientError` does not extend `YourSearchError` (section 7.0). | Reuse core's `YourSearchError('ABORTED')` for runtime cancellations (one class for all cancellations, but the runtime would construct a core error). |
| **T2** | Protocol violations (section 6.5 rule 3) | **Fail closed:** before `ready`, fallback `'failed'`; after `ready`, `WORKER_FAILED`. Expected late messages for settled requests are still dropped quietly (L10). | Ignore violations (masks Worker bugs, and a stray message could change state). |
| **T3** | Stalled load after `hello` (L3, also on the main thread) | No timeout in M3; revisit with M5 data | A no-progress timeout (for example, no bytes for N seconds gives `INDEX_FETCH_FAILED`), which adds wall-clock behaviour to loading |
| **T4** | What "main-thread fallback including the engine code" measures | Only the chunk(s) loaded **because of** fallback (host + core + MiniSearch), <= 20,000 (21,500 since 2026-12-11, section 10.1); the entry + fallback sum is reported for information | Entry + fallback chunk together <= 20,000 (leaves about 0 bytes of slack given the 6,000-byte entry) |
| **T5** | Authoritative size measurement | The CI run (`ubuntu-latest`, Node 24) decides; local runs use the identical script and record any difference | Require identical numbers across platforms (could fail on zlib differences unrelated to the code) |
| **T6** | What other outstanding requests receive on invalidation (section 7.5) | The same error `E` as the failing request | `ABORTED` (a UI would swallow it), or a dedicated `GENERATION_INVALIDATED` code (one more code) |
