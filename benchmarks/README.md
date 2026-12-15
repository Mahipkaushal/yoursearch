# Benchmarks

- **Core algorithm benchmarks (M1):** below.
- **Browser smoke-performance harness (M3):** see "Browser smoke harness" at the end.

## Core algorithm benchmarks (M1)

`pnpm bench:core` builds `@yoursearch/core` and runs `src/run-core.ts` in Node.js on seeded synthetic corpora (default 1k, 10k, and 50k documents).

**Scope.** These are core algorithm measurements in Node.js. Browser download, JSON parsing, deserialization, and memory are measured separately in M5 (`docs/SECURITY_AND_PERFORMANCE.md`, section 5). **Don't compare Node numbers directly with browser numbers.** Corpus sizes are measurement points, **not capacity claims**.

## Method (results schema version 3)

| Aspect          | How it is measured                                                                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build           | One `buildIndex` run per size                                                                                                                            |
| Sizes           | Index and document store: uncompressed, gzip (level 6), brotli (quality 11), each checked against the size budgets (uncompressed 25 MiB, gzip 5 MiB)     |
| Parse and open  | 5 runs each in Node.js. Not the browser loading benchmark.                                                                                               |
| Cold queries    | The first execution of each query on a freshly opened index. The JIT is already warm from earlier work in the process.                                   |
| Warm queries    | 2 warm-up passes (`--warmup`), then 5 measured passes (`--passes`)                                                                                       |
| Keystroke       | `search(q)` immediately followed by `suggest(q)`, for every prefix of 10 mid-frequency words: the cost a type-ahead UI pays per keystroke                |
| Memory          | `heapUsed` after two forced garbage collections (requires `--expose-gc`) at each stage: baseline, after build, the opened index, after queries           |
| Reproducibility | SHA-256 of the generated corpus and of the query set. Generator version, settings, and method are all recorded.                                          |
| Environment     | CPU model and speed, logical cores, memory, OS and release, Node.js, V8, ICU and Unicode versions, flags, heap limit, git SHA (`--git-sha` overrides it) |

Query categories: common and rare single terms, multi-term, type-ahead prefixes, typos, code identifiers, filter-heavy, broad queries with and without facets, zero-result, suggestions, keystroke, and `search-all` (every search query, for overall p50/p95/p99). Schema 3 also records cold suggestions and the completion dictionary's term count.

`--prefix-min-length N` overrides `query.prefixMinLength` for same-session A/B comparisons (the result file name gets a `-prefixminN` suffix).

The synthetic corpus (`src/synthetic.ts`) uses a Zipf(1) vocabulary with about 8% code identifiers and a long-tailed length distribution (mean about 330 words). It uses only integer arithmetic and division, so it is identical on every platform. Its syllable-built vocabulary shares prefixes heavily, which makes short type-ahead prefixes a worst case.

**Noise.** Laptops throttle. Compare runs only from the same machine and session, and interleave A/B variants when evaluating a change.

Run a subset with `node --expose-gc benchmarks/src/run-core.ts --sizes 1000,10000` after `pnpm build`.

## Browser smoke harness (M3)

`pnpm bench:browser` builds the workspace and runs `src/run-browser-smoke.ts`: the built standalone runtime in Chromium, Firefox, and WebKit (Playwright), each in the Worker mode and the main-thread mode, on the M1 synthetic corpus at 1,000 documents and on `fixtures/project-mixed` (built with the workspace CLI). It uses only the public client API.

**Scope.** Non-gating, not run in CI. Results are **development-machine measurements, not a reference profile**, and never a capacity or performance claim. Reference browser profiles, CPU and network throttling, and the Worker's peak memory are M5 work (`docs/SECURITY_AND_PERFORMANCE.md`, section 5).

| Measurement                  | How                                                                                                                                                                          | Where available                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Load, time to first result   | `performance.now()` in the page around `preload()` and the first `search()`                                                                                                  | All browsers                                    |
| Load phases                  | The runtime's User Timing measures (`yoursearch:manifest`, `index-fetch`, `verify`, `parse`, `open`), read from the Worker or the page, wherever the index was loaded        | All browsers                                    |
| Resources                    | Resource Timing sizes and durations of the artifacts                                                                                                                         | All browsers                                    |
| Queries                      | Sequential round trips of `search` and `suggest` per category (p50, p95, p99), after warm-up passes (`--warmup`, default 1; `--passes`, default 3)                           | All browsers                                    |
| Steady memory                | `performance.measureUserAgentSpecificMemory()` in a cross-origin-isolated page (the harness server sends COOP and COEP), page and Worker, same instrumentation in both modes | Chromium only (full build in new headless mode) |
| Main-thread peak during load | V8 heap `usedSize` polled through the DevTools Protocol; a sampled lower bound                                                                                               | Chromium, main-thread mode only                 |

Anything a browser cannot provide is written as `{ "available": false, "reason": ... }`. The steady and peak figures use different instrumentation and are not comparable with each other. Each run gets a fresh browser context, and the server sends `cache-control: no-store`, so every load downloads the artifacts again.

Output: `results/<date>-<sha>-<platform>-node<major>-browser-smoke.json` (schema `yoursearch-browser-smoke/1`), with the environment (OS, CPU, memory, Node, Playwright and browser versions, git SHA) and the corpora (document counts, `buildId`, sizes, query counts, hashes).
