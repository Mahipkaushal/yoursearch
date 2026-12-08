# Core algorithm benchmarks (M1)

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

The synthetic corpus (`src/synthetic.ts`) uses a Zipf(1) vocabulary with about 8% code identifiers and a long-tailed length distribution (mean ≈ 330 words). It uses only integer arithmetic and division, so it is identical on every platform. Its syllable-built vocabulary shares prefixes heavily, which makes short type-ahead prefixes a worst case.

**Noise.** Laptops throttle. Compare runs only from the same machine and session, and interleave A/B variants when evaluating a change.

Run a subset with `node --expose-gc benchmarks/src/run-core.ts --sizes 1000,10000` after `pnpm build`.
