# YourSearch: Security and Performance

> Status: Accepted (Task 0, revision 2), maintained with the implementation. M0-M3 are implemented and accepted (M2: 2026-12-10; M3: 2026-12-12, merged to `main` by PR #4). M4 (the UI) is accepted (2026-12-23) and merged to `main` by PR #6. M5 (the v0.1.0 release) is in progress (TECHNICAL_DECISIONS TD-31; steps S0 to S3 are implemented, nothing is published): section 2.4 records a parser-time problem that is still open, and section 2.11 and section 5.7 mark the checks that do not exist yet or have not run yet. Sections marked *As implemented* record deviations.
> Related: [ARCHITECTURE.md](./ARCHITECTURE.md), [CONTENT_MODEL.md](./CONTENT_MODEL.md), [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md)

Part A (sections 1-3) covers threats, safeguards, and default limits. Part B (sections 4-5) covers the performance architecture and how it will be measured. Sections about PDF (M6), URL ingestion (M7), and the server (M8) apply when those features are built after v0.1. Each is marked. Every number in this document is a **configurable default or an initial hypothesis**, not a capacity claim. Capacity statements come only from published benchmark runs (section 5).

---

# Part A: Security and Reliability

## 1. Threat Model

### 1.1 Assets

- The build machine and CI runner: file system, environment secrets, cloud metadata endpoints, internal network.
- End users' browsers on sites that embed the search UI.
- Availability of the optional search server.
- Integrity of index artifacts.
- Content the developer did *not* mean to publish.

### 1.2 Trust Boundaries

```mermaid
flowchart LR
  subgraph Trusted["Trusted: developer controlled"]
    CODE["Code config and<br/>custom adapters"]
    DEPS["Installed dependencies"]
  end
  subgraph SemiTrusted["Semi-trusted inputs"]
    FILES["Local content files<br/>md, mdx, json, pdf"]
    JSONCFG["JSON config<br/>may come from PRs"]
  end
  subgraph Untrusted["Untrusted"]
    WEB["Remote URL responses"]
    QUERIES["Search queries<br/>from the public"]
    NET["Network path to<br/>static artifacts"]
  end
  FILES --> BUILD["Build pipeline<br/>bounded, validated"]
  JSONCFG --> BUILD
  WEB -->|"SSRF guard,<br/>caps"| BUILD
  CODE --> BUILD
  BUILD --> ART["Artifacts<br/>hashed, versioned"]
  ART --> RT["Runtimes"]
  NET -->|"integrity check"| RT
  QUERIES -->|"caps, rate limits"| RT
  RT --> UIX["UI<br/>text-only rendering"]
```

Local content is **semi-trusted**: it's the developer's, but it often comes from contributors, generated exports, or third-party PDFs. Parsers are written as if any single file could be hostile.

## 2. Risks and Safeguards

### 2.1 PDF Parsing

*Applies from M6 (after v0.1).*

| Risk | Safeguard |
| --- | --- |
| Code execution through pdf.js font handling (for example CVE-2024-4367 with eval enabled) | Minimum `pdfjs-dist` version above all known advisories. `isEvalSupported: false`. `disableFontFace: true`. `useSystemFonts: false`. Text extraction only, no rendering. |
| Network access triggered while parsing | Local `cMapUrl` and `standardFontDataUrl` from the installed package. No remote URLs are ever passed. Remote PDFs aren't supported. |
| CPU exhaustion or infinite loops on crafted files | Each file is parsed in a `worker_threads` worker with a **per-file timeout** (30 s). The worker is terminated on expiry. |
| Memory exhaustion (decompression bombs in streams, huge pages) | Worker `resourceLimits.maxOldGenerationSizeMb` (512). File size cap (50 MiB). Page cap (500). Extracted text cap per document (section 3). |
| XFA and JavaScript actions | `enableXfa: false`. Annotations and actions are never evaluated. |
| Encrypted or password-protected files | Skipped with a `PDF_ENCRYPTED` diagnostic. No password support. |
| A crash takes down the whole build | Worker failure is a per-document diagnostic, and the pool replaces the worker. `onInvalid` decides whether the build fails. |

### 2.2 Website URL Ingestion

*Applies from M7 (after v0.1).*

- **Explicit URLs only.** No link following, no sitemap expansion in v0.1, and every URL is fetched at most once per build.
- **Allowed schemes:** `https:` by default. `http:` requires `allowHttp: true`. Never `file:`, `ftp:`, `data:`, or anything else.
- URLs with userinfo (`https://user:pass@host`) are rejected. Credentials, cookies, and auth headers are never sent.
- Response handling: content-type allowlist (CONTENT_MODEL section 6.5), streaming **byte cap counted after decompression**, a total timeout, and a cap on the number of URLs.
- Politeness: a global and per-origin concurrency limit, a minimum delay per origin, and a stable `User-Agent: YourSearch/<version> (+<project URL>)`.
- **robots.txt (decided): respected by default**, with an explicit per-source opt-out (`robots: 'ignore'`). The opt-out is recorded in the build report and printed as a warning. Behaviour follows RFC 9309:
  - `/robots.txt` is fetched once per origin per build **through `SafeFetcher`**, with the same SSRF guard, a 500 KiB cap, and the timeouts below.
  - The most specific matching user-agent group is used, with `*` as the fallback. `Allow` and `Disallow` are matched by longest path, and `Allow` wins ties.
  - A 4xx response (robots.txt not found) allows everything. A 5xx response, network failure, or timeout disallows everything for that origin in this build (reason `ROBOTS_UNREACHABLE`).
  - Redirects follow the same redirect policy as content fetches.
  - Disallowed URLs are excluded with reason `ROBOTS_DISALLOWED` and listed in the publication report.
- Snapshots are cached (`.yoursearch/cache`). `--offline` builds never touch the network.

### 2.3 Server-Side Request Forgery (SSRF)

*Applies from M7 (after v0.1). All of these protections are kept as designed.*

Builds often run in CI, where `169.254.169.254` and internal services can be reached. A pull request that adds a URL to the config could otherwise copy cloud credentials into a **public** index. SSRF protection is therefore on by default at build time, not only in a server.

`SafeFetcher` enforces:

1. **Parse with WHATWG `URL`.** That normalizes alternative IPv4 notations (`0x7f.1`, `2130706433`, `127.1`) to canonical form before any check. Hosts with IPv6 zone IDs are rejected.
2. **Port allowlist:** 443 and 80 (the latter only with `allowHttp`). Others need `allowedPorts`.
3. **Resolve, then validate every address** returned by DNS. The fetch is refused if *any* resolved address falls in a blocked range:
   - IPv4: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.88.99.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `224.0.0.0/4`, `240.0.0.0/4`, `255.255.255.255/32`.
   - IPv6: `::/128`, `::1/128`, `fc00::/7`, `fe80::/10`, `ff00::/8`, `2001:db8::/32`, `100::/64`, and embedded IPv4 in `::ffff:0:0/96`, `64:ff9b::/96`, `2002::/16`, which is extracted and checked against the IPv4 list.
4. **Pin the validated address.** The socket connects through a custom `lookup` that returns only the already-validated address, so **the actual connection always goes to an address that passed validation**. After connecting, the socket's `remoteAddress` is checked against the validated address, and any mismatch aborts. TLS still verifies the certificate against the hostname (SNI). This prevents DNS-rebinding time-of-check/time-of-use attacks.
5. **Manual redirects**, max 5. **Every redirect destination is revalidated from scratch**: steps 1-4 run again (URL parsing, scheme, port, fresh DNS resolution, address validation, pinning) before any connection to it. The pinned address from an earlier hop is never reused. Policy `redirects: 'same-origin'` (default) | `'allowlisted'` (to `allowedOrigins`) | `'none'`. An HTTPS->HTTP downgrade is always refused.
6. **Ignore proxy environment variables** unless the user configures a proxy explicitly. A proxy hides the real destination from these checks, so configuring one prints a warning.
7. **Escape hatch:** `allowPrivateNetwork: true` for intranet documentation. It's off by default, logged loudly, and never enabled by a JSON config coming from an untrusted path (section 2.9).

Tests use a local `node:http`/`node:https` server (with a test certificate) and an **injected resolver**, so every rule is exercised without real DNS or the internet. Required test matrix:

| Area | Cases |
| --- | --- |
| IPv4 | Every blocked range at its first and last address, plus a public address that's allowed. Alternative notations (`0x7f.1`, `2130706433`, `017700000001`, `127.1`). |
| IPv6 | `::1`, `::`, `fc00::/7`, `fe80::/10` (with and without zone ID), `ff00::/8`, documentation ranges, plus an allowed global address. Bracketed host syntax. |
| IPv4-mapped and embedded IPv6 | `::ffff:127.0.0.1`, `::ffff:7f00:1`, `::ffff:169.254.169.254`, `64:ff9b::a00:1`, `2002:7f00:1::` are all blocked. A mapped public IPv4 is allowed. |
| Private and link-local | `10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `169.254/16` (including the cloud metadata address), `fe80::/10` |
| Mixed DNS answers | Hostname resolving to one public and one private address is refused |
| Redirects | Public -> private address, public -> hostname resolving to private, HTTPS -> HTTP downgrade, cross-origin under `same-origin` policy, redirect chain over the limit, relative `Location`, `Location` with userinfo. Each hop's resolver call is asserted. |
| DNS rebinding | A resolver that returns a public address on the first lookup and a private one on the next. The connection must go to the first (validated) address. A redirect to the same hostname must re-resolve and be refused. |
| Decompression limits | gzip, deflate, and brotli bombs (small compressed, large decompressed) abort at the decompressed byte cap. A `Content-Length` that's absent or lies is also covered. |
| Timeouts | Slow connect, a server that never sends headers, and slow-drip bodies hit the connect timeout and total timeout. |
| Misc | Non-allowlisted ports, `file:` and `data:` schemes, userinfo URLs, disallowed content types, proxy environment variables ignored |
| robots.txt | 4xx (allowed), 5xx and timeout (disallowed), group selection, longest match, `Allow` vs `Disallow` ties, wildcards, per-source opt-out |

### 2.4 Malformed Documents

| Input | Failure mode | Safeguard |
| --- | --- | --- |
| Any text file | Binary content with a text extension | Files with NUL bytes in the first 8 KiB are skipped (`NOT_TEXT`). |
| Any text file | Invalid UTF-8 | Decoded with replacement characters, plus a warning. |
| YAML frontmatter | Alias expansion ("billion laughs"), custom tags | `yaml` parser with `maxAliasCount: 50`, the core schema only (no custom tags), and a 64 KiB frontmatter cap. |
| JSON | Syntax errors, wrong types, prototype keys | Size check before `JSON.parse`. Errors include position. Mapped values are type-checked. Unmapped fields are never spread. `__proto__`/`constructor`/`prototype` keys are rejected. Null-prototype objects are used. |
| Markdown/MDX | Pathological nesting and delimiter runs (thousands of nested quotes, lists, or emphasis markers) | **Input size:** the per-file byte cap (section 3.1) limits how many bytes reach the parser. It does not limit how long parsing takes. **AST depth:** extraction walks the tree iteratively and stops at `astDepth` (256). Deeper content is dropped with `AST_DEPTH_EXCEEDED`, and no tree transform recurses once per nesting level (TD-26 #19). **Parser work:** a deterministic work estimate rejects a document before parsing, and a deterministic budget bounds the JavaScript parsing MDX does while it tokenizes (`MARKDOWN_TOO_COMPLEX`, M5 S1; see below). |
| MDX | Syntax errors, embedded code | Parse error -> diagnostic with line and column. ESM and expressions are dropped and **never evaluated**. |
| Any | Missing required fields, bad URLs and dates | Zod validation with `onInvalid` (CONTENT_MODEL section 4.8). |

**Parser complexity (required before v0.1; bounded in M5 S1).** Byte and depth limits give two different guarantees, and neither one bounds parser execution time:

- **Byte-size limits** bound the input: file size is checked before and during the read (section 2.5), and frontmatter, YAML aliases, and JSON records have their own caps.
- **AST depth limits** bound traversal and extraction *after* parsing. The walk is iterative, and content below `astDepth` is dropped.

The Markdown parser itself still does superlinear work on some inputs. Measured during M2 (Windows x64, Node 24, the M2 `markdown` adapter):

- 5,000 levels of nested emphasis (about 10 KB) take about 3 s.
- 20,000 levels (about 40 KB) take about 43 s.

That is roughly quadratic, so the default 2 MiB file cap admits inputs that would take far longer.

*Measured again in M5 planning (2026-12-23; [M5 planning review](./reviews/M5_PLANNING_REVIEW.md) section 5.A).* Standalone scripts imported the adapters' pinned parser versions on the development machine (Windows, Node 24.23). Single runs, wall clock: indicative, not reference numbers. Values marked with an asterisk were measured with the adapter's exact parser configuration (`remark-parse`, `remark-gfm`, `remark-frontmatter`, `remark-mdx` for MDX, then the `withoutTreeTransforms` step of TD-26 #19). The other values come from an earlier script that used `remark-parse` and `remark-gfm` (plus `remark-mdx` for MDX) without `remark-frontmatter` and without `withoutTreeTransforms`. Nested emphasis is not the only superlinear shape:

| Shape | Size | Parse time | Growth |
| --- | --- | --- | --- |
| Nested emphasis, 1,000 / 2,000 / 4,000 levels | 6 / 12 / 23 KiB | 0.55 / 2.3 / 12.8\* s | roughly quadratic |
| Mixed delimiter run `*_*_...`, 4,000 / 8,000 pairs | 8 / 16 KiB | 1.0 / 4.5\* s | roughly quadratic |
| Many separate short lists (`- a`, `- b`, then a paragraph, repeated), 1,000 / 2,000 / 4,000 / 8,000 times | 28 / 57 / 113 / 227 KiB | 0.4 / 1.3 / 5.1\* / 19.1\* s | roughly quadratic |
| Lists nested by indentation, 100 / 200 / 400 / 1,000 levels | 10 / 40 / 157 / 979 KiB | 0.1 / 0.5 / 3.3\* / 41.7 s | superlinear |
| MDX nested expression braces, 1,000 / 2,000 / 4,000 | 2 / 4 / 8 KiB | 0.24 / 0.67 / 2.5\* s, then `MDX_SYNTAX_ERROR` | roughly quadratic |
| GFM table, 168,000 cells | 344 KiB | 5.9 s | about linear in cells, but slow per byte |

Ordinary paragraphs, headings, and inline markup; one long list (20,000 items, 1.3 s\*); raw HTML nesting; backtick runs; reference definitions; and autolink literals scaled linearly. Deep blockquote and MDX JSX nesting (20,000 levels\*) parsed in about 1 s without a stack overflow. The earlier script, which kept `remark-gfm`'s tree transforms, overflowed the stack at about 5,968 blockquote and 5,696 JSX levels, so the `withoutTreeTransforms` step is what prevents the overflow. The many-lists shape is ordinary-looking content: a large generated changelog or API listing could reach it without adversarial intent.

**JSON with Markdown content.** A JSON source with `contentFormat: 'markdown'` sends its mapped text through the same Markdown parser (`packages/adapters/src/json.ts`). That text is bounded only by the JSON file cap (20 MiB by default, section 3.1), with no Markdown-specific size or structure check, so one record can carry any shape above.

The cost is deterministic and affects build time only:

- Publication is atomic, so a stalled build publishes nothing.
- Nothing executes.
- Every platform gives the same result.

The planned mitigation is a pre-parse structural budget: a linear scan that rejects documents whose delimiter runs or container nesting exceed limits, through the existing `onInvalid` policy. The limits depend only on the bytes, so the outcome stays deterministic. A wall-clock limit that *skips* slow files is rejected, because published output would then depend on machine speed (ARCHITECTURE section 6.3). This hardening is a v0.1 release requirement (IMPLEMENTATION_ROADMAP M5).

*Design decided in M5 planning (TECHNICAL_DECISIONS TD-31, decision D-3).* Delimiter-run and nesting limits alone would not catch the many-lists shape, so the scan computes a deterministic **work estimate**. It applies to Markdown files, MDX files, and JSON fields with `contentFormat: 'markdown'`, and it counts GFM table cells. The limits are fixed (not configurable) in v0.1. A document over a limit is rejected as invalid through `onInvalid` with the diagnostic `MARKDOWN_TOO_COMPLEX`.

*As implemented (M5 S1; `packages/adapters/src/internal/markdown-work.ts`).* Profiling the pinned parsers showed which mechanisms are superlinear, and each estimate models one of them. The scan is one linear pass over the decoded text, before `parser.parse` (Markdown and MDX files) and inside `markdownToText` (the JSON path, which reports the record's JSON pointer). It uses integer counts only, never time. Every simplification counts more work, never less. Fenced code is skipped only in Markdown, at the top level, outside HTML blocks and the frontmatter; MDX is counted in full.

| Estimate | Mechanism in the pinned parser | Counted as | Fixed limit |
| --- | --- | --- | --- |
| `closures` | `EditMap.consume` copies the document's whole event list at every lazy line, every block quote or list that ends before more content, and every setext heading underline | (container starts + lazy lines + possible setext underlines) x lines in the file | 12,000,000 |
| `paragraphText` | `resolveAllText` splices once per line of a paragraph | sum over text blocks of lines x characters | 200,000,000 |
| `inlineDelimiters` | each emphasis, strikethrough, or link closer walks back through its paragraph | sum over text blocks of possible closers x characters | 10,000,000 |
| `listNesting` | continuation attempts and `prepareList`, per line and per blank line | sum over lines of (list depth - 4)^2 | 1,000,000 |
| `quoteNesting` | block quote markers on one line | sum over lines of (quote markers)^2 | 450,000,000 |
| `tableCells` | GFM table cells, linear but slow | pipe characters | 50,000 |
| `mdxExpressions` | nested expression braces (MDX only) | sum over `}` of the brace depth | 3,000,000 |
| `blockWork` | linear work per item: child tokenizers and event splicing for every block, mdast nodes, events per line and inline construct (S1 follow-up, below) | weighted count of lines, characters, blocks, markers, and inline constructs | 4,000,000 (Markdown); 3,000,000 (MDX) |

Calibration (development machine, Windows, Node 24.23; three fresh processes each):

- **Largest accepted input.** At the largest input each limit accepts, the real parser takes at most about 1.5 s:
  - many separate lists, 1,549: about 1.0 s;
  - separate block quotes, 2,449: 0.9 to 1.1 s;
  - nested emphasis, 1,290 levels: 0.9 to 1.1 s;
  - nested strikethrough, 1,117 levels: 0.7 to 0.9 s;
  - a GFM table of 2,271 columns: 1.3 to 1.5 s;
  - one-line block quote nesting, 21,213 levels: about 1.35 s;
  - many setext headings (S1 follow-up), 2,449: 0.8 to 0.9 s;
  - every other shape: below 0.75 s.
- **Rejection.** One step above, the same estimate rejects the document. The audited sizes are far above.
- **Shapes found in S1 and covered:**
  - nested list markers on one line, where 20,000 levels (39 KiB) took 252 s;
  - lazy lines;
  - separate block quotes;
  - nested strikethrough;
  - link brackets;
  - blank lines inside deep lists.
- **No false positives found.**
  - All 62 Markdown and MDX documents in the repository stay at least 27 times below every superlinear limit (a test asserts 10 times), and at least 9 times below `blockWork` (a test asserts 5 times).
  - So do 475 more real-world documents from `node_modules`, at least 2.6 times below the superlinear limits. The closest is a 350 KiB third-party notices file that parses in about 1 s. For `blockWork`, see below.
- **Cost of the scan itself.** About 40 ms for an ordinary 2 MiB file, and at most about 0.5 s for a hostile 16 MiB file, the configurable ceiling. It stops at the first estimate over its limit.

*MDX JavaScript budget (M5 S1, maintainer decision: option B; `packages/adapters/src/internal/mdx-acorn-budget.ts`).* The pinned MDX tokenizer re-runs acorn over the whole expression at every `}` until the expression parses, and over a whole import/export block at every blank line, so the cost is (retries) x (length). Braces inside strings, template literals, or comments, and valid expressions with many inner objects, are invisible to a text scan (`{[{a: 1}, ...]}` with 4,000 items took about 15 s). So the bound is taken inside the parse instead:

- **Metering.** `remark-mdx` receives an `acorn` option: the same parser it builds by default (`acorn` 8.19.0 with `acorn-jsx` 5.3.2, now direct dependencies of `@yoursearch/adapters`, already in the lockfile), metered. With the pinned versions every acorn invocation (expressions, JSX attribute and spread expressions, import/export blocks) goes through that one object. Each call, failed or not, is charged its input length plus 64 (a fixed per-call cost) before acorn runs, against **2,000,000 per file**. Each attempt's other work (slicing and serializing the expression's events) is proportional to the same length. The count is an integer that depends only on the text.
- **Verified, not assumed.** A test counts acorn parser instances independently of the meter: for every retry shape, the meter's call count, the instances created, and the instances the unmetered default stack creates are equal, and the trees are identical.
- **Interrupting.** `micromark-util-events-to-acorn` catches what acorn throws, and the tokenizer would then retry at the next `}`, so a plain error would not stop the work. Over budget, the meter throws an object that leaves that catch block, the only one in the pinned parse chain, after the handler has converted the expression's start into a source position. Parsing stops at the call that went over: that call runs no acorn work and no call follows (tested). The file is invalid with `MARKDOWN_TOO_COMPLEX`, the line and column of the expression or import/export block being parsed, and the message names `mdxAcorn`, its value, and the limit. Other parse errors keep their `MDX_SYNTAX_ERROR` diagnostic.
- **Calibration** (same machine, three fresh processes each). At the largest accepted input of each shape the whole parse takes at most about 0.9 s: closing braces in a string, template literal, or comment (about 1,935: 0.3 to 0.43 s); a valid expression with many objects (745: about 0.65 s); inline data in an attribute (548 objects: about 0.7 s); a spread attribute (623: about 0.68 s); flow and attribute expressions spanning blank lines (1,132: about 0.5 to 0.63 s); an import/export block spanning blank lines (1,127: 0.5 to 0.62 s); many expressions in one document (1,251: about 0.7 s); 28,984 small expressions on one line (about 0.87 s). One step more is rejected. The audited sizes stop in well under a second.
- **Ordinary MDX.** Every MDX file in the repository uses less than 1% of the budget (tested). An import/export block without blank lines is parsed once; an expression or attribute is retried only at its own inner `}`, so a page with a code sample in a template literal, inline expressions, and a 2,000-object data export stays under a fifth of the budget (tested). The pre-parse `mdxExpressions` estimate stays as a fast first check.

*Block work (S1 follow-up).* S1 left linear but slow shapes bounded only by the 2 MiB byte cap. Measured again in fresh processes on a quiet machine, they are worse than S1 recorded:
- a 2 MiB tight or ordered list (about 520,000 items) exhausts the default Node.js heap and crashes the build;
- 2 MiB of short paragraphs takes about 15 s and 3 GiB of heap, and 2 MiB of ATX headings about 20 s;
- 100,000 short paragraphs take 3.7 to 4.2 s and 1.1 GiB at one word each (600 KB), and 6 to 9 s and up to 1.4 GiB at one short sentence each (2 MB). 100,000 tight list items (1.4 MB) take about 7 to 8 s and 1.6 GiB. The 10 to 14 s S1 reported for paragraphs were measured on a loaded machine.

Profiling showed the cost per block. micromark creates child tokenizers for the content and text of every paragraph, heading, or list item (`createTokenizer`, `subcontent`). `subtokenize` splices their events back into the parent list (`micromark-util-chunked`). `mdast-util-from-markdown` then builds a node for each (`compile`, `prepareList`), and garbage collection takes about a quarter of the time. Each block costs about 30 to 70 microseconds and 4 to 17 KiB of heap, a little more as the heap grows. The same profiling found one more quadratic shape: `resolveToSetextUnderline` copies the whole event list at every setext underline (`EditMap.consume`). 7,071 setext headings (28 KiB) passed every S1 estimate and took about 7 s. `closures` now counts every line that may be a setext underline.

`blockWork` is a weighted count, in units of about half a microsecond, from per-construct timings of the pinned parsers. Each weight is rounded up:
- every line: 10, plus 10 if it is not blank;
- every character: 1;
- every text block (paragraph, heading, table row): 50;
- every list item or block quote marker: 32;
- every `]` (link, image, reference, footnote): 110;
- every other inline construct start (code or emphasis run, `<`, `&`, `\`, autolink, MDX `{`): 24;
- every `|`: 18;
- a hard line break: 64.

Fenced code is counted per line and character, without inline constructs. Over 50 synthetic shapes, in Markdown and MDX, the measured parse time is 0.3 to 1.3 times the estimate.

The limit is a trade-off between the slowest accepted document and the largest real documents, so it was set from both:

| `blockWork` limit | Slowest accepted shape | Heap | Real documents rejected |
| --- | --- | --- | --- |
| 3,000,000 | 1.1 to 2.3 s | about 450 MiB | 7 Node.js changelogs of 700 KiB or more |
| **4,000,000 (Markdown)** | **1.5 to 3 s** | **about 600 MiB** | **none** |
| 6,000,000 | 3 to 7 s | about 950 MiB | none |

MDX costs about 20 to 50% more per unit and real MDX pages are small, so MDX has a lower limit, **3,000,000**: its slowest accepted shape parses in 1.6 to 2.1 s.

Calibration at the final limits (same machine, three fresh processes each):
- **Largest accepted input:**
  - Markdown: 47,618 short paragraphs (1.7 to 2.0 s), 38,095 tight list items (2.0 to 2.1 s), 37,735 ordered items (2.1 to 2.2 s), 54,794 headings (1.5 to 1.7 s), 20,408 paragraphs with links (1.8 to 2.0 s), 74,073 fenced code blocks (2.0 to 2.1 s), 399,999 blank lines (about 1.6 s);
  - MDX: 35,714 paragraphs (1.6 to 1.7 s), 28,571 tight list items (1.9 s), 27,522 paragraphs with an expression (2.0 to 2.1 s).

  The heap peaks at about 600 MiB. One step more is rejected.
- **The audited inputs.** 100,000 short paragraphs, 100,000 tight list items, and 7,071 setext headings are rejected before parsing, in 0.1 to 0.2 s, with the same result on every run (tested).
- **Real documents.**
  - The repository's largest is `docs/reviews/M4_PLANNING_REVIEW.md` (about 430,000, 9 times below).
  - Among 492 more, from `node_modules` and downloaded for the calibration (the Node.js changelogs for v4 to v20, two curated link lists), none is rejected. The largest is Node.js `CHANGELOG_V12.md`: 934 KiB, an estimate of 3,955,843, 1% below the limit, and 1.7 to 1.9 s to parse.
  - 2 MiB of plain prose stays below every limit (tested). Its parse time, about 2 s, is bounded by the byte cap.
- **Cost of the scan.** About 0.1 s for an ordinary 2 MiB file. The scan stops once an estimate passes its limit, and `blockWork` passes it within about 4 million characters.

**Still open after S1** (recorded again in M5 S2, decision S2-D15; no new limit):
- **No cumulative build-work budget.** Every limit above bounds one document. A build may contain up to `limits.documentsTotal` documents (100,000 by default), each up to the per-document bound (about 2 to 3 s at the limits), so the total parse time of a build is not bounded in practice. That includes the records of a JSON source with `contentFormat: 'markdown'`, each checked on its own. For untrusted content in CI (section 2.9), the job timeout is the practical bound today.
- **Parsing is sequential, and its memory peak is per document.** Sources run concurrently, but they interleave only while reading files: each parse runs to completion synchronously, and no worker threads are used. So at most one document is parsed at a time, and its transient peak (about 600 MiB at the `blockWork` limits) does not multiply. A Node.js heap below about 1 GiB can still run out of memory on a single accepted document; the build then crashes and publishes nothing (atomic publication). Any future parallel parsing would multiply the peak by its parallelism.
- **All documents are held in memory until the end.** The drafts of every source are collected before the lifecycle and the index build, and the artifact budgets (section 3.4) are checked only after the index is built, so a very large corpus can exhaust memory before any budget reports an error. This predates S1. Possible later remedies, none chosen: a build-wide total of the work estimates, a build-wide content-size limit checked during collection, streaming collection, and a documented CI timeout for builds of untrusted content. The 10,000-document corpus over the default budgets is a separate open item (TECHNICAL_DECISIONS TD-31, open item 5).
- **Trade-offs.** Rejection is conservative, so a few legitimate documents may be rejected:
  - dense Markdown files larger than about 1 MiB, such as a very large changelog with links on every line; splitting the file avoids the limit;
  - Markdown files with thousands of separate lists or quotes relative to their length;
  - very large MDX files, whose code blocks and tables are always counted; an import/export block of more than about 2,000 lines meets `paragraphText`;
  - MDX with large inline object literals or brace-heavy code samples inside one expression or attribute (more than about 550 to 750 small objects); moving the data to an import/export block, or the code sample to a fenced code block, avoids the retries.

  The message names the estimate, its value, and the limit; the remedy is to split the document or simplify it.

### 2.5 Excessively Large Documents and Corpora

- File size is checked with `stat` **before** reading. `readFile` enforces `maxBytes` again during the read, which catches files that grow mid-build.
- Per-field limits (CONTENT_MODEL section 2.1) truncate at word boundaries and record it in the build report.
- Global guardrails (`maxDocuments`, `maxDocumentsPerSource`) stop runaway globs (such as `**/*` matching a vendored corpus) with a clear error. They are **not** capacity limits and can be raised.
- After the build, `yoursearch build` checks artifact sizes against the build budgets (section 3.4). It warns above the warning threshold and **fails** above the hard budget, with concrete suggestions (switch to `store.content: 'none'`, drop `code`, narrow sources).

### 2.6 Unsafe HTML and Script Injection

- **Plain text only, end to end (invariant I6).** Adapters strip all markup. Artifacts contain no HTML. Snippets and highlights are `{ text, ranges }`.
- The UI renders highlights by slicing text into text nodes and `<mark>` elements. `dangerouslySetInnerHTML` is banned by lint. Consumers writing custom renderers get the same structured data and documentation showing safe rendering.
- URLs are validated at build time (CONTENT_MODEL section 4.2) **and again in the UI** before an `href` is set (allow `https:`, `http:`, and relative only), so tampered artifacts can't inject `javascript:` links.
- Server responses are always `application/json` with `X-Content-Type-Options: nosniff`, never HTML. Error bodies don't reflect raw input unescaped and contain no stack traces or file paths.
- No `eval`/`new Function`, so the runtime works under a strict CSP. Documented CSP: `script-src 'self'`, `worker-src 'self'`, `connect-src 'self' [server origin]`.

### 2.7 Index Corruption and Integrity

| Scenario | Safeguard |
| --- | --- |
| Build interrupted or failed mid-publish | Content-addressed files are moved in first. Replacing `manifest.json` is the single commit point (ARCHITECTURE section 6.6). Before the commit, the previous manifest and all its files are untouched. The directory itself is never replaced. Tested on Linux, macOS, and Windows. |
| Concurrent builds into the same `outDir` | Build lock. The second build fails fast. |
| Partial or out-of-order deploy | Content-hashed file names. An old manifest only references old files. A missing file is an explicit `INDEX_FETCH_FAILED`. |
| Corruption in transit or at the CDN | SHA-256 verification in the browser (`crypto.subtle`) and on the server before opening. |
| Wrong or old format | `parseManifest` checks `format`, `formatVersion`, engine serialization version, and analyzer fingerprint before deserializing. |
| Oversized or truncated download | Declared uncompressed size checked against `maxIndexRawBytes` before download. The streamed byte count must match the declared size, otherwise `INDEX_INTEGRITY_FAILED` or `INDEX_TOO_LARGE`. |
| Deserialization throws or produces a broken index | Wrapped and mapped to `INDEX_FORMAT_UNSUPPORTED`. The client enters the `error` state (ARCHITECTURE section 3.6). Later, the server (M8) will keep its previous index (validate-then-swap). |
| A bad build gets deployed | `yoursearch build` ends with a **self-check**: it re-opens the written artifacts from disk and runs a smoke query set before reporting success. |
| Manifest served from a hostile origin | By default the client resolves artifact paths relative to the manifest URL and refuses cross-origin artifact paths inside a manifest. |

*As implemented (M3, TD-28):*

- **Oversized or truncated download:** the declared size is checked against `maxIndexRawBytes` before download (`INDEX_TOO_LARGE`, not retryable). The body is streamed into a buffer of exactly the declared size, so while streaming only `INDEX_INTEGRITY_FAILED` is possible: more bytes than declared abort at the first excess chunk, fewer fail at the end (retryable). `Content-Length` is never read.
- **Origin rule (M3-D3):** every response, the manifest after redirects and every artifact, must have the origin of the configured manifest URL; otherwise `INDEX_FETCH_FAILED`, not retryable. Artifacts resolve against the manifest's final URL and must stay in its directory. A cross-origin manifest is allowed when its origin sends CORS headers. A cross-origin redirect without CORS is blocked by the browser first, which the runtime sees as a retryable network failure.
- **Integrity:** SHA-256 through `crypto.subtle` only. Without it (insecure context) the client reports `integrity: 'unavailable'` and still enforces exact lengths (M3-D4). An artifact that failed size, hash, or UTF-8 checks is refetched with `cache: 'reload'` on the next attempt (M3-D16).
- **Lost generations:** a chunk 404 or 410, or a chunk that fails its checks, invalidates the loaded generation; every outstanding request rejects with the same error and the client enters a retryable `error` (M3-D5).

### 2.8 Excessive or Abusive Queries

Client side (all runtimes, enforced in `core`):

- Query length cap, term count cap (excess terms dropped, `truncated: true`), fuzzy only on terms of at least 4 characters with `maxFuzzy: 2`, and prefix only on the last term with at least 3 characters (TD-25). Together these bound the term expansion, which is the main cost of fuzzy and prefix search.
- `limit` and `offset` caps, and a cap on facet values per field.
- The UI controller debounces input (120 ms), and requests are latest-wins with abort.

Server side (in addition; applies from M8):

- `@fastify/rate-limit` per client IP (default 120 requests/min for `search` and `suggest` together). Responses include `Retry-After`. A `trustProxy` setting must be configured explicitly behind a reverse proxy, otherwise IP-based limits are wrong.
- Request timeout, small query-string and parameter limits, and GET only (no bodies).
- A bounded LRU response cache keyed by `(buildId, normalized request)`, plus `Cache-Control: public, max-age=60` so CDNs absorb repeated queries.
- The search itself is synchronous and CPU-bound. The caps above bound term expansion, but a broad query still costs time linear in the number of matches (ARCHITECTURE section 7.2). That's why the rate limit and response cache matter. A worker pool is a scaling roadmap item (section 4.7).
- **Privacy:** query text is **not logged** by default (`logQueries: false`).

### 2.9 Untrusted Configuration

- **TypeScript and JavaScript configs (`.ts/.mts/.mjs/.js`) execute code and must be treated as trusted code.** Loading one runs it with the full permissions of the build process, just like `vite.config.ts`. It is not sandboxed, and importing it as a module does not make it safe. Custom adapters are code too. **Since M2 a code config is loaded only with the explicit `--allow-code-config` flag** (TD-15). It is never executed because it exists in the project, and an invalid JSON config never falls back to one. The CLI prints a warning before executing it. User documentation and `yoursearch init` output state this plainly:
  - **Never run `yoursearch build` on untrusted pull requests in a CI context that has privileged credentials**: deploy tokens, cloud credentials, registry tokens, or a write-scoped repository token. On GitHub Actions, for example, don't build fork PR code in `pull_request_target` workflows or in jobs that have secrets.
  - For previews of untrusted contributions, use an unprivileged job (no secrets, read-only token, no deploy step) and preferably a JSON config. From M7 on, add `--offline` so no network fetches happen.
  - A JSON config can't run code, but changes to content files, the lockfile, or adapter packages in the same PR still need normal review.
- **JSON configs** are data. They're validated with a strict schema (unknown keys are errors), read with a 1 MiB cap, and rejected if they contain `__proto__`, `constructor`, or `prototype` keys. They can only name built-in adapters or adapters registered by a code config or the programmatic API; a JSON config can't register adapters itself.
- **Path confinement:** every configured path and glob is resolved against the project root. Absolute paths and `..` segments that escape the root are rejected, and real paths (after symlinks) are re-checked. `outDir` must be inside the project root and must not be the root itself or a source directory. Cleaning `outDir` only removes files that a previous YourSearch build produced, tracked through the previous manifest.
- **Dangerous switches** (`allowPrivateNetwork`, `allowHttp`, raising limits above hard ceilings) produce warnings. With `--strict`, they fail unless they're also passed as CLI flags. A PR can't quietly turn them on.
- Server configuration comes from the config file and environment variables. Runtime limits can only *tighten* the caps in the manifest, never loosen them.

### 2.10 Content Exposure

- **A static index is public data. Anyone who can load the site can download every artifact.** That includes everything stored (titles, URLs, tags, headings, allowlisted metadata, and content: an excerpt by default, everything with `'full'`) and everything *indexed*. The inverted index holds every term of every indexed field, so `store.content: 'none'` removes readable text but **does not make content private**. Terms, and largely the content, can be reconstructed from the index. A future server mode doesn't change this while the artifacts are also served statically.
- **`store.content` stays `'excerpt' | 'full' | 'none'`, with `'excerpt'` as the default** (the first 20,000 characters, for snippet quality). The trade-off is stated in `yoursearch init` output and the user documentation.
- **Publication report.** Every build produces one (ARCHITECTURE section 3.4), and `yoursearch inspect --publication` renders it. It lists:
  - every document in the public index, with its URL and source
  - the fields published for each document (stored and indexed), with byte sizes and the metadata keys exposed
  - content truncation per document (original vs indexed vs stored characters)
  - total published content size per field, plus total artifact bytes (uncompressed, gzip, brotli)
  - each size budget with its limit, measured value, and status: uncompressed index, compressed (gzip) index, largest chunk
  - every excluded document with its reason code (`DRAFT`, `INVALID`, `DUPLICATE_ID`, `NOT_TEXT`, `FILE_TOO_LARGE`, `LIMIT_EXCEEDED`, ...)

  `build` prints a summary (document count, published bytes, number of truncations and exclusions). Teams can keep `inspect --publication --format md` output in CI logs or PR comments to review what a change publishes.
- Defaults that reduce accidental exposure: dotfiles and `node_modules` are always excluded, `draft: true` documents are excluded, metadata is published only when allowlisted, local paths never go into artifacts (`source.location` stays in the build report), and the build report is written outside `outDir`.
- YourSearch has **no authentication or authorization**. v0.1 is static-only, so **v0.1 must not be used for private content**. Once the server exists (M8), private search will mean a server-only deployment (artifacts not public, `serveArtifacts: false`) behind the user's own auth proxy. Per-document access control is out of scope.

### 2.11 Supply Chain

A lockfile frozen in CI, lifecycle scripts blocked by default, `minimumReleaseAge`, automated dependency updates with grouped PRs, `pnpm audit` and a license check in CI, publishing from CI only with npm provenance, and the dependency admission policy (TECHNICAL_DECISIONS).

*Status (checked 2026-12-23, updated with M5 S3 on 2026-12-25). The release workflows have not run yet: they can only be started once they are on `main`.*

| Safeguard | State |
| --- | --- |
| Frozen lockfile in CI | In place (`pnpm install --frozen-lockfile`) |
| Lifecycle scripts blocked by default | In place; `allowBuilds` denies esbuild's postinstall (TD-02) |
| `minimumReleaseAge` (7 days) | In place (`pnpm-workspace.yaml`) |
| Dependency admission policy | In place (TECHNICAL_DECISIONS) |
| License check | **In place (M5 S2; in CI and `release.yml` since S3):** `pnpm check-licenses` fails when a production dependency of the seven published packages has a licence expression the allowlist (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0) does not satisfy, or an unknown, custom, `WITH`, or `+` licence, unless it is a reviewed exception (TD-31). 119 production dependencies passed with no exception |
| `pnpm audit` | **In `release.yml` (M5 S3), not in per-push CI:** `pnpm audit --prod --audit-level high` blocks a release on high and critical advisories. An advisory without a fix passes only as an exception documented in TD-31. No known vulnerabilities on 2026-12-25 |
| Bundled third-party notices | **In place (M5 S2):** the runtime bundles that contain MiniSearch start with its copyright notice, and `@yoursearch/runtime-browser` ships its full MIT licence in `THIRD_PARTY_NOTICES.md` (tested) |
| Packed contents | **Checked (M5 S2; contents in CI and full installation in `release.yml` since S3):** `pnpm build:publish` then `pnpm check-packages` packs the seven packages, checks that each tarball holds exactly the intended files and a publishable manifest, and installs each with its dependency closure outside the repository |
| Publishing from CI with npm provenance | **Workflow implemented (M5 S3), never run; nothing is published.** `release.yml` stages the checked tarballs through trusted publishing with mandatory provenance, from a protected environment and without a token. The maintainer approves on npm. The environment and the trusted publishers do not exist yet, and every publication is separately authorized (TD-31, `RELEASING.md`) |
| Verification of the provenance | **Implemented (M5 S3), not yet used on a package of this project:** complete verification against the Sigstore transparency log, before the approval and again on the registry (`scripts/provenance/`). Both checks run from a separate clone at a pinned commit, so that a release cannot bring its own verifier. The first one verifies the staged packages and records what passed; it approves nothing, and only the maintainer can authorize an approval. The second one is mandatory: it compares npm with the stagings that the first one verified and recorded, and no release is complete without it (`RELEASING.md`). A third check covers an approval that stopped halfway, and authorizes nothing either. None of them can see an approval request that got no clear answer; the next row has the policy for that. Open gates U-14 and U-15 (TD-31) block every approval; U-16, after the approval, blocks the completion of the release |
| Approval requests without a clear answer | **Policy only (M5 S3); nothing enforces it.** Such a request is `UNKNOWN`, and strict quarantine of the affected release is the default: (1) it blocks every further approval in that release; (2) it is never sent again; (3) giving up the version is not assumed to resolve it; (4) its stage id is monitored while it is open; (5) all operational evidence is preserved; (6) npm's support is contacted when the state cannot be established conclusively; (7) a success message of `npm stage reject` is no proof of a final rejection; (8) only a verified publication, or authoritative evidence of a final state of exactly that stage id, resolves it. **Other versions, a corrective release included, are not decided:** a proposal to block them too is pending with the maintainer. Until then they are neither blocked by this policy nor cleared by it. Gate B of each release needs a recorded assessment of the known open requests of other versions, and stays blocked while one that could affect it is `UNKNOWN`, has a potential impact, or lacks evidence. `scripts/check-assessment.ts` checks that record; it enforces nothing and cannot know a request that the record leaves out. Going on in the affected release in spite of the request is an emergency override: a separate, recorded decision of the maintainer with an accepted residual risk, never a script option. **Residual risk:** npm guarantees no safe recovery, and the package may go live at any later time (TD-31, `RELEASING.md`) |
| Pinned GitHub Actions | **In place (M5 S3):** every action is pinned to a full commit SHA, only the publish job may request an identity token, and release jobs use no cache (`scripts/test/workflows.test.ts`) |
| Automated dependency updates | **GitHub Actions only (M5 S3):** Dependabot, weekly, grouped, with a 7-day cooldown (active once it is on `main`). Updates of npm dependencies are deferred after v0.1 (TD-31) |

### 2.12 Privacy

No telemetry. No requests to third-party origins at runtime. Query logging is off by default. Any future "recent searches" feature stores data only locally and is opt-in.

## 3. Default Limits

Every limit can be configured. Limits marked "(capped)" also have a hard ceiling, and raising them above it requires the CLI flag `--allow-unsafe-limits`. *As implemented (M2, TD-26):* the ceilings are 16 MiB for Markdown and MDX files and 160 MiB for JSON files. `limits.contentChars` and `limits.codeChars` configure the indexed `content` and `code` limits. The other per-field limits of CONTENT_MODEL section 2.1 are fixed in v0.1.

### 3.1 Ingestion

| Limit | Default | On exceed |
| --- | --- | --- |
| Markdown / MDX file size (capped) | 2 MiB | Skip file (diagnostic) |
| JSON file size (capped) | 20 MiB | Skip file |
| PDF file size (M6, capped) | 50 MiB | Skip file |
| PDF pages (M6) | 500 | Extract first 500, warn |
| PDF parse timeout per file (M6) | 30 s | Terminate worker, skip |
| PDF worker heap (M6) | 512 MiB | Worker crash -> skip |
| Frontmatter size | 64 KiB | Invalid document |
| YAML alias count | 50 | Invalid document |
| AST depth | 256 | Drop deeper content, warn |
| JSON records per file | 50,000 | Error |
| Documents per source (guardrail) | 50,000 | Error |
| Documents total (guardrail) | 100,000 | Error |
| Indexed `content` per document | 200,000 chars | Truncate, warn |
| Stored `content` per document | 20,000 chars | Truncate (expected, no warning) |
| Other per-field limits | CONTENT_MODEL section 2.1 | Truncate or drop, warn |

### 3.2 URL Fetching (M7)

| Limit | Default |
| --- | --- |
| URLs per build | 1,000 |
| Response size (after decompression) (capped) | 5 MiB |
| Connect timeout / total timeout | 10 s / 30 s |
| Redirects | 5 (policy `same-origin`) |
| Concurrency | 4 global, 2 per origin, 250 ms minimum gap per origin |
| Ports | 443 (80 with `allowHttp`) |
| robots.txt size | 500 KiB |

### 3.3 Queries (core; written into the manifest)

| Limit | Default |
| --- | --- |
| Query length | 256 chars (excess truncated, `truncated: true`) |
| Query terms after analysis | 12 |
| Prefix | last term only, at least 3 chars (shorter terms match exactly) |
| Fuzzy | terms of at least 4 chars, `fuzzy 0.2`, `maxFuzzy 2` |
| `limit` | default 10, max 50 |
| `offset` | max 500 |
| Suggestions | default 5, max 10 |
| Facet values per field | 50 |

### 3.4 Browser Loading and Memory

These limits are measurable and enforced. The defaults are initial, conservative values, calibrated with the M5 browser benchmarks. No default is raised without benchmark evidence, and every default change is documented in the changelog. All sizes are in **MiB (2^20 bytes)**: 25 MiB is 26.2 MB.

**Two independent index-size dimensions** (clarified at the M1 review). Both are measured, reported, and limited separately, and whichever limit is hit first applies:

| Dimension | What it protects | How it is measured | Limit setting |
| --- | --- | --- | --- |
| **Uncompressed index bytes** | Browser JSON parsing time and memory (the whole index is parsed and deserialized, section 4.3) | Byte length of the index files as written, exactly as declared in the manifest (`FileRef.bytes`) | `maxIndexRawBytes` (client), `budgets.maxIndexRawBytes` (build) |
| **Compressed transfer bytes** | Download size and time | At build time, each index file is compressed with gzip (level 6, typical of servers) and brotli (quality 11, typical of precompressed files). The budget applies to the **gzip** size, the more conservative and universally supported encoding. Brotli is reported for information. | `maxIndexTransferBytes` (client), `budgets.maxIndexTransferBytes` (build) |

The earlier single "25 MiB" limit always meant **uncompressed** bytes. It is unchanged. The compressed limit is new and stricter than the uncompressed one for typical text: in the M1 synthetic corpus, 25 MiB uncompressed compresses to about 6.8 MiB with gzip.

| Limit | Default | Enforced by | On exceed |
| --- | --- | --- | --- |
| Uncompressed index, client (`maxIndexRawBytes`, previously `maxIndexBytes`) | **25 MiB**, total of the index files to load | `runtime-browser`: the declared size from the manifest is checked *before* download, and the decoded byte count is checked while streaming | `INDEX_TOO_LARGE`. Client enters `error` (not retryable). |
| Uncompressed index, build budget (`budgets.maxIndexRawBytes`) | warning above **10 MiB**, failure above **25 MiB** | `yoursearch build` | Warning, then build error. Raising it is explicit and requires raising the client limit to match. |
| Compressed index, build budget (`budgets.maxIndexTransferBytes`) | warning above **2 MiB**, failure above **5 MiB** (gzip) | `yoursearch build` | Warning, then build error. |
| Compressed index, client (`maxIndexTransferBytes`) | **5 MiB** (gzip estimate) | `runtime-browser`, before download, against the build's gzip estimate recorded in the manifest. Fetch exposes only decoded bytes while streaming, so the actual transfer can't be metered then. It is reported afterwards from Resource Timing `transferSize` where available. | `INDEX_TOO_LARGE`. |
| Document-store chunk target (`docStore.chunkTargetBytes`) | **256 KiB** raw | `core.buildIndex` | A chunk only exceeds it when a single document is larger |
| Document-store maximum chunk (`docStore.maxChunkBytes`) | **1 MiB** raw | `core.buildIndex` | Build error. Only reachable with `store.content: 'full'` and very large documents. |
| Document-store cache (`docStoreCacheBytes`) | **8 MiB** raw, LRU; chunks for the current page are pinned | `runtime-browser` | Least-recently-used chunks are evicted |
| Chunks fetched per query | <= number of results on the page (<= 50) | `core` hydration | - |
| Query length and term count | 256 chars, 12 terms | `core` (section 3.3) | Truncated, `truncated: true` |
| `limit` and `offset` | max 50 and max 500 | `core` (section 3.3) | `QUERY_INVALID` |
| Client input debounce | 120 ms | `ui` controller | - |

*Compressed-size estimate (decided in M3 planning, TECHNICAL_DECISIONS TD-28, M3-D1):* the manifest does **not** gain a `FileRef.gzipBytes` estimate, and `formatVersion` stays 1. A build-time gzip size can't bound the actual transfer, which depends on the host's encoding. So in v0.1 the compressed limit is enforced only at build time (`budgets.maxIndexTransferBytes`), and the client-side `maxIndexTransferBytes` row above is not implemented. The client enforces `maxIndexRawBytes` from the declared sizes before download and the exact sizes during download. Gzip and brotli sizes stay in the publication report, and observed transfer sizes are measured by the M5 benchmarks.

*As implemented (M3):* `maxIndexRawBytes` also bounds each document-store chunk's declared size, checked when the manifest is read (it is not a cumulative document-store limit). Exceeding the uncompressed client limit is `INDEX_TOO_LARGE` only for declared sizes; a stream longer than declared is `INDEX_INTEGRITY_FAILED` (section 2.7 note). The document-store cache pins the chunks of the most recent completed search; pinned chunks may push it over `docStoreCacheBytes`, which binds unpinned entries only. `0` keeps only pinned chunks and in-flight requests. The manifest is capped at 1 MiB in the browser.

Memory note: while the index loads, peak memory is roughly the response text plus the parsed JSON plus the deserialized index (section 4.3). The steady-state footprint is the deserialized index plus the document-store cache. The benchmarks report both (section 5.4). No browser capacity is claimed beyond what they measure.

### 3.5 Server (M8, after v0.1)

| Limit | Default |
| --- | --- |
| Rate limit | 120 requests/min per client IP |
| Request timeout | 5 s |
| Query-string size | 2 KiB |
| Response cache | LRU, 1,000 entries |

Hybrid-mode timeouts and fallback thresholds are deliberately not defined yet. They'll be chosen from measured data in M9 (ARCHITECTURE section 5.3).

---

# Part B: Performance

## 4. Performance Strategy

### 4.1 Principles

1. **Budgets, not capacities.** Tiers are defined by artifact size and *measured* load and query time on reference devices, not by document count. A thousand long PDFs and a thousand short notes are very different indexes.
2. **Measure before building.** Partitioning, sharding, and server pooling are designed now (so the format allows them) but built only when benchmarks show a need.
3. **Keep work off the main thread** once it's big enough to matter.

### 4.2 Cost Model

| Phase | Driven by | Main levers |
| --- | --- | --- |
| Transfer | Compressed artifact bytes | `store.content`, the `code` field, stored metadata, host compression |
| Parse | Raw JSON bytes of the **whole** index | Same as above. Worker execution moves it off the main thread. |
| Deserialize | Distinct terms x fields (MiniSearch rebuilds its radix tree) | Analyzer bounds (min/max token length), fewer searchable fields |
| Memory | Deserialized index + loaded doc-store chunks (plus a transient peak during load) | Index size budget, document-store cache budget (section 3.4) |
| Query | Terms x postings, plus fuzzy and prefix expansion, **plus one pass over all matches** for filters and facets | Query caps (section 3.3), AND-first strategy, `facets: false` |
| Hydration | Chunks needed for the current page | `chunkTargetBytes`, result limit |

### 4.3 Index Loading Model (v0.1)

- **The whole index is loaded.** MiniSearch can't answer queries from a partially loaded index. In v0.1 (one partition) the client must download, parse, and deserialize the **entire** inverted index before the first local query. Time to first local result is therefore at least download + parse + deserialize of the full index, however small the query.
- **Lazy hydration is not lazy index loading.** Only the document store (display and snippet data) is loaded on demand, chunk by chunk, for the visible results. That reduces initial transfer and steady-state memory for stored fields, but doesn't reduce inverted-index download, parse time, or memory.
- **Transient peak memory.** During load the response text, the parsed JSON object, and the deserialized index briefly coexist. The text and parsed object are released afterwards. In Worker mode this peak is in the Worker's heap, which still counts toward the tab's memory.
- **Steady-state memory is a multiple of the uncompressed size.** M1 data point (Node.js, heap after forced GC, synthetic corpus): the opened index used **23.8 MiB** of heap for a 2.9 MiB uncompressed index (about 8x), and **136 MiB** for 27.1 MiB (about 5x). Browser engines differ, so M5 measures this in browsers. It is the main reason the uncompressed limit must not be raised without browser evidence.
- **Consequence.** v0.1 enforces the hard limits in section 3.4 rather than trying to scale. Indexes larger than the budget aren't supported by static v0.1. The build fails with guidance instead of producing an index that might not load on users' devices. Making larger corpora work is a later decision (partitions section 4.6, server section 4.7), driven by benchmarks.

### 4.4 Tiers Within the Supported Envelope (Hypotheses, Calibrated in M5)

| Tier | Signal (uncompressed / compressed index size, hypothesis) | Execution | Loading | Doc store |
| --- | --- | --- | --- | --- |
| **Small** | up to ~2 MiB uncompressed (~0.5 MiB gzip) | Main thread or Worker | `intent` (on focus, hover, or Ctrl/⌘+K), `eager` allowed | Usually one chunk |
| **Medium** | up to the 25 MiB uncompressed **and** 5 MiB gzip limits | **Worker** (default) | `intent`, or `idle` after page load | Chunked, lazy, LRU |
| **Over budget** | above either hard limit | Not supported in v0.1. The build fails. | - | - |

M1 data point, Node.js only and not a browser measurement: the synthetic 10k-document corpus produced a 27.1 MiB uncompressed (7.4 MiB gzip) index, over both limits. Its 1k-document corpus produced 2.9 MiB (0.7 MiB gzip). The budgets are therefore not generous for long documents. See `benchmarks/results/`.

The tier boundaries are placeholders until the benchmark suite produces data on a **reference mid-range mobile profile** (Chromium with 4x CPU throttling and a "fast 4G" network profile) and a reference desktop. M5 may tighten the 25 MiB hard limit if the reference mobile measurements call for it. `yoursearch inspect` reports the measured artifact sizes, the tier they fall in, and a recommendation. **No document-count capacity is claimed for either tier.**

**Initial interaction budgets (targets to validate in M5):** keystroke-to-results p95 under 50 ms for local queries on the reference desktop and under 100 ms on reference mobile, measured separately for broad queries with filters. Index ready under 1 s after intent on reference mobile for the Small tier.

These are **performance goals, not a guaranteed core-search SLA**. As of the M1 closure (TD-25), Node.js core measurements on the synthetic corpus show:

- **10k:** keystroke p95 of 136-155 ms across runs, mostly from three-character prefixes. This corpus is over both index budgets: 27.5 MiB raw and 7.52 MiB gzip, against 25 MiB and 5 MiB.
- **50k:** an unsupported stress test, with a type-ahead p95 of about 1.2 s. It is not a capacity claim.

*Measured in the browser (M5 S6, 2026-12-28; [report](./reviews/M5_S6_PERFORMANCE_REPORT.md)):* inside the default limits, the desktop goal holds without the debounce (p95 18 to 33 ms). On the phone profile it holds in the Worker, which Chromium does not slow down (61 and 68 ms, a lower bound), and is narrowly missed on the slowed main thread (108 and 112 ms). A small index is ready in 0.7 s in the Worker and 1.0 s on the main thread. No limit, budget, or tier was changed.

Core prefix semantics, exact totals, and facets are not changed to chase the target.

**Bundle budgets (M3, CI-enforced, gzip bytes; TD-28 M3-D11, amended 2026-12-11):**

| Bundle | Budget | Contents |
| --- | --- | --- |
| Standalone Worker | 22,000 | Host, protocol, core, and MiniSearch in one file |
| Main-thread fallback | 21,500 | The chunks loaded only when the search runs on the main thread: host, core, MiniSearch |
| Client initial load | 6,750 | The client entry plus every chunk it imports statically. No core search code and no MiniSearch |

Measured with esbuild (exact pin), minified ESM for ES2022, gzip level 9; the Ubuntu CI run with Node 24 is authoritative. Core plus MiniSearch, as the runtime uses them, is about 16,600 of each engine bundle. These are M3 budgets and are reviewed again at M5; an overrun needs a separate review and approval. `ui/react` bindings <= 10 KB min+gzip, excluding React (hypothesis, M4).

*As implemented (M3, S11):* the client initial-load budget also applies to what a bundler consumer ships: the size script bundles `dist/index.js` in memory with the same settings (6,359 at acceptance). The gate runs in the Linux Node 24 CI job; the other jobs record their numbers. Each budgeted group reports engine (core and MiniSearch) and runtime minified bytes as diagnostics.

### 4.5 Web Worker Execution

- The Worker **fetches and parses the index itself**, so neither the large `JSON.parse` nor deserialization touches the main thread, and the index never crosses `postMessage`.
- Only the hydrated results page (`limit` <= 50) is structured-cloned back.
- Latest-wins scheduling drops stale type-ahead queries (ARCHITECTURE section 8.1).
- Cost: Worker start-up and one message round trip per query (expected under 1 ms; measured in section 5). For Small indexes the client can run on the main thread (`worker: false`) without noticeable cost. The default stays `true` so behaviour doesn't change as content grows.
- Fallback to the main thread when Workers are unavailable or blocked by CSP. Same limits, same results, reported as `execution: 'main-thread'`.

### 4.6 Lazy-loaded Partitions (Designed Now, Built After Benchmarks)

*Not in v0.1. Considered only after M5 benchmarks, and only if real corpora exceed the supported envelope (M10).* Partitions are the only way the browser could avoid loading the whole index, because each partition is itself loaded whole.


- **Strategy 1, collection partitions (first):** partitions are defined by `selector` (sources, types, language). The client loads a partition when a filter selects it, or when a search needs it. Natural fits: versioned docs (`v1`, `v2`), locales, and "docs vs blog".
- **Scoring constraint:** BM25 uses per-index statistics (IDF, average field length), so scores from different partitions **aren't directly comparable**. Options:
  1. *Grouped results*: results are shown per partition ("Docs", "Blog"), which is a common UX for this audience. This is the recommended first approach.
  2. *Global statistics*: compute corpus-wide statistics at build time and score with them. MiniSearch doesn't support external statistics, so this needs engine work.
  3. *Server for cross-partition search*: the server loads every partition and applies the same merge rule.
  This is **Open question Q8**. Whatever is chosen, browser and server use the same merge semantics, so parity (invariant I4) holds.
- **Strategy 2, term-sharded index** (Pagefind-style per-term-range shards): only if benchmarks show collection partitions aren't enough. It needs query routing and a different engine layout, so it's out of scope until then.

### 4.7 Server-side Scaling (Future)

1. **Single process (M8):** the index is in memory, with a bounded LRU and CDN caching through `Cache-Control`.
2. **Vertical:** a `worker_threads` pool, one index copy per worker, with the main thread doing I/O only. Memory grows by the index size per worker, which is the trade-off.
3. **Horizontal:** stateless replicas behind a load balancer. Artifacts are baked into the container image or pulled at start-up and verified by hash. No database or shared state. Rolling deploys are safe because responses carry `buildId`.
4. **Sharding** across processes with scatter-gather needs global statistics (as in section 4.6) and is deferred until there is evidence of need.
5. A web-standard `fetch` handler (edge or serverless) reuses `createSearchService` and is a roadmap item.

## 5. Benchmark Strategy

### 5.1 Goals

Produce **repeatable, comparable** measurements that (a) calibrate the limits in section 3.4 and the tiers in section 4.4, (b) catch regressions in CI, and (c) back up any public performance statement with a stated corpus, hardware, and versions. Micro-benchmarks start in M1. The full static suite is a **v0.1 release gate (M5)**.

### 5.2 Corpora (`benchmarks/corpora`)

| Corpus | Source | Purpose |
| --- | --- | --- |
| `synthetic-N` | Generator with a **seeded PRNG**: Zipfian vocabulary mixed with code identifiers (camelCase, snake_case, dotted), log-normal document lengths, realistic heading, tag, and date distributions. N in {1k, 5k, 10k, 25k, 50k, 100k} | Find scaling curves and inflection points. The sizes are measurement points, not supported capacities. |
| `self-docs` | This repository's `docs/` | Small real corpus, used in CI. |
| `oss-docs` | A permissively licensed public documentation set, **downloaded by script at a pinned commit**, never committed | Realistic medium corpus. |
| `pdf-set` (M6) | PDFs generated in-repo (text-heavy, outline, many pages) plus adversarial fixtures | Adapter throughput and safety. |

The generator's output is deterministic for a given seed and version, and the corpus hash is recorded with every result.

### 5.3 Query Sets

Versioned query files, with categories reported separately: common single term, rare single term, multi-term AND, **type-ahead sequences** (each prefix of a word, simulating keystrokes), typos (fuzzy), code identifiers, filter-heavy queries, **broad queries** (matching a large share of the corpus, and OR-relaxed queries, with and without facets, because they're the linear worst case in ARCHITECTURE section 7.2), and zero-result queries. Queries are derived from the corpus vocabulary with the same seed.

### 5.4 Metrics

| Area | Metrics |
| --- | --- |
| Build | Wall time per stage and adapter, peak RSS, documents per second |
| Artifacts | Bytes per file (raw, gzip, brotli), distinct terms, chunk count |
| Download | Index and chunk transfer time under the reference network profiles, transfer vs raw bytes |
| JSON parsing | Time for `response.text()` + `JSON.parse` of the whole index, measured separately from deserialization |
| Deserialization | Time for `openIndex` (MiniSearch load plus YourSearch setup) |
| Time to first result | From preload intent to the first local result (download + parse + deserialize + first query) |
| Memory | **Transient peak** during load and **steady state** after load and GC, in Node (`process.memoryUsage()` with forced GC) and Chromium (CDP heap usage, Worker and main thread). Document-store cache occupancy under paging. |
| Query | p50 / p95 / p99 latency per category, in Node core, browser main thread, and Worker (round trip included) |
| Hydration | Chunk fetches per query, bytes per results page |
| Server (M8) | Throughput and latency percentiles under concurrent load (dev-only load generator), memory per process |
| Bundle | min+gzip size per published entry point |

*As implemented (M3, step S12):* a non-gating browser smoke harness (`pnpm bench:browser`, `benchmarks/src/run-browser-smoke.ts`) records load time, time to first result, the runtime's load-phase User Timing measures, resource timings, and query and suggestion round-trip percentiles in Chromium, Firefox, and WebKit, separately for the Worker and the main-thread mode, on the M1 synthetic corpus (1,000 documents) and `fixtures/project-mixed`. Chromium also records steady memory (`measureUserAgentSpecificMemory`, page and Worker) and a sampled main-thread peak during loading (CDP). Measurements a browser cannot provide are recorded as unavailable. Its results are development-machine measurements, not reference profiles; the M3 implementation report section 9.1 summarizes the first run. Reference profiles, throttling, and the Worker peak remain M5 work. *Extended in M5 S6:* a throttled phone profile (Chromium), the documentation index and up to 50,000 synthetic documents, the time from a key press to the painted results, and a check for growing memory. The Worker peak stays unmeasured, and CPU throttling does not reach Workers ([report](./reviews/M5_S6_PERFORMANCE_REPORT.md) section 2).

### 5.5 Method

- Warm-up iterations, then a fixed number of measured iterations. Report full distributions, not just means.
- Node: forced GC between phases (`--expose-gc`), with the process pinned to one benchmark at a time.
- Browser: Playwright with Chromium as the primary measurement browser, plus Firefox and WebKit for relative checks. The reference mobile profile uses CPU throttling and network emulation through CDP.
- Each run records the environment: CPU model, cores, RAM, OS, Node version, browser versions, git SHA, corpus hash, and config hash.

### 5.6 Results and Reporting

- Results are JSON (`benchmarks/results/<date>-<sha>-<env>.json`) following a versioned schema, plus a generated Markdown summary.
- Published statements always take the form "on *hardware*, corpus *X* (*N* docs, *S* MB), p95 query latency was *Y* ms", never "supports N documents".

### 5.7 CI Integration

| Check | When | Gate |
| --- | --- | --- |
| Bundle-size budgets | Every PR | **Hard fail** (deterministic) |
| Artifact size for fixture corpora | Every PR | Hard fail if size grows more than 5% without an approved baseline update |
| Determinism (byte-identical artifacts and `buildId` across Linux, macOS, and Windows; ARCHITECTURE section 6.3) | Full CI run (manual), required before milestone acceptance and every release candidate. Every PR runs the Linux and Windows jobs and their determinism reports, but not the comparison (TECHNICAL_DECISIONS TD-27, temporary). | Hard fail |
| Index and chunk sizes within the section 3.4 budgets for fixture corpora | Every PR | Hard fail |
| Smoke benchmarks (`synthetic-1k`, `self-docs`) | Every PR | Warning only. Compared with `main` **in the same job** to cancel out runner noise. Flags a p95 regression above 15%. |
| Full static suite (download, parse, deserialize, memory, latency) | Nightly or manual, on a consistent machine. Required before the v0.1 release (M5). | Trend tracking. Calibrates the section 3.4 limits and section 4.4 tiers. |

*Status (checked 2026-12-23).* The table above is the target policy, not all of it is in place:

- **In place:** the bundle-size budgets (the Linux Node 24 job of every CI run, hard fail) and determinism as described (TD-27).
- **Not implemented:** the artifact-size growth check for fixture corpora (no stored baseline, no 5% comparison) and the smoke-benchmark comparison with `main` on every PR. `pnpm bench:browser` exists but runs only by hand, and CI does not run it.
- **Not run:** the full static suite. For v0.1 it is replaced by a recorded performance sanity check (TD-30, TD-31; done in M5 S6, [report](./reviews/M5_S6_PERFORMANCE_REPORT.md)) and deferred after v0.1, together with the calibration of section 3.4 and section 4.4.
- **Not re-checked in this status note:** the row for index and chunk sizes within the section 3.4 budgets.
