# Benchmarks

- **Core algorithm benchmarks (M1):** below.
- **Browser performance harness (M3, extended in M5 S6):** see "Browser harness" at the end.

## Core algorithm benchmarks (M1)

`pnpm bench:core` builds `@yoursearch/core` and runs `src/run-core.ts` in Node.js on seeded synthetic corpora (default 1k, 10k, and 50k documents).

**Scope.** These are core algorithm measurements in Node.js. The browser harness below measures download, JSON parsing, deserialization, and memory in browsers. **Don't compare Node numbers directly with browser numbers.** Corpus sizes are measurement points, **not capacity claims**.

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

## Browser harness

`pnpm bench:browser` builds the workspace and runs `src/run-browser-smoke.ts`: the built standalone runtime, with the search in a Worker and on the main thread, and the React search box. The results of M5 S6 are in the [performance report](../docs/reviews/M5_S6_PERFORMANCE_REPORT.md).

**Scope.** Not part of CI. The numbers describe the machine they were measured on, never a capacity or a guarantee. Run nothing else at the same time, and compare only runs from the same machine and session.

After `pnpm build`, choose what to run:

```sh
node benchmarks/src/run-browser-smoke.ts --profile desktop
node benchmarks/src/run-browser-smoke.ts --profile mobile
node benchmarks/src/run-browser-smoke.ts --profile mobile --corpora synthetic-10k --loads 3 --passes 2
```

| Option       | Default                          | Values                                                                          |
| ------------ | -------------------------------- | ------------------------------------------------------------------------------- |
| `--profile`  | `desktop`                        | `mobile`: Chromium with 4x CPU throttling and the "Fast 4G" network of DevTools |
| `--corpora`  | `documentation,synthetic-1k`     | also `synthetic-10k`, `synthetic-50k`, `project-mixed`                          |
| `--browsers` | all three (`mobile`: `chromium`) | `chromium`, `firefox`, `webkit`                                                 |
| `--modes`    | `worker,main-thread`             |                                                                                 |
| `--loads`    | 5                                | Loads per run, each in a fresh browser context                                  |
| `--passes`   | 4                                | Passes over the searches and the typed words; the first is reported separately  |

| Measurement                  | How                                                                                                      | Where available                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Load, first result           | `performance.now()` in the page around `preload()` and the first `search()`                              | All browsers                    |
| Load phases, resources       | The runtime's User Timing measures (`yoursearch:*`) and Resource Timing, from where the index was loaded | All browsers                    |
| Searches                     | Sequential round trips of `search` and `suggest` per category                                            | All browsers                    |
| Key press to results         | `SearchBox` and `SearchResults` with production React and real key events, with and without the debounce | Chromium                        |
| Memory, and whether it grows | `performance.measureUserAgentSpecificMemory()`, also after each of 6 blocks of the same searches         | Chromium (full build)           |
| Main-thread peak during load | V8 heap `usedSize` polled through the DevTools Protocol, in a load of its own; a sampled lower bound     | Chromium, main-thread mode only |

Anything a browser cannot provide is written as `{ "available": false, "reason": ... }`.

**CPU throttling does not reach Workers.** Chromium slows down the page only, so the Worker times of the `mobile` profile are a lower bound; the main-thread mode shows the search on a slowed CPU. Throttling also delays timers, so the times with the debounce are too high there: use `sentToPainted`. `calibration` records how slow the page and a Worker really were.

**Failures.** The process exits with 1 on a functional failure: a failed load, an unexpected fallback, a crash, a failed search, a wrong number of rendered results, an error in the console, or memory that keeps growing. They are listed in `functionalFailures`. Times never fail a run.

Output: one file per corpus, `results/<date>-<sha>-<platform>-node<major>-browser-<profile>-<corpus>.json` (schema `yoursearch-browser-smoke/2`). Schema 1, the run of 2026-12-12, sent the files uncompressed and without caching, so its load times are not comparable.
