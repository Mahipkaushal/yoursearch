# M5 Step S6: Browser Performance Report

> Status: implemented 2026-12-28, accepted by the maintainer 2026-12-29. Criteria F.1 to F.3 of the [M5 planning review](./M5_PLANNING_REVIEW.md) section 11, with the decisions D-9 and open items 5 and 6 of TECHNICAL_DECISIONS TD-31.
>
> Measured on one development laptop. The numbers describe that machine and these corpora. They are not a guarantee, and no number of documents is claimed as supported.

## 1. Result

- **No release blocker.** All 24 combinations of corpus, profile, browser, and mode loaded with a verified index in the mode they were asked for. No page crashed, no search failed, and memory did not keep growing.
- **An index over the limit is refused, not half loaded.** With the default client limit, the 10,000-document index ends in `INDEX_TOO_LARGE` in all three browsers, before the download.
- **The desktop goal is met inside the default limits.** From the key press to the painted results, p95 is 18 to 33 ms without the debounce (goal: 50 ms, TD-25). The default debounce adds its 120 ms: p95 150 to 153 ms.
- **The phone goal is narrowly missed when the search itself is slowed down.** p95 is 112 ms (documentation) and 108 ms (1,000 documents) on the main thread (goal: 100 ms). In the Worker it is 68 and 61 ms, but that is a lower bound (section 2).
- **10,000 documents are over the limits, and the numbers support the limits.** On the phone profile, that index needs about 10 seconds or more before the first search.
- **Nothing was changed because of these numbers:** no limit, no budget, no default (F-4, TD-31 open item 5). Missed goals are recorded and do not block (open item 6).

## 2. How it was measured

`pnpm bench:browser` (`benchmarks/src/run-browser-smoke.ts`), extended in this step. [benchmarks/README.md](../../benchmarks/README.md) has the full method, and every result file repeats it. The packages were those of commit `6b517c9`; `-dirty` in the file names comes from the harness itself, and each file records that `packages/` did not differ.

- **Machine:** Intel Core i7-10510U (4 cores, 8 threads), 15.8 GiB of memory, Windows 11, on mains power. Node.js 24.23.0, Playwright 1.65.2 with Chromium 159.0.8154.6, Firefox 159.0, WebKit 27.2.
- **Desktop profile:** no throttling, all three browsers.
- **Phone profile:** Chromium with 4x CPU throttling and the "Fast 4G" network of Chrome DevTools (about 8.1 Mbit/s down, 165 ms latency).
- **Modes:** the search in a Web Worker (the default), and on the main thread (the fallback).

| Corpus | Documents | Index, raw | Index, gzip | Document store |
| --- | --- | --- | --- | --- |
| Documentation | 41 | 0.38 MiB | 0.09 MiB | 0.2 MiB in 1 chunk |
| 1,000 docs | 1,000 | 3.23 MiB | 0.80 MiB | 4.0 MiB in 17 chunks |
| 10,000 docs (diagnostic) | 10,000 | 27.50 MiB | 7.52 MiB | 40.1 MiB in 163 chunks |

The documentation corpus is the search index of our own site, the most realistic of the three. The other two are the synthetic corpus of M1. The 10,000-document one runs as a diagnostic with the client limit raised to 28 MiB, and is built without the budgets of the CLI. The 50,000 documents of D-9 were not run in a browser: that size is a stress test and no support commitment.

**Three limits of the measurement:**

1. **Chromium does not slow Workers down.** Its CPU throttling works on pages only, which was measured before the harness relied on it. In the phone profile the Worker therefore searches at full speed, and its times are a **lower bound**. The main-thread rows show what the same search costs on a slowed CPU. A real phone, which is slow in both places, probably lies between the two or near the main-thread rows.
2. **The throttled page is slower than 4x.** The same loop took 4.9 to 6.4 times as long on the page as in the Worker. The main-thread rows of the phone profile are therefore rather too slow than too fast.
3. **The machine is not constant.** The same loop took 184 to 417 ms on unthrottled Chromium and Firefox pages in the desktop runs, because a laptop changes its clock speed. Differences below a factor of about two between two rows mean nothing. That covers most Worker and main-thread pairs of the desktop table.

## 3. Loading and searching through the client

"Ready" is from `preload()` to a usable index, in a fresh browser context with nothing cached. "First result" also includes the first search and the download of its result texts. "First time" runs each search once; "repeated" is every later pass.

**Desktop**

| Corpus | Browser, mode | Ready, median (min to max) | First result, median | Search, first time p50 / p95 | Search, repeated p50 / p95 |
| --- | --- | --- | --- | --- | --- |
| Documentation | Chromium, Worker | 235 ms (53 to 302) | 400 ms | 10.2 / 17.3 ms | 9.6 / 15.3 ms |
| Documentation | Chromium, main thread | 46 ms (44 to 91) | 86 ms | 8.7 / 15.6 ms | 8.8 / 14.2 ms |
| Documentation | Firefox, Worker | 188 ms (68 to 216) | 307 ms | 13.3 / 22.3 ms | 11.9 / 23.0 ms |
| Documentation | Firefox, main thread | 112 ms (64 to 138) | 188 ms | 10.8 / 18.6 ms | 11.2 / 17.6 ms |
| Documentation | WebKit, Worker | 131 ms (93 to 155) | 209 ms | 15.5 / 20.4 ms | 15.6 / 16.3 ms |
| Documentation | WebKit, main thread | 108 ms (79 to 137) | 175 ms | 13.2 / 28.0 ms | 11.0 / 18.1 ms |
| 1,000 docs | Chromium, Worker | 209 ms (171 to 227) | 277 ms | 3.8 / 6.4 ms | 3.4 / 5.3 ms |
| 1,000 docs | Chromium, main thread | 371 ms (265 to 398) | 483 ms | 5.2 / 9.6 ms | 4.5 / 7.5 ms |
| 1,000 docs | Firefox, Worker | 638 ms (434 to 692) | 702 ms | 5.6 / 9.2 ms | 5.1 / 8.0 ms |
| 1,000 docs | Firefox, main thread | 788 ms (442 to 860) | 859 ms | 5.0 / 8.4 ms | 4.9 / 7.9 ms |
| 1,000 docs | WebKit, Worker | 527 ms (415 to 734) | 612 ms | 15.6 / 16.4 ms | 15.7 / 16.5 ms |
| 1,000 docs | WebKit, main thread | 357 ms (309 to 444) | 416 ms | 3.1 / 6.0 ms | 2.8 / 4.8 ms |
| 10,000 docs (diagnostic) | Chromium, Worker | 1,280 ms (863 to 1,467) | 1,380 ms | 32.9 / 56.0 ms | 35.4 / 60.7 ms |
| 10,000 docs (diagnostic) | Chromium, main thread | 743 ms (740 to 837) | 808 ms | 34.1 / 56.1 ms | 35.4 / 60.2 ms |
| 10,000 docs (diagnostic) | Firefox, Worker | 3,312 ms (3,052 to 4,276) | 3,429 ms | 61.4 / 186.6 ms | 74.9 / 219.1 ms |
| 10,000 docs (diagnostic) | Firefox, main thread | 3,512 ms (2,994 to 3,763) | 3,639 ms | 46.6 / 85.6 ms | 43.4 / 84.6 ms |
| 10,000 docs (diagnostic) | WebKit, Worker | 3,515 ms (3,255 to 3,520) | 3,656 ms | 53.1 / 80.1 ms | 55.4 / 84.7 ms |
| 10,000 docs (diagnostic) | WebKit, main thread | 4,306 ms (4,123 to 4,368) | 4,465 ms | 95.1 / 140.5 ms | 83.0 / 126.6 ms |

In WebKit with the Worker, even searches without results take 14 to 16 ms, so answers from the Worker seem to arrive in steps of a frame. The search is not what costs the time there.

**Phone profile (Chromium)**

| Corpus | Browser, mode | Ready, median (min to max) | First result, median | Search, first time p50 / p95 | Search, repeated p50 / p95 |
| --- | --- | --- | --- | --- | --- |
| Documentation | Chromium, Worker | 726 ms (717 to 742) | 1,038 ms | 16.2 / 28.9 ms | 14.8 / 28.6 ms |
| Documentation | Chromium, main thread | 1,006 ms (945 to 1,111) | 1,617 ms | 58.5 / 122.8 ms | 51.1 / 97.8 ms |
| 1,000 docs | Chromium, Worker | 2,179 ms (1,627 to 2,486) | 3,109 ms | 6.8 / 16.3 ms | 6.4 / 14.2 ms |
| 1,000 docs | Chromium, main thread | 2,283 ms (2,258 to 2,590) | 3,259 ms | 17.1 / 34.3 ms | 16.1 / 39.5 ms |
| 10,000 docs (diagnostic) | Chromium, Worker | 9,779 ms (9,730 to 10,060) | 10,887 ms | 78.2 / 449.0 ms | 55.3 / 92.9 ms |
| 10,000 docs (diagnostic) | Chromium, main thread | 16,913 ms (14,302 to 19,321) | 18,355 ms | 296.0 / 611.8 ms | 210.0 / 384.9 ms |

- **Goal "ready under 1 second" for small indexes on the phone profile** (SECURITY_AND_PERFORMANCE section 4.4): met for the documentation index in the Worker (726 ms), and missed by 6 ms on the main thread (1,006 ms). The goal does not cover the 1,000-document index, which is over the 2 MiB of that tier.
- **For larger indexes, the download dominates:** 1.0 of 2.2 seconds with 1,000 documents, 8.3 of 9.8 seconds with 10,000 (Worker).
- **Broad searches with filters or facets,** reported separately as section 4.4 asks (Chromium, repeated, the higher p95 of the two categories): desktop 15 ms for the documentation and 8 ms for 1,000 documents; phone profile on the main thread 76 and 53 ms.
- The documentation index is smaller than the 1,000-document one, but its searches take longer. Its documents are much longer, so preparing the excerpts is the likely reason. That was not examined.

## 4. From the key press to the results on the page

`SearchBox` and `SearchResults` with production React in Chromium, typed with real key events. The clock starts at the time stamp of the key press and stops after the frame that shows the results.

**Desktop**

| Corpus | Mode | No debounce, first time p50 / p95 | No debounce, repeated p50 / p95 | 3-character prefix, repeated p95 | Default debounce, repeated p50 / p95 | ... from sending the search, p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- |
| Documentation | Worker | 32 / 34 ms | 32 / 33 ms | 33 ms | 148 / 150 ms | 18 / 20 ms |
| Documentation | main thread | 16 / 25 ms | 16 / 18 ms | 21 ms | 148 / 150 ms | 18 / 19 ms |
| 1,000 docs | Worker | 32 / 36 ms | 32 / 33 ms | 33 ms | 148 / 153 ms | 19 / 23 ms |
| 1,000 docs | main thread | 15 / 38 ms | 15 / 19 ms | 22 ms | 148 / 152 ms | 18 / 20 ms |
| 10,000 docs (diagnostic) | Worker | 49 / 212 ms | 34 / 169 ms | 254 ms | 150 / 211 ms | 19 / 77 ms |
| 10,000 docs (diagnostic) | main thread | 38 / 170 ms | 42 / 147 ms | 232 ms | 150 / 230 ms | 20 / 99 ms |

**Phone profile**

| Corpus | Mode | No debounce, first time p50 / p95 | No debounce, repeated p50 / p95 | 3-character prefix, repeated p95 | Default debounce, repeated p50 / p95 | ... from sending the search, p50 / p95 |
| --- | --- | --- | --- | --- | --- | --- |
| Documentation | Worker | 45 / 81 ms | 45 / 68 ms | 79 ms | 180 / 344 ms | 39 / 58 ms |
| Documentation | main thread | 70 / 129 ms | 73 / 112 ms | 132 ms | 218 / 389 ms | 74 / 124 ms |
| 1,000 docs | Worker | 55 / 321 ms | 42 / 61 ms | 62 ms | 183 / 398 ms | 34 / 62 ms |
| 1,000 docs | main thread | 40 / 342 ms | 41 / 108 ms | 138 ms | 191 / 433 ms | 45 / 109 ms |
| 10,000 docs (diagnostic) | Worker | 302 / 978 ms | 93 / 319 ms | 446 ms | 212 / 475 ms | 61 / 220 ms |
| 10,000 docs (diagnostic) | main thread | 383 / 2,075 ms | 195 / 1,723 ms | 2,161 ms | 465 / 2,737 ms | 297 / 2,589 ms |

- **Do not read the default-debounce column of the phone profile as the real delay.** Chromium's CPU throttling makes timers late. On an empty page without any YourSearch code, `setTimeout(120)` took 233 ms (p50) and 420 ms (p95) at 4x, against 132 and 134 ms without throttling. The last column leaves the timer out: the real delay is about that value plus 120 ms.
- **The first search for new results is slower on the phone network,** p95 above 300 ms with 1,000 documents, because the result texts are downloaded in chunks when they are first shown. After that they are cached.
- **The debounce does its job.** With 100 ms between the keys, the default sends one search per word (up to 14 result lists for 100 keys). Without it, inside the default limits, every key got its results on the page, and the last one was not later for it.
- **Short prefixes are the worst case,** as in the Node.js measurements of TD-25. With 10,000 documents, a 3-character prefix has a p95 of 254 ms on the desktop.

**The debounce stays at 120 ms (M4-D13).** Nothing here calls for a change, and tuning it is in the backlog (F-6).

## 5. Memory (Chromium)

| Corpus | Mode | After loading and searching | 6 blocks of 100 searches, change after block 2 | Search box, change after block 2 | Peak page heap while loading |
| --- | --- | --- | --- | --- | --- |
| Documentation | Worker | 5.3 MiB | +0.04 MiB | +0.05 MiB | not measured |
| Documentation | main thread | 4.9 MiB | +0.03 MiB | -0.51 MiB | 8.9 MiB |
| 1,000 docs | Worker | 19.4 MiB | +0.04 MiB | +0.09 MiB | not measured |
| 1,000 docs | main thread | 19.0 MiB | +0.01 MiB | +0.58 MiB | 28.9 MiB |
| 10,000 docs (diagnostic) | Worker | 79.9 MiB | +0.03 MiB | +0.62 MiB | not measured |
| 10,000 docs (diagnostic) | main thread | 79.5 MiB | +0.03 MiB | +0.28 MiB | 158.5 MiB |

- The first two blocks fill the caches. After that, the same searches change the memory by at most 0.62 MiB in any run, including the phone profile. The harness reports a blocker when growth is above 1 MiB, above 5 % of the memory in use, and still going on.
- An index needs about 6 times its raw size with 1,000 documents, and about 3 times with 10,000. The Node.js measurements of M1 were higher (8 and 5 times).
- The peak while loading was measured on the page only, and is a lower bound. The peak of a Worker is not measured (deferred, F-6).

## 6. Budgets and goals (F-4)

| Item | Outcome |
| --- | --- |
| Client limit 25 MiB, build limits 25 MiB raw and 5 MiB gzip | Unchanged for v0.1.0 |
| Bundle budgets of M3 (M3-D11) | Unchanged for v0.1.0 |
| UI budget | None (M4-D20) |
| Desktop: p95 under 50 ms | Met inside the limits, without the debounce |
| Phone profile: p95 under 100 ms | Met in the Worker (lower bound); missed on the main thread, 108 and 112 ms |
| Phone profile: small index ready in 1 second | Met in the Worker; 1,006 ms on the main thread |

The build warns above 10 MiB raw or 2 MiB gzip. These measurements fit that: between 1,000 documents (0.8 MiB gzip, about 2 seconds until ready on the phone profile) and 10,000 (7.5 MiB, about 10 seconds), the wait becomes unpleasant.

## 7. Does the check find failures?

The harness exits with an error when a release criterion fails. Two failures were planted to test that, and both were reported: memory that grows with every search, and a Worker file that throws, so that the client fell back to the main thread. `benchmarks/test/stats.test.ts` covers the growth rule.

## 8. Result files

In `benchmarks/results/`, one per profile and corpus: `2026-12-28-6b517c9-dirty-win32-node24-browser-<desktop|mobile>-<documentation|synthetic-1k|synthetic-10k>.json`.

The documentation corpus contains some of the project documents that this step edits, so building it again gives another `buildId` than the one in the files.

## 9. Not done, after v0.1

As decided in F-6: the full benchmark suite, a public documentation set as a corpus, a performance check in CI, the memory peak of the Worker, throttled Firefox and WebKit, real phones, and tuning the debounce.
