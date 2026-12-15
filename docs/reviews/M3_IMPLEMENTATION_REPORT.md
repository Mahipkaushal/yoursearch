# M3 Implementation Report: Browser Runtime and `examples/basic`

> Status: M3 accepted by the maintainer on 2026-12-12 at `800de7a` (branch `milestone/m3-browser-runtime`) and merged to `main` by PR #4 (merge commit `4994515`). Step S12 (this report, the documentation updates, and the browser smoke-performance harness) and the T-K10 follow-up came after that merge.
> Plan: [M3 planning review](./M3_PLANNING_REVIEW.md) (revision 3), approved decisions in [TECHNICAL_DECISIONS TD-28](../TECHNICAL_DECISIONS.md#td-28-m3-browser-runtime-decisions-approved-in-planning-2026-12-10).

This report separates six things: what was **planned**, what was **implemented**, the **deviations** and whether each was approved, the **browser limitations** found, the **acceptance evidence**, and the items **deferred** to M5 or later.

## 1. Summary

| Item | Planned | Implemented |
| --- | --- | --- |
| `@yoursearch/runtime-browser` | Loader with size and SHA-256 checks, Worker execution with main-thread fallback, protocol v1, preload strategies, `ClientState`, document-store LRU, standalone Worker bundle (TD-28) | All of it, in `packages/runtime-browser` |
| `examples/basic` | Vanilla TypeScript, `tsc`, standalone runtime files, CLI-built index, any static server, `preload()` on focus, text-node rendering (M3-D15) | All of it, in `examples/basic`, plus a dependency-free static server for convenience |
| Tests | Planning review section 9: Vitest (V) and Playwright (P) in Chromium, Firefox, and WebKit | 116 test IDs, all covered. T-K10 was open at acceptance and was covered afterwards by a runtime-level test in `16cfcd6` (section 7) |
| Bundle budgets | Worker 22,000; fallback 21,500; client initial load 6,750 gzip bytes (M3-D11 as amended) | Worker 21,592; fallback 20,734; client initial 6,356; bundler-consumer initial 6,359 (Linux CI = local) |
| CI | Linux Playwright job and bundle-size gate in the partial tier (M3-D12) | `validate / browsers` and the size gate in both tiers (S11) |
| Core | No source change; one test (M3-D1b) | No core source change. One test, plus the approved `./errors` subpath export (a `package.json` change, 2026-12-11) |
| Manifest format | Unchanged (M3-D1) | Unchanged |

**Exit criteria (roadmap M3).**

- *Parity is green in all three browsers:* met. T-P2 and T-P3 pass in Chromium, Firefox, and WebKit, in the Worker and the main-thread mode.
- *Every `ClientState` transition is covered by a test:* met. Vitest covers every transition (client and scheduler suites); in the browsers, T-C1 covers load, generation loss, retry, and destroy, and T-WL2 covers the Worker failure path.
- *The bundle-size budget is enforced in CI:* met, in the Linux Node 24 test job (S11).
- *The basic example works served from a plain static file server:* met. T-E1 and T-E2 pass in all three browsers.

## 2. Public API (as implemented)

`@yoursearch/runtime-browser` exports:

- `createSearchClient(options)`. Options: `manifestUrl` (absolute or relative to `document.baseURI`, http(s) only), `worker` (`false` or a factory), `preload` (`'none'` default, `'eager'`, `'idle'`), `maxIndexRawBytes` (default 25 MiB), `docStoreCacheBytes` (default 8 MiB). Invalid options throw `TypeError`.
- `SearchClient`: `state`, `search()`, `suggest()`, `preload()` (never rejects), `subscribe()`, `destroy()`.
- `ClientState`: `idle`, `loading` (`loadedBytes`, `totalBytes`), `ready` (`execution`, `integrity`, optional `fallback`: `'unsupported' | 'blocked' | 'failed' | 'mismatch'`), `error` (`code`, `message`, `retryable`).
- `SearchClientError` with `code` and `retryable`, and `ClientErrorCode`: `INDEX_FETCH_FAILED`, `INDEX_TOO_LARGE`, `INDEX_INTEGRITY_FAILED`, `WORKER_FAILED`, `ABORTED`, `INTERNAL_ERROR`, and `REQUEST_NOT_CLONEABLE` (added by the approved clarification of 2026-12-10).
- The subpath `./worker` (the self-contained Worker bundle). `sideEffects` lists only the two `worker.js` files.

Core-raised errors reach callers as their own `YourSearchError` class in both execution modes (M3-D2). `SearchClientError` does not extend it.

Package contents: `dist/index.js` and the other tsc output (for bundlers), `dist/worker.js`, and `dist/standalone/` (the code-split client, its shared chunk, the lazy main-thread fallback chunk, and a copy of the Worker) for pages without a bundler.

## 3. Step history

All steps were committed on `milestone/m3-browser-runtime`. The branch was first pushed after S11, at the maintainer's request.

| Step | Commits | Content |
| --- | --- | --- |
| S0 | `db42eda` | TD-28, the planning review, status lines, SECURITY section 3.4 table fix |
| S1 | `6d5f3c3` | Package scaffold, `SearchClientError`, check-deps and ESLint rules, core M3-D1b test |
| S2 | `8cae853` | Manifest stage and URL rules |
| S3 | `4c72f98` | Exact-size artifact download, SHA-256 through `crypto.subtle` |
| S4 | `b031f9f` | Search host, document store, generation invalidation (host side) |
| S5 | `4a688f3`, `f74b1ee` | Scheduler and client over the local executor; T-G1 clarification and S6 protocol decisions (docs) |
| S6 | `4b0c471` | Protocol v1, Worker runtime, Worker executor, `createSearchClient` exported |
| S7 | `a631a28`, `1241358`, `50792d6`, `3168cf4` | Core `./errors` subpath and client trimming; Worker-test wait fix; amended budgets (docs); bundles in `pnpm build`, `./worker` export, built-package tests |
| S8 | `c777ef6` | Playwright setup, fault-injecting server, first browser suites |
| S8/S9 | `3768c34` | Test-only fix of the T-WL8 race (approved separately) |
| S9 | `11c4f58` | Remaining Playwright rows |
| S10 | `e7ab56c` | `examples/basic` and T-E1, T-E2 |
| S11 | `4f38c9e`, `800de7a` | CI browsers job and size gate; T-S5 test expectation fix after the first CI run (approved) |
| S12 | (this step) | Documentation, TD-28 completion, this report, browser smoke-performance harness |

## 4. Decisions and clarifications

The sixteen approved decisions (M3-D1 to M3-D16) and trade-offs T1 to T6 are in TD-28. Approved during implementation and recorded there with dates:

- **T-G1 versus M3-D7** (2026-12-10): strict latest-wins takes precedence.
- **Worker `error.reloadPath`** (2026-12-10): optional; validated by the Worker against its manifest and by the main thread for format and generation; never used to build a URL.
- **`REQUEST_NOT_CLONEABLE`** (2026-12-10): requests are structured-cloned at dispatch in both executors.
- **Core `./errors` subpath** (2026-12-11): a public core export so that the client's initial load holds no core search code.
- **Amendment of M3-D11** (2026-12-11): budgets Worker 22,000, fallback 21,500, client initial 6,750, after the S7 measurement.
- **S11 size gate** (2026-12-11): authoritative Linux Node 24 measurement, bundler-consumer measurement, engine and runtime contributions as diagnostics.
- **Chunk ceiling** (S3 review, 2026-12-10): `maxIndexRawBytes` also bounds each document-store chunk's declared size; it is not a cumulative limit.
- **User Timing marks** (S4 review): added in S5; internal names, no query text.

## 5. Deviations by step

All deviations below were reported at their step and **approved by the maintainer** with that step, unless marked otherwise.

| Step | Deviation | Status |
| --- | --- | --- |
| S1 | `./worker` export deferred until the Worker exists (no stub exports) | Approved; added in S7 |
| S1 | Split page/Worker tsconfigs deferred (a project without inputs fails `tsc`) | Approved; S6 then needed no split (below) |
| S1 | Extra test: the public API exports exactly the planned names | Approved |
| S2 | DOM lib added to the package tsconfigs | Approved |
| S2 | T-M9 moved to S4, where `openIndex` is used | Approved |
| S2 | A manifest that is not valid UTF-8 is a retryable `INDEX_FETCH_FAILED`, like non-JSON | Approved |
| S2 | Credentials in `manifestUrl` throw `TypeError`; a response with an empty `url` falls back to the requested URL | Approved |
| S3 | Per-file ceiling before allocation; `subtleSha256` takes the crypto object explicitly; shared helpers in `host/http.ts`; the internal error carries failure details | Approved, with the chunk-ceiling decision |
| S4 | Chunk ceiling checked when the manifest is read (`INDEX_TOO_LARGE` before any download) | Approved |
| S4 | `@yoursearch/indexing` as a workspace devDependency for T-P1 | Approved |
| S4 | Pinning follows request order | Approved |
| S4 | A chunk redirected to another origin fails that request (`INDEX_FETCH_FAILED`, not retryable) without invalidating the generation | Approved. Section 7.2 does not list the case; the S9 browser test asserts only the rejection |
| S5 | `createSearchClient` exported in S6, not S5 | Approved |
| S5 | T-G1 tested as clarified (above) | Approved; recorded in TD-28 |
| S5 | T-L1: 19 callers settle `ABORTED` (18 never run plus the superseded in-flight request) | Approved |
| S5 | Size options must be safe integers (rejects `NaN` and `Infinity`) | Approved |
| S5 | Reload paths accumulate for the client's lifetime | Approved |
| S5 | Loading progress throttled (every min(256 KiB, 5 %), on total change, at completion); `'eager'` starts after the current task | Approved |
| S6 | No separate WebWorker tsconfig (the Worker entry uses two members the DOM global has) | Approved |
| S6 | `./worker` and `sideEffects` moved to S7 | Approved; done in S7 |
| S6 | `RUNTIME` hand-kept until S7 generated it from `package.json` | Approved; generated since S7 |
| S6 | Stricter fail-closed checks: `reloadPath` on a non-ending error, `totalBytes` changing mid-load, `hello` after `ready` | Approved |
| S6 | A failed clone uses up a request id | Approved |
| S6 | Displayed progress never decreases across a fallback restart | Approved |
| S6 | Worker error events are not suppressed (the browser still logs them) | Approved |
| S7 | Budgets exceeded at first measurement; core `./errors` subpath and an optimization pass; budgets amended | Approved (amendment of M3-D11) |
| S7 | Worker tests in Node use a worker thread with a small shim; real browsers from S8 | Approved |
| S7 | `pnpm build` prints the size report on every run | Approved |
| S7 | Test helper `waitFor` replaces fixed event-loop turns (`1241358`) | Approved |
| S8 | Rows of S9 pulled into S8 at the maintainer's request | Approved |
| S8 | Test page scripts in TypeScript, types stripped by esbuild when the test server starts; fault-server Vitest test; fixture built with a 1,024-byte chunk target | Approved |
| S8/S9 | T-WL8 "before ready" fixed as a test-only change: the test holds the index response until the malformed message has been handled (`3768c34`) | Approved separately |
| S9 | T-G1 in the browser covers the search-lane case; the suggestion cases stay in Vitest (a suggestion has no I/O to hold) | Approved |
| S9 | T-D2 simulates a stale cache in front of the site (the client always revalidates the manifest) | Approved |
| S9 | T-O4 also has a variant without CORS: the browser blocks the redirect, a retryable network failure (section 7.1) | Approved |
| S9 | T-K8 runs in all three browsers (plan: Chromium); T-D3 and T-G5 share a test | Approved |
| S10 | Dependency-free static server in the example; Vitest tests for the example's code | Approved |
| S10 | T-E2 uses a stricter CSP than T-W5 (adds `default-src 'none'`, `style-src`, `img-src`, `base-uri`, `form-action`) | Approved |
| S10 | The example has its own Playwright config; `pnpm test:e2e` runs both suites | Approved |
| S11 | `dist/index.js` measured (in memory, same settings) and gated by the client budget, instead of excluded | Approved |
| S11 | Engine/runtime split reported per budgeted group, as diagnostics | Approved |
| S11 | GitHub reporter in CI, so failures appear as public annotations | Approved |
| S11 | T-S5 "Content-Length too large" accepts `ready` when the engine delivers the complete body (Linux WebKit), or a retryable error (`800de7a`) | Approved after CI run 48856332494 |
| S12 | Browser smoke-performance harness corpora, result file, and memory setup as decided at the S12 plan review | Approved (S12 plan) |

## 6. Test coverage

**Counts at acceptance** (`800de7a`):

- Vitest (`pnpm test`): 45 files; 1,046 passed, 3 expected fail, 2 skipped. The expected failures and skips belong to earlier milestones (core's documented expected failures, and platform-conditional tests).
- Playwright, runtime suites (`packages/runtime-browser/e2e`, per browser): Chromium 112 passed; Firefox 106 passed and 6 skipped; WebKit 106 passed and 6 skipped. The skipped tests are the six T-I3 tests, which run in **Chromium only** by design (planning review section 9.4).
- Playwright, example suite (`examples/basic/e2e`): T-E1 and T-E2 pass in Chromium, Firefox, and WebKit.

Where a row's tool includes P, the Playwright test runs in all three browsers unless noted. Exceptions: T-I3 runs in Chromium only. T-I4 and T-R4 run everywhere, but WebKit on Windows cannot show the cache behaviour they check (section 8).

**Test IDs** (planning review section 9), with the files that cite each ID:

| ID | Planned tool | Where |
| --- | --- | --- |
| T-M1 | V, P | `smoke.spec.ts`, `client-local.test.ts`, `host.test.ts`, `load-manifest.test.ts` |
| T-M2 | V, P | `errors.spec.ts`, `load-manifest.test.ts` |
| T-M3 | V | `load-manifest.test.ts` |
| T-M4 | V | `load-manifest.test.ts` |
| T-M5 | V, P | `errors.spec.ts`, `load-manifest.test.ts` |
| T-M6 | V | `load-manifest.test.ts` |
| T-M7 | V (core test) | core `manifest.test.ts` (the M3-D1b test; cited by decision, not by ID) |
| T-M8 | V, P | `errors.spec.ts`, `load-manifest.test.ts` |
| T-M9 | V | `host.test.ts`, `load-manifest.test.ts` |
| T-O1 | P | every Playwright suite uses a relative manifest URL (`/search/manifest.json`; examples/basic uses `search/manifest.json`), on the Worker path too; not cited by ID in a spec |
| T-O2 | V | `load-manifest.test.ts`, `urls.test.ts` |
| T-O3 | P | `origin.spec.ts`, `load-manifest.test.ts` |
| T-O4 | P | `origin.spec.ts`, `load-manifest.test.ts` |
| T-O5 | P | `origin.spec.ts` |
| T-O6 | P | `origin.spec.ts` |
| T-O7 | V | `urls.test.ts` |
| T-S1 | V, P | `size.spec.ts`, `load-manifest.test.ts` |
| T-S2 | V, P | `errors.spec.ts`, `fetch-artifact.test.ts` |
| T-S3 | V, P | `errors.spec.ts`, `fetch-artifact.test.ts` |
| T-S4 | P | `size.spec.ts` |
| T-S5 | P | `size.spec.ts` |
| T-S6 | V | `fetch-artifact.test.ts` |
| T-S7 | V | `host.test.ts` |
| T-I1 | V, P | `errors.spec.ts`, `fetch-artifact.test.ts`, `host.test.ts` |
| T-I2 | V, P | `errors.spec.ts`, `host.test.ts` |
| T-I3 | V; P Chromium on an insecure origin | `insecure.spec.ts`, `fetch-artifact.test.ts`, `host.test.ts` |
| T-I4 | P | `retry.spec.ts`, `host.test.ts` |
| T-I5 | V | `fetch-artifact.test.ts` |
| T-R1 | V, P | `retry.spec.ts`, `client.test.ts` |
| T-R2 | V | `client.test.ts` |
| T-R3 | V | `errors.spec.ts`, `client.test.ts` |
| T-R4 | P | `retry.spec.ts` |
| T-R5 | V | `client.test.ts` |
| T-R6 | V | `client.test.ts` |
| T-R7 | P | `retry.spec.ts` |
| T-C1 | V, plus one P per mode | `state.spec.ts`, `client.test.ts` |
| T-C2 | V | `client.test.ts` |
| T-C3 | V, P | `state.spec.ts`, `client.test.ts` |
| T-D1 | P | `deploy.spec.ts` |
| T-D2 | P | `deploy.spec.ts` |
| T-D3 | P | `deploy.spec.ts` |
| T-D4 | P | `deploy.spec.ts` |
| T-D5 | V | `load-manifest.test.ts`, case "JSON truncated during a deploy" (not cited by ID) |
| T-W1 | P | `smoke.spec.ts` |
| T-W2 | V, P | `fallback.spec.ts` |
| T-W3 | P | `fallback.spec.ts` |
| T-W4 | P | `csp.spec.ts` |
| T-W5 | P | `csp.spec.ts` |
| T-W6 | P | `fallback.spec.ts` |
| T-W7 | P | `fallback.spec.ts` |
| T-W8 | V, P | `fallback.spec.ts`, `worker-executor.test.ts` |
| T-W9 | P | `errors.spec.ts`, `origin.spec.ts`, `worker-executor.test.ts` |
| T-W10 | V, P | `fallback.spec.ts`, `worker-executor.test.ts` |
| T-W11 | P | `lifecycle.spec.ts` |
| T-W12 | V (see T-WL6) | `worker-executor.test.ts`, as T-WL6 (the plan maps T-W12 to T-WL6) |
| T-W13 | V, P | `parity.spec.ts`, `worker-executor.test.ts`, `worker-integration.test.ts` |
| T-L1 | V, P | `cancellation.spec.ts`, `scheduler.test.ts` |
| T-L2 | V | `scheduler.test.ts` |
| T-L3 | V | `scheduler.test.ts` |
| T-L4 | V | `scheduler.test.ts` |
| T-L5 | V, P | `cancellation.spec.ts`, `scheduler.test.ts` |
| T-L6 | V | `scheduler.test.ts` |
| T-L7 | V, P | `hydration.spec.ts`, `scheduler.test.ts` |
| T-L8 | V | `scheduler.test.ts` |
| T-L9 | V | `host.test.ts` |
| T-X1 | V, P | `cancellation.spec.ts`, `client-local.test.ts`, `client.test.ts` |
| T-X2 | V | `lifecycle.spec.ts`, `client-local.test.ts`, `client.test.ts` |
| T-X3 | V | `client.test.ts` |
| T-X4 | P | `lifecycle.spec.ts` |
| T-K1 | V, P | `hydration.spec.ts`, `docstore.test.ts`, `host.test.ts` |
| T-K2 | V | `docstore.test.ts` |
| T-K3 | V | `docstore.test.ts` |
| T-K4 | V | `docstore.test.ts` |
| T-K5 | V | `docstore.test.ts` |
| T-K6 | V | `docstore.test.ts` |
| T-K7 | V | `docstore.test.ts`, `host.test.ts` |
| T-K8 | V, P (Chromium) | `hydration.spec.ts`, `parity.test.ts` |
| T-K9 | V | `docstore.test.ts` |
| T-K10 | V | `client-local.test.ts` (added in `16cfcd6`, after acceptance): main-thread client with integrity `'unavailable'` (no SHA-256 check); a chunk missing an indexed document, served at its declared length, gives core `DOCSTORE_INVALID`; the client stays `ready`; other chunks are still served (section 7) |
| T-P1 | V | `parity.test.ts` |
| T-P2 | P x 3 x 2 modes | `parity.spec.ts`, `parity.test.ts`, `worker-integration.test.ts` |
| T-P3 | V, P | `errors.spec.ts`, `parity.spec.ts` |
| T-P4 | P | `unicode.spec.ts` |
| T-E1 | P | `example.spec.ts` |
| T-E2 | P | `example.spec.ts` |
| T-B1 | Script, CI | `scripts/build-runtime-browser.ts --check`, gated in the Linux Node 24 CI job (S11); `bundle-budgets.test.ts` pins the budgets |
| T-B2 | V | `built-artifacts.test.ts` |
| T-B3 | V | `built-artifacts.test.ts` |
| T-B4 | V | `built-artifacts.test.ts` |
| T-WL1 | V (fake Worker), P | `cancellation.spec.ts`, `worker-executor.test.ts` |
| T-WL2 | V, P (test Worker that throws on a command) | `lifecycle.spec.ts`, `state.spec.ts`, `worker-executor.test.ts` |
| T-WL3 | V | `worker-executor.test.ts` |
| T-WL4 | V | `worker-executor.test.ts` |
| T-WL5 | V | `worker-executor.test.ts`, cases "ready before hello (L7)" and "a duplicate ready (L7)" (not cited by ID) |
| T-WL6 | V | `worker-executor.test.ts` |
| T-WL7 | V | `worker-executor.test.ts` |
| T-WL8 | V | `worker-integration.test.ts`, `worker-runtime.test.ts` |
| T-WL9 | V | `client.test.ts`, `worker-executor.test.ts` |
| T-WL10 | V | `worker-executor.test.ts` "ready without buildId (L15)", and the V1 cases in `protocol.test.ts` (not cited by ID) |
| T-WL11 | V | `worker-executor.test.ts` |
| T-WL12 | V | `worker-executor.test.ts` |
| T-WL13 | V | `scheduler.test.ts` |
| T-G1 | V, P | `hydration.spec.ts`, `client-local.test.ts`, `host.test.ts`, `scheduler.test.ts` |
| T-G2 | V (scripted fake Worker) | `worker-executor.test.ts` |
| T-G3 | V (host in-process) | `host-late-completion.test.ts` |
| T-G4 | V | `client-core-spy.test.ts`, `scheduler.test.ts` |
| T-G5 | V, P (deploy swap) | `deploy.spec.ts`, `client-local.test.ts`, `scheduler.test.ts` |
| T-G6 | V, P | `hydration.spec.ts`, `client-local.test.ts`, `host.test.ts` |
| T-G7 | V | `client-local.test.ts`, `docstore.test.ts`, `host.test.ts` |
| T-ER1 | V, P (subset) | `errors.spec.ts`, `client-local.test.ts` |
| T-ER2 | V, P | `parity.spec.ts`, `client-local.test.ts`, `worker-integration.test.ts` |
| T-ER3 | V | `client-local.test.ts`, `errors.test.ts` |
| T-ER4 | V | `client-core-spy.test.ts`, `client-local.test.ts` |
| T-ER5 | V | `errors.test.ts` |
| T-ER6 | V | `client-core-spy.test.ts` |
| T-ER7 | V | `client-local.test.ts`, `client.test.ts` |

## 7. Known gaps

- No gap remains open.
- **T-K10, closed after acceptance** (a chunk missing a document the index points to, with integrity `'unavailable'`, must give core `DOCSTORE_INVALID`). At acceptance (`800de7a`) no runtime-level test existed; core's own `search.test.ts` covered the error, which is not equivalent. The test-only commit `16cfcd6` added one in `client-local.test.ts`. It runs the client on the main thread without `crypto.subtle`, so integrity is `'unavailable'` and **no SHA-256 verification takes place**. The chunk holding one document is served with that document removed, padded to its declared length, with the manifest unchanged. Asserted: the search rejects with the caller's `YourSearchError` `DOCSTORE_INVALID`; the client stays `ready` with integrity `'unavailable'`; documents in other chunks are still served. The test covers only this integrity-unavailable path: with verification available, the same chunk fails as `INDEX_INTEGRITY_FAILED` instead. It runs in the Vitest suites (Node), not in the browsers.
- Seven IDs are covered without citing their ID in the test (T-M7, T-O1, T-D5, T-W12, T-B1, T-WL5, T-WL10). The table above names the covering tests.

## 8. Known browser limitations

These are properties of the engines (or of Playwright's builds), recorded in the tests as annotations or comments:

- **WebKit on Windows does not reuse cached responses** (Playwright's WebKit 27.2). T-I4 cannot show there that a retry bypasses an `immutable` cached copy, and T-R4 cannot show that the manifest is revalidated rather than refetched. Both record a "limitation" annotation in WebKit; Chromium and Firefox must pass the full check. On Linux WebKit the check is not known to be limited; the CI annotations do not show it.
- **Browsers retry a GET after a connection reset on a reused connection** (Chromium and WebKit once, Firefox several times). Tests never count requests for a reset path.
- **Firefox appears to close a dedicated Worker that nothing references.** A Worker leaving `page.workers()` does not by itself prove `terminate()` ran there; the destroy and crash tests check other evidence (aborted connections, factory calls).
- **`Content-Length` larger than the body:** the Windows engines treat the early close as a failed body (`INDEX_FETCH_FAILED`); Linux WebKit delivers the bytes that arrived, which equal the declared size, so the client is `ready` with verified integrity. Both are correct (T-S5).
- **Cross-origin redirect without CORS:** the browser blocks it before the runtime sees a response, so it is a retryable network failure; the runtime's own non-retryable origin check needs a CORS-enabled origin to be reached (T-O4).
- **CSP `worker-src 'none'`:** all three engines report the blocked Worker through its `error` event (fallback `'failed'`); none throws from `new Worker()` (T-W4).
- **`requestIdleCallback`** is missing in WebKit, so `preload: 'idle'` uses the `setTimeout` fallback there (T-C3).
- **Insecure contexts** are tested in Chromium only (T-I3), through a host name mapped to 127.0.0.1.
- **Coverage limits** (planning review section 9): Playwright's WebKit is not Safari; iOS is not covered (a manual M5 check). The Unicode record (T-P4) found no boundary: every engine, Node included, treats the Unicode 15.0 to 17.0 letters tested as letters.

## 9. Measurements

**Bundle sizes** (gzip level 9, esbuild 0.28.2; identical on local Windows Node 24.23.0 and in the authoritative Linux Node 24 CI job):

| Group | Raw | Gzip | Budget |
| --- | --- | --- | --- |
| Worker (`worker.js`) | 62,926 | 21,592 | 22,000 |
| Client initial load (standalone entry + shared chunk) | 18,525 | 6,356 | 6,750 |
| Bundler-consumer initial load (`dist/index.js` bundled in memory) | 18,525 | 6,359 | 6,750 |
| Main-thread fallback | 60,224 | 20,734 | 21,500 |

Diagnostics only (minified bytes before gzip): the Worker is 48,216 engine (core and MiniSearch) and 14,709 runtime; the client initial load 109 engine (core's error class) and 18,199 runtime; the fallback 48,109 engine and 11,986 runtime.

**Browser smoke performance** (non-gating, development machine, not a reference profile): see section 9.1.

### 9.1 Browser smoke-performance record

Result file: `benchmarks/results/2026-12-12-800de7a-dirty-win32-node24-browser-smoke.json` (schema `yoursearch-browser-smoke/1`). **development machine, not a reference profile**; it gates nothing and does not run in CI. Machine: Intel(R) Core(TM) i7-10510U CPU @ 1.80GHz, 8 logical cores, 15.8 GB, Windows_NT 10.0.26300 (win32, x64); Node v24.23.0; Playwright 1.65.2 with Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2. Build: `800de7a-dirty` (the runtime at `800de7a`, byte-identical bundles; the tree was dirty only with the uncommitted S12 documentation and harness). Run with `pnpm bench:browser` (1 warm-up pass, 3 measured passes).

Corpora: **synthetic-1k** (1000 documents, index 3,382,020 bytes, 17 chunks, 360 searches and 65 suggestions per pass); **project-mixed** (10 documents, index 13,123 bytes, 1 chunk, 9 searches and 5 suggestions per pass).

**Timing** (page clock, milliseconds; Worker-mode times include the Worker round trip):

| Browser | Corpus | Mode (observed execution) | Load | First result | Search p50 / p95 / p99 | Suggest p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- |
| chromium | synthetic-1k | worker (worker) | 970.61 | 1192.3 | 22.29 / 62.61 / 90 | 0.47 / 1.595 |
| chromium | synthetic-1k | main-thread (main-thread) | 921.16 | 1162.05 | 6.655 / 13.565 / 19.26 | 0.035 / 0.235 |
| chromium | project-mixed | worker (worker) | 73.47 | 116.13 | 0.88 / 1.49 / 2.115 | 0.315 / 0.805 |
| chromium | project-mixed | main-thread (main-thread) | 65.38 | 102.05 | 0.695 / 1.4 / 1.68 | 0.085 / 0.155 |
| firefox | synthetic-1k | worker (worker) | 3329.34 | 3532.06 | 7.6 / 13.08 / 16.66 | 0.3 / 0.56 |
| firefox | synthetic-1k | main-thread (main-thread) | 1339.22 | 1484.26 | 7.16 / 12.76 / 15.92 | 0.1 / 0.34 |
| firefox | project-mixed | worker (worker) | 166.42 | 222.76 | 1.76 / 4.2 / 4.64 | 0.58 / 2.06 |
| firefox | project-mixed | main-thread (main-thread) | 68.92 | 113.58 | 1.54 / 3.12 / 3.74 | 0.26 / 0.82 |
| webkit | synthetic-1k | worker (worker) | 1034 | 1196.22 | 16.14 / 30.4 / 45.86 | 15.62 / 18.14 |
| webkit | synthetic-1k | main-thread (main-thread) | 1184 | 1388.32 | 5.94 / 11.12 / 14.2 | 0.02 / 0.2 |
| webkit | project-mixed | worker (worker) | 105.4 | 161.32 | 15.34 / 16.52 / 17.98 | 15.34 / 16.06 |
| webkit | project-mixed | main-thread (main-thread) | 106.36 | 168.02 | 1.62 / 3.06 / 3.62 | 0.1 / 0.24 |

**Load phases** (the runtime's User Timing measures, milliseconds, read where the index was loaded: the Worker or the page):

| Browser | Corpus | Mode | manifest | index-fetch | verify | parse | open |
| --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | synthetic-1k | worker | 28.63 | 60.19 | 83.99 | 256.68 | 468.43 |
| chromium | synthetic-1k | main-thread | 31.36 | 57.87 | 62.13 | 311.35 | 413.59 |
| chromium | project-mixed | worker | 17.07 | 5.69 | 1.15 | 1.54 | 10.57 |
| chromium | project-mixed | main-thread | 16.51 | 6.54 | 1.04 | 1.17 | 9.01 |
| firefox | synthetic-1k | worker | 65.98 | 114.9 | 88.7 | 1666.88 | 763.04 |
| firefox | synthetic-1k | main-thread | 20.94 | 38.28 | 54.62 | 655.42 | 532.4 |
| firefox | project-mixed | worker | 20.96 | 14 | 1.36 | 1.12 | 19.82 |
| firefox | project-mixed | main-thread | 15.78 | 7.42 | 0.9 | 0.56 | 11.68 |
| webkit | synthetic-1k | worker | 26.94 | 99.1 | 65.52 | 416.64 | 370.64 |
| webkit | synthetic-1k | main-thread | 24.96 | 105.64 | 59.06 | 518.32 | 447.64 |
| webkit | project-mixed | worker | 22.58 | 10.6 | 2.58 | 1.52 | 15.5 |
| webkit | project-mixed | main-thread | 32.54 | 13.38 | 13.5 | 1.16 | 13.36 |

**Memory, Chromium only** (Firefox and WebKit: unavailable, recorded as such). The two columns use **different instrumentation** and must not be compared with each other, nor across modes for the peak:

- *Steady:* `performance.measureUserAgentSpecificMemory()` after loading and the queries, in a cross-origin-isolated page, with `--enable-blink-features=ForceEagerMeasureMemory`, using the full Chromium build in new headless mode (the default headless shell refuses the API). It covers the page and its Worker, with the same instrumentation in both modes. The value above the page baseline (measured before the client existed) is shown.
- *Main-thread peak during load:* V8 heap `usedSize` polled through the DevTools Protocol (`Runtime.getHeapUsage`) while `preload()` and the first search ran, main-thread mode only. It is a **sampled lower bound**: the page answers between tasks, so long synchronous phases are sampled sparsely (synthetic-1k: 21 samples, about 56 ms apart). Page JS heap only. The Worker's peak is not measured (deferred to M5).

| Corpus | Mode | Steady, above page baseline (total) | Steady by scope | Main-thread peak above baseline |
| --- | --- | --- | --- | --- |
| synthetic-1k | worker | 18.5 MiB (19.5 MiB) | unattributed 0.9 MiB, DedicatedWorkerGlobalScope 18.1 MiB, Window 0.4 MiB | unavailable (Worker peak memory is deferred to M5 (planning review section 10.2)) |
| synthetic-1k | main-thread | 18.0 MiB (19.0 MiB) | unattributed 0.8 MiB, Window 18.2 MiB | 28.0 MiB (21 samples) |
| project-mixed | worker | 1.3 MiB (2.3 MiB) | DedicatedWorkerGlobalScope 1.2 MiB, Window 0.9 MiB, unattributed 0.3 MiB | unavailable (Worker peak memory is deferred to M5 (planning review section 10.2)) |
| project-mixed | main-thread | 0.9 MiB (1.9 MiB) | Window 1.6 MiB, unattributed 0.3 MiB | 1.0 MiB (19 samples) |

**Observations, not conclusions:** in this run, Worker-mode round trips were slower than main-thread ones in Chromium (synthetic-1k search p50 22.3 against 6.7 ms) and in WebKit, where every Worker round trip, search or suggestion, took at least about 15 ms (project-mixed search p50 15.3 against 1.6 ms on the main thread), and the Firefox Worker parsed the synthetic index more slowly than its main thread. These are single runs on one machine; whether they come from message passing, structured cloning of result pages, or scheduling is an M5 question.

## 10. Acceptance evidence

- **Full CI run** [48860352666](https://github.com/Mahipkaushal/yoursearch/actions/runs/48860352666) on `800de7a` (TD-27):
  - attempt 1 (2026-12-11): GitHub cancelled both macOS jobs before they started ("not acquired by Runner of type hosted"); every other job passed;
  - attempts 2 and 3 (2026-12-12): every job passed, namely the six test jobs (Linux, macOS, and Windows x Node 22 and Node 24), `browsers (ubuntu-latest, Node 24)`, and the cross-platform determinism comparison over six reports from the same attempt.
- **Partial run** [48857906091](https://github.com/Mahipkaushal/yoursearch/actions/runs/48857906091) on `800de7a` (push): passed.
- **Earlier partial run** [48856332494](https://github.com/Mahipkaushal/yoursearch/actions/runs/48856332494) on `4f38c9e`: failed on T-S5 in Linux WebKit (section 8), fixed by `800de7a`.
- **Full CI run** [48947483809](https://github.com/Mahipkaushal/yoursearch/actions/runs/48947483809) on `52862d6` (the S12 head, including the T-K10 test and its documentation; 2026-12-12, attempt 1): every job passed, namely the six test jobs, `browsers (ubuntu-latest, Node 24)` (runtime suites 324 passed and 12 skipped, the Chromium-only T-I3 tests; example suite 6 passed), and the cross-platform determinism comparison over six reports from this run. Bundle sizes unchanged.
- **Push run** [48945620992](https://github.com/Mahipkaushal/yoursearch/actions/runs/48945620992) on `52862d6`: failed before any test ran, at the step that installs the browsers' Linux system packages (the same step passed in the push run on `16cfcd6` four minutes earlier and in the full run above). No test failed.
- **Push run** [48945315821](https://github.com/Mahipkaushal/yoursearch/actions/runs/48945315821) on `16cfcd6`: passed.
- **Merge:** PR #4 (merge commit `4994515`) merged M3 through `800de7a` into `main` on 2026-12-12.

## 11. Deferred and open items

| Item | Where it goes |
| --- | --- |
| Whether `bundle-size-report.json` and tsc's `.tsbuildinfo` belong in the published `dist` | M5 publication preparation |
| GitHub actions at `@v4` (`checkout`, `setup-node`, `upload-artifact`, `cache`, `pnpm/action-setup`) warn that Node 20 is deprecated and are forced onto Node 24 | CI maintenance, separate change |
| The S9 CSP test's control request uses port 9, which browsers block before CSP applies; it passes in all three engines but is less robust than the example's port 59999 | Test maintenance, separate change |
| Budgets are M3 budgets | Reviewed again at M5 (M3-D11) |
| Reference browser performance profiles, calibration, Worker peak memory | M5 (planning review section 10.2) |
| Real Safari and iOS check | M5 manual check |
| No-progress load timeout (T3) | Revisit with M5 data |
| Automatic one-time reload after a chunk 404 reveals a new `buildId` | Open, not planned for v0.1 (planning review section 12) |
