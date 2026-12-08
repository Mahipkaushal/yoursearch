# Golden relevance corpus

A self-authored corpus of 69 documents for a fictional developer site (docs, blog posts, projects, pages) and a suite of golden queries that pin down expected ranking behaviour.

| File               | Purpose                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| `documents.ts`     | The 69 `SearchDocument`s. No third-party text.                                                               |
| `golden.ts`        | The golden queries: query, category, expected results, and a rationale for each.                             |
| `GOLDEN_REVIEW.md` | Generated review report (`pnpm golden:review`): every query, expected and actual results, status, and notes. |
| `settings.ts`      | Index settings shared by the golden suite, determinism checks, and benchmarks.                               |

## Categories

Natural-language queries, code identifiers, file names, package names, partial (type-ahead) queries, typos, heading-level matches, structured filters (including filters combined with broad queries), Unicode and non-Latin text, and exact titles. Every returned result of a filtered query is also checked against its filters. `packages/core/test/golden.test.ts` asserts that every category is covered.

## How expectations were written

Expectations describe what a developer would expect from this corpus. They were written from relevance reasoning **before** the engine was run, with a one-line rationale each. After the first run:

- Entries changed after that run carry a `revised` note explaining what changed and why.
- Entries whose expected result is debatable, or where a technically valid match ranks poorly, carry an `ambiguity` note for the reviewer (added at the M1 review).
- Entries describing desired behaviour that the engine does not meet yet carry a `knownLimitation` note. They run with `it.fails`, so fixing the limitation makes the test fail until the entry is promoted to a normal expectation.

## Golden suggestions

`goldenSuggestions` in `golden.ts` pins down completion behaviour (TD-25): three-character expansion, no expansion below three characters, Unicode, filters, constrained completions, the equal-score tie-breaker (SG03: fewer additional characters first, fixed in the M1 closure), and the documented consequences of ranking single-term suggestions by field-weighted document frequency (SG12, SG13). `golden.test.ts` also pins the SG12 and SG13 top-5 orders, so the tie-breaker cannot reorder suggestions with different scores.

## Review status

**Pending maintainer review.** The suite was authored by the implementer, so it is not yet human-reviewed. Changing an expectation requires a reviewed change to `golden.ts` with a rationale; changing engine behaviour that breaks an expectation requires either a fix or an explicit, reviewed update.
